// Deletes the caller's account: their profile, workouts, comments, reactions
// and photo files. It can't be undone.
//
// First they leave every team, by the usual rules (leave_all_teams): a coach
// who is a team's only admin has to hand over first, and a team with nobody
// left is deleted. If that's refused, nothing changes.

import { adminClient, callerClient, corsHeaders, json } from '../_shared/http.ts';

type AdminClient = ReturnType<typeof adminClient>;

async function removeFiles(admin: AdminClient, bucket: string, paths: string[]) {
  // Storage removes files in batches.
  for (let i = 0; i < paths.length; i += 100) {
    const cleanup = await admin.storage.from(bucket).remove(paths.slice(i, i + 100));
    // The account is gone either way; a leftover file is only wasted space.
    if (cleanup.error) console.error('[delete-account] could not remove files', cleanup.error);
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const caller = await callerClient(req);
  if (!caller) return json({ error: 'Sign in first.' }, 401);
  const { confirm } = await req.json().catch(() => ({}));
  if (confirm !== 'delete') return json({ error: 'Not confirmed.' }, 400);

  // The paths have to be read first, because the records go with the account.
  const admin = adminClient();
  const photos: string[] = [];
  for (let from = 0; ; from += 1000) {
    const page = await admin
      .rpc('account_photo_paths', { member: caller.userId })
      .range(from, from + 999);
    if (page.error) {
      console.error('[delete-account] could not list photos', page.error);
      return json({ error: 'Something went wrong. Nothing was deleted.' }, 500);
    }
    photos.push(...(page.data as { storage_path: string }[]).map((row) => row.storage_path));
    if (page.data.length < 1000) break;
  }
  const avatars = await admin.storage.from('avatars').list(caller.userId);

  // As the caller: this is where the hand-over rule is checked.
  const left = await caller.client.rpc('leave_all_teams');
  if (left.error) return json({ error: `${left.error.message}.` }, 409);

  const deleted = await admin.auth.admin.deleteUser(caller.userId);
  if (deleted.error) {
    console.error('[delete-account]', deleted.error);
    return json({ error: 'You left your teams, but the account couldn’t be deleted. Try again.' }, 500);
  }

  await removeFiles(admin, 'session-photos', photos);
  await removeFiles(admin, 'avatars', (avatars.data ?? []).map((file) => `${caller.userId}/${file.name}`));
  return json({ status: 'deleted' });
});
