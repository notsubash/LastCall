export type Email = { to: string; subject: string; html: string; text: string };
/** The mailer seam: Resend in production, in-memory in tests. */
export type Mailer = { send(email: Email): Promise<void> };

const RESEND_URL = 'https://api.resend.com/emails';

/** Resend's HTTP API over `fetch`. A failure throws its status only: never the key or the answer body. */
export function resendMailer(opts: { apiKey: string; from: string; fetch: typeof fetch }): Mailer {
  return {
    async send(email) {
      const res = await opts.fetch(RESEND_URL, {
        method: 'POST',
        headers: { authorization: `Bearer ${opts.apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from: opts.from, to: [email.to], subject: email.subject, html: email.html, text: email.text }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`Resend HTTP ${res.status}`);
    },
  };
}
