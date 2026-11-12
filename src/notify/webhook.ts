// Chat alerts (ADR-0012): the same changes the emails tell, posted to a Discord or Slack incoming webhook the user
// pasted in Settings. The address is a secret (anyone holding it can post to that channel): it is sealed at rest,
// never logged, and only ever shown masked. Only these two services' webhook addresses are accepted, matched
// exactly, so the server never posts anywhere else; a redirect is refused rather than followed.

export type WebhookKind = 'discord' | 'slack';
/** A title (the email's subject), the news and the post as lines, the post's link if it's about one, and one action. */
export type ChatMessage = { title: string; lines: string[]; link?: string; action: { label: string; url: string } };

const DISCORD = /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api\/webhooks\/(\d+)\/[\w-]+$/;
const SLACK = /^https:\/\/hooks\.slack\.com\/services\/[A-Z0-9]+\/([A-Z0-9]+)\/[A-Za-z0-9]+$/;
const DISCORD_MAX = 2000;
/** Discord fetches `avatar_url` from its own servers, so an app on localhost or a bare IP borrows the public site's. */
const PUBLIC_ORIGIN = 'https://lastcall.subash-pandey.com';
/** The 180 px app icon (black, the mark, the pink lift): what the site already serves to phones. */
const AVATAR_PATH = '/brand/apple-touch-icon.png';

function avatarUrl(appUrl: string): string {
  const at = URL.parse(appUrl);
  const host = at?.hostname ?? '';
  const local = !at || host === 'localhost' || host.endsWith('.localhost') || /^[\d.]+$/.test(host) || host.startsWith('[');
  return `${local ? PUBLIC_ORIGIN : at.origin}${AVATAR_PATH}`;
}

/** Which service a pasted address belongs to, or undefined for anything that isn't exactly an incoming webhook. */
export function webhookKind(url: string): WebhookKind | undefined {
  const at = url.trim();
  if (DISCORD.test(at)) return 'discord';
  if (SLACK.test(at)) return 'slack';
  return undefined;
}

/** "Discord webhook …3456": enough to recognise it, nothing that lets anyone post with it. */
export function maskWebhook(url: string): string {
  const at = url.trim();
  const discord = DISCORD.exec(at);
  if (discord) return `Discord webhook …${discord[1]!.slice(-4)}`;
  const slack = SLACK.exec(at);
  return slack ? `Slack webhook …${slack[1]!.slice(-4)}` : 'Webhook';
}

/** Slack reads <…> as links and mentions and & as an entity start, so post text has all three escaped. */
const slackEscape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** Slack's own link form, <url|label>: a | in the address would end it early, so it is percent-encoded. */
const slackLink = (url: string, label: string) => `<${slackEscape(url.replace(/\|/g, '%7C'))}|${slackEscape(label)}>`;

/**
 * The JSON body for one message. Discord: no mention in it may ping anyone (`allowed_mentions`), and it stays under
 * Discord's 2000-character limit, and it carries Lastcall's avatar (avatarUrl); links are Discord's [label](<url>)
 * or <url>, which link without unfurling a preview. Slack: escaped mrkdwn `text`, links in Slack's <url|label>; a
 * Slack app's webhook can't set an icon, so Slack shows the app's own (Settings says how).
 */
export function chatBody(kind: WebhookKind, m: ChatMessage): Record<string, unknown> {
  if (kind === 'slack') {
    const link = m.link ? [`Link: ${slackLink(m.link, m.link.replace(/^https?:\/\//, ''))}`] : [];
    return { text: [`*${slackEscape(m.title)}*`, ...m.lines.map(slackEscape), ...link, slackLink(m.action.url, m.action.label)].join('\n') };
  }
  const head = `**${m.title}**`;
  // A > or space would end <…> early; a link longer than 500 characters is cut (it's the post's own, shown for reference)
  const link = m.link && m.link.replace(/[<> ]/g, encodeURIComponent).slice(0, 500);
  const tail = [...(link ? [`Link: <${link}>`] : []), `[${m.action.label}](<${m.action.url}>)`].join('\n');
  const room = DISCORD_MAX - head.length - tail.length - 2;
  let body = m.lines.join('\n');
  if (body.length > room) body = `${body.slice(0, room - 2)}…`;
  return { username: 'Lastcall', avatar_url: avatarUrl(m.action.url), allowed_mentions: { parse: [] }, content: [head, body, tail].filter(Boolean).join('\n') };
}

/** Posts one message. A failure throws the service and status only, never the address. */
export async function postWebhook(fetchFn: typeof fetch, url: string, m: ChatMessage): Promise<void> {
  const kind = webhookKind(url);
  if (!kind) throw new Error('Not a Discord or Slack webhook');
  const res = await fetchFn(url.trim(), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(chatBody(kind, m)),
    redirect: 'error',
    signal: AbortSignal.timeout(5_000),
  });
  if (!res.ok) throw new Error(`${kind === 'discord' ? 'Discord' : 'Slack'} HTTP ${res.status}`);
}
