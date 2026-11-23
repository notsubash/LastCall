import { raw } from 'hono/html';
import type { Child } from 'hono/jsx';
import { serviceName } from '../web/service';
import type { ChatMessage } from './webhook';

// One email per change (FR-G1), each naming the post, the link, the reason and its evidence (FR-G2). Action links
// open a confirm page in the app that needs a session and POSTs: no email link changes anything by itself.

export type EmailEvent = 'stale' | 'held' | 'restored' | 'cant_restore' | 'past_time' | 'reconnect' | 'heads_up' | 'media' | 'welcome' | 'first_link';

/** One post as an email shows it. Times are already in the channel's zone. */
export type PostLine = {
  network: string;
  channelName: string;
  dueAtLocal: string;
  excerpt: string;
  link: string;
  reason: string;
  evidenceLine: string;
  postId: string;
  holdId?: number;
  matchKey?: string;
};

export type EmailData = {
  post?: PostLine;
  restoredAtLocal?: string;
  slot?: boolean;
  why?: string;
  tagless?: boolean;
  /** Buffer refused an automatic hold, so this is a stale email instead of a held one. */
  couldNotHold?: string;
  heldPosts?: PostLine[];
  /** past_time: every link on the held post is ignored, so no check can restore it. */
  allIgnored?: boolean;
  /** welcome: what the first read of the queue found; undefined until it has finished. */
  queue?: { posts: number; linked: number };
};

type Action = { label: string; url: string };
/** `reasonInLead`: the first line already gives the verdict reason (FR-G2), so the post needs no "Why" line. */
type Content = { subject: string; lead: string[]; actions: Action[]; list?: PostLine[]; postOnly?: boolean; reasonInLead?: boolean };

const confirm = (appBaseUrl: string, query: Record<string, string>) => `${appBaseUrl}/confirm?${new URLSearchParams(query).toString()}`;

/** The post as a subject names it: its first words, quoted, or its channel when it has no text. */
function postName(post: PostLine | undefined): string {
  if (!post) return 'a post';
  const words = post.excerpt.replace(/\s+/g, ' ').trim();
  if (!words) return `your ${post.channelName} post`;
  if (words.length <= 40) return `“${words}”`;
  const cut = words.slice(0, 40);
  const space = cut.lastIndexOf(' ');
  return `“${(space > 20 ? cut.slice(0, space) : cut.slice(0, 39)).replace(/[\s,.;:!?]+$/, '')}…”`;
}

/** Each email's words. Subject: what happened to which post. First line: the news. First action: the one thing to do. */
function content(event: EmailEvent, data: EmailData, appBaseUrl: string): Content {
  const post = data.post;
  const name = postName(post);
  const because = post?.reason ? ` · ${post.reason}` : '';
  const timeline: Action = { label: 'Open your Timeline', url: `${appBaseUrl}/` };
  const restore = post?.holdId === undefined ? [] : [{ label: 'Restore now', url: confirm(appBaseUrl, { action: 'restore', hold: String(post.holdId) }) }];
  switch (event) {
    case 'stale': {
      const actions: Action[] = post ? [{ label: 'Hold this post', url: confirm(appBaseUrl, { action: 'hold', post: post.postId }) }] : [timeline];
      if (post?.matchKey) actions.push({ label: 'Ignore this link', url: confirm(appBaseUrl, { action: 'ignore', post: post.postId, link: post.matchKey }) });
      const lead = [`The link in this post is Stale${post?.reason ? `: ${post.reason}` : ''}. The post is still scheduled, and Lastcall hasn’t changed anything in Buffer.`];
      if (data.couldNotHold) lead.push(`Lastcall tried to hold it, but Buffer refused: ${data.couldNotHold}`);
      return { subject: `Stale: ${name}${because}`, lead, actions, reasonInLead: true };
    }
    case 'held': {
      const lead = [
        `This post is in your Buffer drafts now, so it won’t publish while its link is Stale${post?.reason ? ` (${post.reason})` : ''}. It goes back at its time once the link is Fresh again.`,
      ];
      if (data.tagless) lead.push('Buffer didn’t accept the held: tag, so look for it in Drafts without one.');
      return { subject: `Held: ${name}${because}`, lead, actions: restore.length ? restore : [timeline], reasonInLead: true };
    }
    case 'restored': {
      const at = data.restoredAtLocal ?? post?.dueAtLocal ?? '';
      const lead = [`This post is back in your Buffer queue for ${at}.`];
      if (data.slot) lead.push('Its original time had passed, so it took the next free slot in the posting schedule.');
      return { subject: `Restored: ${name}`, lead, actions: [timeline] };
    }
    case 'cant_restore':
      return {
        subject: `Can’t restore: ${name}`,
        lead: [
          `Lastcall couldn’t put this post back in your queue: ${data.why ?? 'Buffer refused the change'}. It’s still in your Buffer drafts.`,
          'Set a time for it in Buffer, or try again from Lastcall.',
        ],
        actions: restore.length ? [{ label: 'Try again', url: restore[0]!.url }] : [timeline],
      };
    case 'past_time':
      return {
        subject: `Still held: ${name} · its time has passed`,
        lead: [
          'Its time passed while it was held in your Buffer drafts, so it didn’t publish.',
          data.allIgnored
            ? 'Every link in it is ignored, so Lastcall won’t restore it by itself. Restore now puts it at the next free slot.'
            : 'Lastcall puts it back at the next free slot once its link is Fresh again. Restore now does it today.',
        ],
        actions: restore.length ? [...restore, timeline] : [timeline],
      };
    case 'heads_up':
      return {
        subject: `Can’t check: ${name} · due within 2 hours`,
        lead: ['Lastcall couldn’t check this post’s link twice in a row, and the post publishes within 2 hours. Lastcall never holds a post it can’t check, so open the link yourself before then.'],
        actions: [timeline],
      };
    case 'media':
      return {
        subject: `Media problem: ${name}`,
        lead: [`An image or video in this post may not publish: ${data.why ?? 'it could not be read'}. Lastcall hasn’t changed anything in Buffer.`],
        actions: [timeline],
        postOnly: true,
      };
    case 'reconnect':
      return {
        subject: 'Sign in again: Lastcall lost access to Buffer',
        lead: [
          'Lastcall can’t reach your Buffer account any more, so it has stopped checking links and holding or restoring posts. Sign in again to start it.',
          ...(data.heldPosts?.length ? ['These posts are in your Buffer drafts. They stay there until you restore them, here or in Buffer:'] : []),
        ],
        actions: [{ label: 'Sign in again', url: `${appBaseUrl}/auth/login` }],
        list: data.heldPosts ?? [],
      };
    case 'first_link':
      return {
        subject: `Lastcall is checking your first link: ${name}`,
        lead: ['This post has a link, so Lastcall is watching it now. Lastcall checks its link until the post publishes, and tells you if it goes Stale.'],
        actions: [timeline],
        postOnly: true,
      };
    case 'welcome': {
      const q = data.queue;
      const nothing = 'When you schedule a post with a link, Lastcall starts checking it within 3 hours, or as soon as you open Lastcall, and emails you once when it does.';
      const [subject, found] =
        q === undefined
          ? ['Welcome to Lastcall', 'Lastcall reads the next 30 days of your Buffer queue and checks every link in it until each post publishes.']
          : q.linked > 0
            ? [
                'Lastcall is now checking your Buffer queue',
                `Lastcall found ${q.linked === 1 ? '1 post with a link' : `${q.linked} posts with links`} in the next 30 days of your Buffer queue, and checks every link until each post publishes.`,
              ]
            : q.posts > 0
              ? ['Lastcall is ready: no links to check yet', `Lastcall found ${q.posts === 1 ? '1 post' : `${q.posts} posts`} in the next 30 days of your Buffer queue, and none of them has a link. ${nothing}`]
              : ['Lastcall is ready: your Buffer queue is empty', `Lastcall found no scheduled posts in the next 30 days of your Buffer queue. ${nothing}`];
      return {
        subject,
        lead: [
          found,
          'If a link goes Stale (sold out, job closed, event cancelled, page or video gone), you’ll hear about it. Hold the post with one click, or let a rule in Settings hold it for you. When the link is Fresh again, the post goes back at its time. Lastcall never publishes and never edits your words.',
          'See it happen in about two minutes with a sample post. Prefer Slack or Discord to email? Connect them in Settings.',
        ],
        actions: [
          { label: 'Try a sample post', url: `${appBaseUrl}/try/real` },
          { label: 'Set up Slack or Discord alerts', url: `${appBaseUrl}/settings#chat` },
        ],
      };
    }
  }
}

/** ADR-0012: the chat alert for one change, in the email's words: the subject, the news, the post, its link and the first action. */
export function chatMessage(event: EmailEvent, data: EmailData, appBaseUrl: string): ChatMessage {
  const c = content(event, data, appBaseUrl);
  const post = event === 'reconnect' ? undefined : data.post;
  const lines = [c.lead[0]!, ...(post ? [`“${post.excerpt}”`, `${post.channelName} · ${post.dueAtLocal}`, ...(c.postOnly ? [] : [post.evidenceLine])] : [])];
  return { title: c.subject.replace(/[\r\n]+/g, ' '), lines, ...(post?.link && !c.postOnly && { link: post.link }), action: c.actions[0]! };
}

/**
 * `postOnly` is for a change that isn't about the post's link: the link's reason and evidence would contradict it.
 * A link field with nothing in it (no reason on a Can't check) is left out rather than shown blank.
 */
const postFields = (p: PostLine, postOnly = false, reasonInLead = false): [string, string][] => [
  ['Post', `${p.channelName} on ${serviceName(p.network)}, scheduled ${p.dueAtLocal}`],
  ['Text', p.excerpt],
  ...(postOnly
    ? []
    : ([
        ['Link', p.link],
        ...(reasonInLead ? [] : [['Why', p.reason]]),
        ['Evidence', p.evidenceLine],
      ] as [string, string][]).filter(([, value]) => value !== '')),
];

// The app's look, in what mail clients keep: tables, inline styles, a web font with a system fallback. A black band
// with the logo, the post as a ticket with its time big, the status as the app's chip, one pink button.
const FONT = "'Sofia Sans',system-ui,-apple-system,'Segoe UI',sans-serif";
const INK = '#0a0a0a';
const INK_2 = '#525252';
const INK_3 = '#6b6b6b';
const RULE = '#e5e5e5';
const LINK = `color:${INK};text-decoration:underline`;
const BUTTON = `display:inline-block;padding:12px 20px;background:#ff2e93;color:#0a0a0a;border-radius:8px;font:650 15px/1.2 ${FONT};text-decoration:none`;
const FOOTER = 'Lastcall · Built on the Buffer API';

/** The app's status chips: violet needs you, pink is held, green is back in the queue. Word and colour together. */
const CHIP: Record<EmailEvent, { word: string; fg: string; bg: string; rule: string }> = {
  stale: { word: 'Stale', fg: '#5b2bc4', bg: '#f1ecff', rule: '#7c4dff' },
  cant_restore: { word: 'Can’t restore', fg: '#5b2bc4', bg: '#f1ecff', rule: '#7c4dff' },
  past_time: { word: 'Held', fg: '#c80062', bg: '#ffe8f3', rule: '#ff2e93' },
  reconnect: { word: 'Sign in again', fg: '#5b2bc4', bg: '#f1ecff', rule: '#7c4dff' },
  welcome: { word: 'Watching your queue', fg: '#525252', bg: '#f4f4f4', rule: '#a3a3a3' },
  first_link: { word: 'Watching', fg: '#525252', bg: '#f4f4f4', rule: '#a3a3a3' },
  media: { word: 'Media problem', fg: '#5b2bc4', bg: '#f1ecff', rule: '#7c4dff' },
  heads_up: { word: 'Can’t check', fg: '#525252', bg: '#f4f4f4', rule: '#a3a3a3' },
  held: { word: 'Held', fg: '#c80062', bg: '#ffe8f3', rule: '#ff2e93' },
  restored: { word: 'Restored', fg: '#15803d', bg: '#e8f7ee', rule: '#22c55e' },
};

/** The post as the app's ticket: when, big; where; the words; then the link, why and evidence as labelled lines. */
function Ticket({ post, postOnly, reasonInLead, event }: { post: PostLine; postOnly?: boolean | undefined; reasonInLead?: boolean | undefined; event: EmailEvent }) {
  const chip = CHIP[event];
  const [, ...rest] = postFields(post, postOnly, reasonInLead);
  const details = rest.filter(([label]) => label !== 'Text');
  return (
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style={`margin:20px 0;border-collapse:separate;border:1px solid ${RULE};border-left:4px solid ${chip.rule};border-radius:12px`}>
      <tr>
        <td style="padding:16px 18px">
          <p style={`margin:0;font:650 22px/1.2 ${FONT};letter-spacing:-0.02em;color:${INK}`}>{post.dueAtLocal}</p>
          <p style={`margin:4px 0 0;font:400 14px/1.4 ${FONT};color:${INK_2}`}>
            {post.channelName} on {serviceName(post.network)}
          </p>
          <p style={`margin:12px 0 0;font:500 17px/1.5 ${FONT};color:${INK}`}>
            <span style={`color:${INK_3};font-weight:400`}>Text: </span>
            {post.excerpt}
          </p>
          {details.length > 0 && (
            <table role="presentation" cellpadding="0" cellspacing="0" style={`margin-top:12px;border-top:1px solid ${RULE};width:100%`}>
              {details.map(([label, value]) => (
                <tr>
                  <td style={`padding:8px 12px 0 0;width:72px;vertical-align:top;font:400 13px/1.5 ${FONT};color:${INK_3}`}>{label}</td>
                  <td style={`padding:8px 0 0;font:400 14px/1.5 ${label === 'Evidence' ? 'ui-monospace,Menlo,Consolas,monospace' : FONT};color:${INK};word-break:break-word`}>
                    {label === 'Link' ? (
                      <a href={value} style={LINK}>
                        {value}
                      </a>
                    ) : (
                      value
                    )}
                  </td>
                </tr>
              ))}
            </table>
          )}
        </td>
      </tr>
    </table>
  );
}

/** The app's chip: an icon-like dot and a word, never colour alone. */
function Chip({ event, reason }: { event: EmailEvent; reason?: string | undefined }) {
  const chip = CHIP[event];
  const word = reason && ['stale', 'held'].includes(event) ? `${chip.word}: ${reason}` : chip.word;
  return (
    <span style={`display:inline-block;padding:4px 10px;border-radius:999px;background:${chip.bg};color:${chip.fg};font:650 13px/1.3 ${FONT}`}>
      <span style={`display:inline-block;width:8px;height:8px;margin-right:6px;border-radius:2px;background:${chip.rule};vertical-align:1px`} />
      {word}
    </span>
  );
}

/** One change: its chip, its lines, the post and the actions. The first action leads; any other is a plain link. */
function Body({ c, post, event }: { c: Content; post?: PostLine | undefined; event: EmailEvent }) {
  return (
    <>
      {c.lead.map((line, i) => (
        <p style={`margin:${i === 0 ? '12px' : '6px'} 0 0;font:400 16px/1.5 ${FONT};color:${i === 0 ? INK : INK_2}`}>{line}</p>
      ))}
      {post && <Ticket post={post} postOnly={c.postOnly} reasonInLead={c.reasonInLead} event={event} />}
      {c.list?.map((p) => <Ticket post={p} event={event} />)}
      {c.actions.length > 0 && (
        <p style="margin:4px 0 0">
          {c.actions.map((a, i) => (
            <a href={a.url} style={i === 0 ? BUTTON : `${LINK};margin-left:16px;font:500 15px/1.2 ${FONT}`}>
              {a.label}
            </a>
          ))}
        </p>
      )}
    </>
  );
}

/** `preheader` is the line mail clients show after the subject in the inbox list: the email's news. */
function Page({ title, preheader, appBaseUrl, children }: { title: string; preheader: string; appBaseUrl: string; children: Child }) {
  return (
    <>
      {raw('<!doctype html>')}
      <html lang="en">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <meta name="color-scheme" content="light" />
          <title>{title}</title>
        </head>
        <body style={`margin:0;padding:0;background:#f4f4f4;color:${INK};font:400 16px/1.55 ${FONT}`}>
          <div style="display:none;max-height:0;overflow:hidden;mso-hide:all">{preheader}</div>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f4">
            <tr>
              <td align="center" style="padding:24px 12px">
                <table role="main" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden">
                  <tr>
                    <td role="banner" style="background:#000000;padding:14px 22px">
                      <img src={`${appBaseUrl}/brand/lastcall-mark-dark-64.png`} width="24" height="24" alt="" style="vertical-align:middle;border:0" />
                      <span style={`margin-left:8px;vertical-align:middle;font:700 17px/1 ${FONT};letter-spacing:-0.03em;color:#fafafa`}>Lastcall</span>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:22px 22px 24px">
                      <h1 style={`margin:0;font:650 22px/1.25 ${FONT};letter-spacing:-0.02em;color:${INK}`}>{title}</h1>
                      {children}
                    </td>
                  </tr>
                  <tr>
                    <td style={`padding:12px 22px;border-top:1px solid ${RULE};font:400 13px/1.5 ${FONT};color:${INK_3}`}>
                      {FOOTER} ·{' '}
                      <a href={`${appBaseUrl}/settings#emails`} style={`color:${INK_3};text-decoration:underline`}>
                        Email settings
                      </a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </body>
      </html>
    </>
  );
}

function textBody(c: Content, post: PostLine | undefined): string[] {
  const block = (p: PostLine) => postFields(p, c.postOnly, c.reasonInLead).map(([label, value]) => `${label}: ${value}`).join('\n');
  return [
    ...c.lead,
    ...(post ? ['', block(post)] : []),
    ...(c.list ?? []).flatMap((p) => ['', block(p)]),
    ...c.actions.flatMap((a) => ['', `${a.label}: ${a.url}`]),
  ];
}

/** Subject, accessible HTML and a plain-text alternative for one event. */
export function renderEmail(event: EmailEvent, data: EmailData, appBaseUrl: string): { subject: string; html: string; text: string } {
  const c = content(event, data, appBaseUrl);
  // No header injection: a channel name or reason never carries a line break into the subject.
  c.subject = c.subject.replace(/[\r\n]+/g, ' ');
  const post = event === 'reconnect' ? undefined : data.post;
  const html = (
    <Page title={c.subject} preheader={c.lead[0]!} appBaseUrl={appBaseUrl}>
      <p style="margin:12px 0 0">
        <Chip event={event} reason={data.post?.reason} />
      </p>
      <Body c={c} post={post} event={event} />
    </Page>
  );
  return { subject: c.subject, html: String(html), text: [c.subject, '', ...textBody(c, post), '', footerText(appBaseUrl)].join('\n') };
}

const footerText = (appBaseUrl: string) => `${FOOTER}\nEmail settings: ${appBaseUrl}/settings#emails`;

/** The digest subject's words, in this order: the glossary's badge words. */
const DIGEST_ORDER: [EmailEvent, string][] = [
  ['stale', 'Stale'],
  ['held', 'Held'],
  ['restored', 'Restored'],
  ['cant_restore', 'Can’t restore'],
  ['past_time', 'Still held'],
  ['heads_up', 'Can’t check'],
  ['media', 'Media problem'],
  ['first_link', 'First link'],
];

/** FR-G3: every queued change in one email, each as its own email would read. The subject counts them: "2 Held, 1 Restored". */
export function renderDigest(items: { event: EmailEvent; data: EmailData }[], appBaseUrl: string): { subject: string; html: string; text: string } {
  const counts = DIGEST_ORDER.flatMap(([event, word]) => {
    const n = items.filter((i) => i.event === event).length;
    return n ? [`${n} ${word}${event === 'media' && n > 1 ? 's' : ''}`] : [];
  });
  const subject = `Lastcall digest: ${counts.join(', ')}`;
  const sections = items.map(({ event, data }) => ({ event, c: content(event, data, appBaseUrl), post: data.post }));
  const html = (
    <Page title={subject} preheader="What changed in your scheduled posts, one post at a time." appBaseUrl={appBaseUrl}>
      {sections.map(({ event, c, post }) => (
        <>
          <h2 style={`margin:28px 0 0;padding-top:20px;border-top:1px solid ${RULE};font:600 17px/1.3 ${FONT}`}>
            <Chip event={event} reason={post?.reason} /> <span style="margin-left:6px">{c.subject}</span>
          </h2>
          <Body c={c} post={post} event={event} />
        </>
      ))}
    </Page>
  );
  const lines = sections.flatMap(({ c, post }) => ['', c.subject, '', ...textBody(c, post)]);
  return { subject, html: String(html), text: [subject, ...lines, '', footerText(appBaseUrl)].join('\n') };
}
