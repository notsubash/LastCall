import { raw } from 'hono/html';
import type { Child } from 'hono/jsx';
import { serviceName } from '../web/service';

// One email per change (FR-G1), each naming the post, the link, the reason and its evidence (FR-G2). Action links
// open a confirm page in the app that needs a session and POSTs: no email link changes anything by itself.

export type EmailEvent = 'stale' | 'held' | 'restored' | 'cant_restore' | 'reconnect' | 'heads_up' | 'media';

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
};

type Action = { label: string; url: string };
type Content = { subject: string; lead: string[]; actions: Action[]; list?: PostLine[]; postOnly?: boolean };

const confirm = (appBaseUrl: string, query: Record<string, string>) => `${appBaseUrl}/confirm?${new URLSearchParams(query).toString()}`;

function content(event: EmailEvent, data: EmailData, appBaseUrl: string): Content {
  const post = data.post;
  const channel = post?.channelName ?? 'your queue';
  const hold = post?.holdId === undefined ? [] : [{ label: 'Restore this post', url: confirm(appBaseUrl, { action: 'restore', hold: String(post.holdId) }) }];
  switch (event) {
    case 'stale': {
      const actions: Action[] = post ? [{ label: 'Hold this post', url: confirm(appBaseUrl, { action: 'hold', post: post.postId }) }] : [];
      if (post?.matchKey) actions.push({ label: 'Ignore this link', url: confirm(appBaseUrl, { action: 'ignore', post: post.postId, link: post.matchKey }) });
      const lead = ['Its link is no longer true. Lastcall changed nothing in Buffer.'];
      if (data.couldNotHold) lead.push(`Automatic hold refused by Buffer: ${data.couldNotHold}`);
      return { subject: `Stale: ${post?.reason ?? 'link'} · ${channel}`, lead, actions };
    }
    case 'held': {
      const lead = ['Moved to your Buffer drafts. It won’t publish while its link is stale.'];
      if (data.tagless) lead.push('Buffer didn’t let Lastcall add the held: tag. Look for it in Drafts.');
      lead.push('Back at its time when the link is fresh.');
      return { subject: `Held: ${post?.reason ?? 'link'} · ${channel}`, lead, actions: hold };
    }
    case 'restored': {
      const at = data.restoredAtLocal ?? post?.dueAtLocal ?? '';
      const lead = [`Back in your Buffer queue for ${at}.`];
      if (data.slot) lead.push('Its original time had passed: it took the next free slot in the posting schedule.');
      return { subject: `Restored · ${channel}`, lead, actions: [] };
    }
    case 'cant_restore':
      return {
        subject: `Can’t restore · ${channel}`,
        lead: [
          `Can’t put it back: ${data.why ?? 'Buffer refused the change'}.`,
          'It stays in your Buffer drafts. Set a time in Buffer, or try again here.',
        ],
        actions: hold,
      };
    case 'heads_up':
      return {
        subject: `Can’t check a post due soon · ${channel}`,
        lead: ['Couldn’t check its link twice in a row, and it’s due within 2 hours. Lastcall won’t act on it.'],
        actions: [],
      };
    case 'media':
      return {
        subject: `Media problem · ${channel}`,
        lead: [`An image or video may not publish: ${data.why ?? 'it could not be read'}. Lastcall changed nothing in Buffer.`],
        actions: [],
        postOnly: true,
      };
    case 'reconnect':
      return {
        subject: 'Reconnect Lastcall to Buffer',
        lead: [
          'Lastcall lost its connection to Buffer. Checks and holds have stopped.',
          `Sign in again to resume: ${appBaseUrl}/auth/login`,
          ...(data.heldPosts?.length ? ['These posts stay in your Buffer drafts until you restore them, here or in Buffer:'] : []),
        ],
        actions: [{ label: 'Sign in again', url: `${appBaseUrl}/auth/login` }],
        list: data.heldPosts ?? [],
      };
  }
}

/** `postOnly` is for a change that isn't about the post's link: the link's reason and evidence would contradict it. */
const postFields = (p: PostLine, postOnly = false): [string, string][] => [
  ['Post', `${p.channelName} on ${serviceName(p.network)}, scheduled ${p.dueAtLocal}`],
  ['Text', p.excerpt],
  ...(postOnly
    ? []
    : ([
        ['Link', p.link],
        ['Why', p.reason],
        ['Evidence', p.evidenceLine],
      ] as [string, string][])),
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

/** The app's status chips: yellow needs you, pink is held, green is back in the queue. Word and colour together. */
const CHIP: Record<EmailEvent, { word: string; fg: string; bg: string; rule: string }> = {
  stale: { word: 'Stale', fg: '#7a5c00', bg: '#fff7cc', rule: '#f2c200' },
  cant_restore: { word: 'Can’t restore', fg: '#7a5c00', bg: '#fff7cc', rule: '#f2c200' },
  reconnect: { word: 'Reconnect', fg: '#7a5c00', bg: '#fff7cc', rule: '#f2c200' },
  media: { word: 'Media problem', fg: '#7a5c00', bg: '#fff7cc', rule: '#f2c200' },
  heads_up: { word: 'Can’t check', fg: '#525252', bg: '#f4f4f4', rule: '#a3a3a3' },
  held: { word: 'Held', fg: '#c80062', bg: '#ffe8f3', rule: '#ff2e93' },
  restored: { word: 'Restored', fg: '#15803d', bg: '#e8f7ee', rule: '#22c55e' },
};

/** The post as the app's ticket: when, big; where; the words; then the link, why and evidence as labelled lines. */
function Ticket({ post, postOnly, event }: { post: PostLine; postOnly?: boolean | undefined; event: EmailEvent }) {
  const chip = CHIP[event];
  const [, ...rest] = postFields(post, postOnly);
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
      {post && <Ticket post={post} postOnly={c.postOnly} event={event} />}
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

function Page({ title, appBaseUrl, children }: { title: string; appBaseUrl: string; children: Child }) {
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
                    <td style={`padding:12px 22px;border-top:1px solid ${RULE};font:400 13px/1.5 ${FONT};color:${INK_3}`}>{FOOTER}</td>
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
  const block = (p: PostLine) => postFields(p, c.postOnly).map(([label, value]) => `${label}: ${value}`).join('\n');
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
    <Page title={c.subject} appBaseUrl={appBaseUrl}>
      <p style="margin:12px 0 0">
        <Chip event={event} reason={data.post?.reason} />
      </p>
      <Body c={c} post={post} event={event} />
    </Page>
  );
  return { subject: c.subject, html: String(html), text: [c.subject, '', ...textBody(c, post), '', FOOTER].join('\n') };
}

/** FR-G3: every queued change in one email, each as its own email would read. */
export function renderDigest(items: { event: EmailEvent; data: EmailData }[], appBaseUrl: string): { subject: string; html: string; text: string } {
  const subject = `Lastcall digest: ${items.length} ${items.length === 1 ? 'change' : 'changes'}`;
  const sections = items.map(({ event, data }) => ({ event, c: content(event, data, appBaseUrl), post: data.post }));
  const html = (
    <Page title={subject} appBaseUrl={appBaseUrl}>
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
  return { subject, html: String(html), text: [subject, ...lines, '', FOOTER].join('\n') };
}
