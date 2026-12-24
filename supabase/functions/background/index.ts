// Work nobody is waiting for. The database calls this every minute when
// there's something to do (see run_background_work in the migrations):
//   1. sends waiting push notifications, through Expo's push service;
//   2. retries photo checks that got stuck.
//
// Only the database may call it: it has to send the BACKGROUND_SECRET.

import { runCheck } from '../_shared/check.ts';
import { adminClient, json } from '../_shared/http.ts';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
// Each check can take a while, so only a few per run.
const CHECKS_PER_RUN = 2;

type Message = { id: string; title: string; body: string; path: string; tokens: string[] };
type Ticket = { status: 'ok' | 'error'; details?: { error?: string } };

async function sendNotifications(admin: ReturnType<typeof adminClient>): Promise<number> {
  const { data, error } = await admin.rpc('claim_notifications');
  if (error) {
    console.error('[background] could not load notifications', error);
    return 0;
  }
  const messages = data as Message[];
  // One push per phone.
  const pushes = messages.flatMap((message) => message.tokens.map((token) => ({ message, token })));
  const sent = new Set(messages.filter((m) => m.tokens.length === 0).map((m) => m.id));

  // Expo takes at most 100 at a time.
  for (let i = 0; i < pushes.length; i += 100) {
    const batch = pushes.slice(i, i + 100);
    let tickets: Ticket[];
    try {
      const token = Deno.env.get('EXPO_ACCESS_TOKEN');
      const res = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(
          batch.map(({ message, token }) => ({
            to: token,
            title: message.title,
            body: message.body,
            data: { path: message.path },
            sound: 'default',
          })),
        ),
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
      tickets = (await res.json()).data;
    } catch (error) {
      // Left unsent, so it's tried again in a few minutes.
      console.error('[background] Expo push failed', error);
      continue;
    }
    for (const [index, ticket] of tickets.entries()) {
      sent.add(batch[index].message.id);
      // The app was deleted from that phone: forget it.
      if (ticket.details?.error === 'DeviceNotRegistered') {
        await admin.from('push_tokens').delete().eq('token', batch[index].token);
      }
    }
  }

  if (sent.size) {
    await admin
      .from('notification_outbox')
      .update({ sent_at: new Date().toISOString() })
      .in('id', [...sent]);
  }
  return sent.size;
}

async function retryChecks(admin: ReturnType<typeof adminClient>): Promise<number> {
  // Without a key nothing can be read; the checks wait until there is one.
  if (!Deno.env.get('GEMINI_API_KEY')) return 0;
  const { data, error } = await admin.rpc('stuck_checks', { how_many: CHECKS_PER_RUN });
  if (error) {
    console.error('[background] could not load stuck checks', error);
    return 0;
  }
  const results = await Promise.all(
    (data as { session_id: string }[]).map((row) => runCheck(admin, row.session_id)),
  );
  return results.filter((result) => result.status === 'done').length;
}

Deno.serve(async (req) => {
  const secret = Deno.env.get('BACKGROUND_SECRET');
  if (!secret || req.headers.get('x-background-secret') !== secret) {
    return json({ error: 'Not allowed.' }, 401);
  }
  const admin = adminClient();
  const [notifications, checks] = await Promise.all([sendNotifications(admin), retryChecks(admin)]);
  return json({ notifications, checks });
});
