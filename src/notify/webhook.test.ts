import { describe, expect, it } from 'vitest';
import { chatBody, maskWebhook, postWebhook, webhookKind } from './webhook';

describe('webhookKind: only a Discord or Slack incoming webhook, never another address', () => {
  it.each([
    ['https://discord.com/api/webhooks/123456/abc-DEF_789', 'discord'],
    ['https://discordapp.com/api/webhooks/123456/abc', 'discord'],
    ['https://ptb.discord.com/api/webhooks/123456/abc', 'discord'],
    ['https://canary.discord.com/api/webhooks/123456/abc', 'discord'],
    ['https://hooks.slack.com/services/T000/B000/XXXX', 'slack'],
    ['  https://hooks.slack.com/services/T000/B000/XXXX  ', 'slack'],
  ])('%s → %s', (url, kind) => {
    expect(webhookKind(url)).toBe(kind);
  });

  it.each([
    'http://discord.com/api/webhooks/1/abc',
    'https://discord.com:8443/api/webhooks/1/abc',
    'https://evil.example/api/webhooks/1/abc',
    'https://discord.com.evil.example/api/webhooks/1/abc',
    'https://user:pw@discord.com/api/webhooks/1/abc',
    'https://discord.com/api/webhooks/1',
    'https://discord.com/api/webhooks/1/abc?wait=true',
    'https://discord.com/api/webhooks/1/abc#x',
    'https://hooks.slack.com/workflows/T/A/1/x',
    'https://hooks.slack.com/services/T000/B000',
    'https://127.0.0.1/api/webhooks/1/abc',
    'not a url',
    '',
  ])('refuses %s', (url) => {
    expect(webhookKind(url)).toBeUndefined();
  });
});

describe('chatBody', () => {
  const message = {
    title: 'Stale: “Last tees” · sold out',
    lines: ['“Last tees @everyone <!channel> **now**”', 'Shopify feed: available: false'],
    link: 'https://shop.example/p?a=1|b',
    action: { label: 'Hold this post', url: 'https://lastcall.example/confirm?action=hold&post=p1' },
  };

  it('Discord: a link can’t close its <…> early, and a huge one is cut so the message stays under 2000 characters', () => {
    const odd = chatBody('discord', { ...message, link: 'https://shop.example/p>**bold** x' }).content as string;
    expect(odd).toContain('Link: <https://shop.example/p%3E**bold**%20x>');
    const huge = chatBody('discord', { ...message, link: `https://shop.example/${'a'.repeat(3000)}` }).content as string;
    expect(huge.length).toBeLessThanOrEqual(2000);
    expect(huge).toContain('[Hold this post](<https://lastcall.example/confirm?action=hold&post=p1>)');
  });

  it('Discord: bold title, the lines, the post link and the action as real links that unfurl nothing, and no one is ever pinged', () => {
    const body = chatBody('discord', message);
    expect(body).toEqual({
      username: 'Lastcall',
      avatar_url: 'https://lastcall.example/brand/apple-touch-icon.png',
      allowed_mentions: { parse: [] },
      content:
        '**Stale: “Last tees” · sold out**\n“Last tees @everyone <!channel> **now**”\nShopify feed: available: false\nLink: <https://shop.example/p?a=1|b>\n[Hold this post](<https://lastcall.example/confirm?action=hold&post=p1>)',
    });
  });

  it('Slack: escapes <, > and & so post text cannot mention a channel or forge a link; links use Slack’s <url|label>', () => {
    const body = chatBody('slack', { ...message, title: 'A & B' });
    expect(body.text).toBe(
      '*A &amp; B*\n“Last tees @everyone &lt;!channel&gt; **now**”\nShopify feed: available: false\nLink: <https://shop.example/p?a=1%7Cb|shop.example/p?a=1|b>\n<https://lastcall.example/confirm?action=hold&amp;post=p1|Hold this post>',
    );
  });

  it('a message without a post link leaves the Link line out', () => {
    const { link: _, ...bare } = message;
    expect(chatBody('slack', bare).text).not.toContain('Link:');
    expect(chatBody('discord', bare).content).not.toContain('Link:');
  });

  it.each(['https://localhost:3443/', 'http://127.0.0.1:8080/', 'https://lastcall.localhost/'])(
    'Discord fetches the avatar itself, so an app on %s points it at the public site',
    (url) => {
      expect(chatBody('discord', { ...message, action: { label: 'Open', url } }).avatar_url).toBe('https://lastcall.subash-pandey.com/brand/apple-touch-icon.png');
    },
  );

  it('keeps a Discord message under its 2000-character limit', () => {
    const body = chatBody('discord', { ...message, lines: ['x'.repeat(5000)] });
    expect((body.content as string).length).toBeLessThanOrEqual(2000);
  });
});

describe('maskWebhook', () => {
  it('shows where it goes, never the secret part', () => {
    expect(maskWebhook('https://discord.com/api/webhooks/123456/secret-token')).toBe('Discord webhook …3456');
    expect(maskWebhook('https://hooks.slack.com/services/T000/B0001/secret')).toBe('Slack webhook …0001');
  });
});

describe('postWebhook', () => {
  it('refuses redirects and posts nothing to an address that is not a webhook', async () => {
    const calls: [string, RequestInit][] = [];
    const fake = (async (url: string, init: RequestInit) => {
      calls.push([url, init]);
      return new Response(null, { status: 204 });
    }) as unknown as typeof fetch;
    await postWebhook(fake, 'https://hooks.slack.com/services/T0/B0/x', { title: 't', lines: [], action: { label: 'Open', url: 'https://l.example/' } });
    expect(calls[0]![1].redirect).toBe('error');
    await expect(postWebhook(fake, 'https://evil.example/api/webhooks/1/x', { title: 't', lines: [], action: { label: 'Open', url: 'https://l.example/' } })).rejects.toThrow();
    expect(calls).toHaveLength(1);
  });
});
