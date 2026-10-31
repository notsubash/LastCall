import type { Email, Mailer } from '../../src/notify/mailer';

/** Keeps every sent email. `failNext()` makes the next send throw. */
export function createMemoryMailer(): Mailer & { sent: Email[]; failNext(): void } {
  const sent: Email[] = [];
  let fail = false;
  return {
    sent,
    failNext: () => (fail = true),
    async send(email) {
      if (fail) {
        fail = false;
        throw new Error('memory mailer: send failed');
      }
      sent.push(email);
    },
  };
}
