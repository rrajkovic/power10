// Sends an email. On a real project through Resend (set RESEND_API_KEY and
// EMAIL_FROM); on your Mac it lands in the local test inbox at
// http://127.0.0.1:54324, like the sign-up emails.

type Email = { to: string; subject: string; html: string };

export async function sendEmail(email: Email): Promise<boolean> {
  const key = Deno.env.get('RESEND_API_KEY');
  const from = Deno.env.get('EMAIL_FROM') ?? 'Power10 <no-reply@power10.test>';
  // Inside local Supabase the API is always reached at http://kong:8000.
  const isLocal = Deno.env.get('SUPABASE_URL')?.startsWith('http://kong') ?? false;

  let request: Request;
  if (key) {
    request = new Request('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ from, to: [email.to], subject: email.subject, html: email.html }),
    });
  } else if (isLocal) {
    request = new Request('http://inbucket:8025/api/v1/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        From: { Email: 'no-reply@power10.test', Name: 'Power10' },
        To: [{ Email: email.to }],
        Subject: email.subject,
        HTML: email.html,
      }),
    });
  } else {
    console.error('[email] RESEND_API_KEY is not set');
    return false;
  }

  try {
    const res = await fetch(request, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) console.error('[email] not sent', res.status, (await res.text()).slice(0, 200));
    return res.ok;
  } catch (error) {
    console.error('[email] not sent', error);
    return false;
  }
}

// The same look as the emails in supabase/templates.
export function codeEmail(title: string, text: string, code: string, footer: string): string {
  return `<table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:32px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;"><tr><td align="center">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;background:#ffffff;border-radius:16px;padding:32px;">
<tr><td style="font-size:22px;font-weight:700;color:#111827;padding-bottom:8px;">${title}</td></tr>
<tr><td style="font-size:15px;color:#4b5563;padding-bottom:24px;line-height:1.5;">${text}</td></tr>
<tr><td align="center" style="padding-bottom:24px;"><div style="display:inline-block;background:#f3f4f6;border:1px solid #e5e7eb;border-radius:12px;padding:16px 24px;font-family:'SF Mono',Menlo,Consolas,monospace;font-size:32px;font-weight:700;letter-spacing:8px;color:#111827;">${code}</div></td></tr>
<tr><td style="font-size:13px;color:#9ca3af;line-height:1.5;border-top:1px solid #f3f4f6;padding-top:16px;">${footer}</td></tr>
</table></td></tr></table>`;
}
