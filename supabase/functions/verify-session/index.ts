// Checks a saved workout against its photos (see _shared/check.ts). The app
// calls this right after uploading them.
//
// The caller only chooses WHICH session to check, never the result.

import { runCheck } from '../_shared/check.ts';
import { adminClient, callerClient, corsHeaders, json } from '../_shared/http.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const caller = await callerClient(req);
  if (!caller) return json({ error: 'Sign in first.' }, 401);

  const { session_id } = await req.json().catch(() => ({}));
  if (typeof session_id !== 'string') return json({ error: 'Which session?' }, 400);

  // Through row-level security: the caller must be able to see the session.
  const visible = await caller.client.from('sessions').select('id').eq('id', session_id).maybeSingle();
  if (!visible.data) return json({ error: 'Session not found.' }, 404);

  const outcome = await runCheck(adminClient(), session_id);
  return json(outcome, outcome.status === 'queued' ? 503 : outcome.status === 'failed' ? 500 : 200);
});
