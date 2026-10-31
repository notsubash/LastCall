import { describe, expect, it } from 'vitest';
import { resendMailer } from './mailer';

const email = { to: 'user@example.com', subject: 'Stale: sold out', html: '<p>hi</p>', text: 'hi' };

describe('resendMailer', () => {
  it('posts the email to Resend with the bearer key', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response('{"id":"e1"}', { status: 200 });
    }) as unknown as typeof globalThis.fetch;

    await resendMailer({ apiKey: 're_test_key', from: 'Lastcall <notify@lastcall.example>', fetch }).send(email);

    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://api.resend.com/emails');
    expect(calls[0]!.init.method).toBe('POST');
    expect(new Headers(calls[0]!.init.headers).get('authorization')).toBe('Bearer re_test_key');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      from: 'Lastcall <notify@lastcall.example>',
      to: ['user@example.com'],
      subject: 'Stale: sold out',
      html: '<p>hi</p>',
      text: 'hi',
    });
  });

  it('a non-2xx answer throws the status only, never the key or the body', async () => {
    const fetch = (async () => new Response('{"message":"bad re_test_key"}', { status: 422 })) as unknown as typeof globalThis.fetch;

    const sending = resendMailer({ apiKey: 're_test_key', from: 'x@example.com', fetch }).send(email);

    await expect(sending).rejects.toThrow(/^Resend HTTP 422$/);
  });
});
