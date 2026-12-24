// Adds a second email (usually a school one) to an account.
//   { action: 'send', email }  emails a 6-digit code to that address
//   { action: 'confirm', code } checks the code and saves the address
//
// The rules (one code a minute, five tries, one account per email) are in the
// database: create_email_code and confirm_email_code.

import { codeEmail, sendEmail } from '../_shared/email.ts';
import { adminClient, callerClient, corsHeaders, json } from '../_shared/http.ts';

const PROBLEMS: Record<string, string> = {
  wrong: 'That code is wrong.',
  expired: 'That code has expired. Ask for a new one.',
  taken: 'This email is already used by another account.',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const caller = await callerClient(req);
  if (!caller) return json({ error: 'Sign in first.' }, 401);

  const input = await req.json().catch(() => ({}));
  const admin = adminClient();

  if (input.action === 'send' && typeof input.email === 'string' && input.email.length <= 254) {
    const code = await admin.rpc('create_email_code', { member: caller.userId, addr: input.email });
    if (code.error) return json({ error: `${code.error.message}.` }, 400);

    const sent = await sendEmail({
      to: input.email.trim().toLowerCase(),
      // The code stays out of the subject: it could show on a lock screen.
      subject: 'Confirm your email',
      html: codeEmail(
        'Confirm your email',
        'Enter this code in the app to add this email to your account:',
        code.data,
        'The code expires in 1 hour. If you didn’t ask for this, you can ignore this email.',
      ),
    });
    return sent ? json({ status: 'sent' }) : json({ error: 'The email couldn’t be sent. Try again later.' }, 503);
  }

  if (input.action === 'confirm' && typeof input.code === 'string') {
    const result = await admin.rpc('confirm_email_code', {
      member: caller.userId,
      typed: input.code.slice(0, 10),
    });
    if (result.error) {
      console.error('[school-email]', result.error);
      return json({ error: 'Something went wrong. Try again.' }, 500);
    }
    return result.data === 'ok' ? json({ status: 'ok' }) : json({ error: PROBLEMS[result.data] }, 400);
  }

  return json({ error: 'Unknown request.' }, 400);
});
