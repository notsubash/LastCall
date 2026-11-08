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
      const lead = ['A link in this scheduled post is no longer true. Lastcall changed nothing in Buffer.'];
      if (data.couldNotHold) lead.push(`Lastcall tried to hold it automatically, but Buffer refused: ${data.couldNotHold}`);
      return { subject: `Stale: ${post?.reason ?? 'link'} · ${channel}`, lead, actions };
    }
    case 'held': {
      const lead = ['Lastcall moved this post to your Buffer drafts, so it will not publish while its link is stale.'];
      if (data.tagless) lead.push('Buffer didn’t let Lastcall add the held: tag, so look for this post in Drafts.');
      lead.push('Lastcall puts it back at its time when the link is fresh again.');
      return { subject: `Held: ${post?.reason ?? 'link'} · ${channel}`, lead, actions: hold };
    }
    case 'restored': {
      const at = data.restoredAtLocal ?? post?.dueAtLocal ?? '';
      const lead = [`Lastcall put this post back in your Buffer queue for ${at}.`];
      if (data.slot) lead.push('Its original time had passed, so it took the next free slot in the channel’s posting schedule.');
      return { subject: `Restored · ${channel}`, lead, actions: [] };
    }
    case 'cant_restore':
      return {
        subject: `Can’t restore · ${channel}`,
        lead: [
          `Lastcall can’t put this post back: ${data.why ?? 'Buffer refused the change'}.`,
          'It stays in your Buffer drafts. You can set a time for it by hand in Buffer, or try again here.',
        ],
        actions: hold,
      };
    case 'heads_up':
      return {
        subject: `Can’t check a post due soon · ${channel}`,
        lead: ['Lastcall couldn’t check a link in this post twice in a row, and it’s due within 2 hours. Lastcall won’t act on it.'],
        actions: [],
      };
    case 'media':
      return {
        subject: `Media problem · ${channel}`,
        lead: [`An image or video in this post may not publish: ${data.why ?? 'it could not be read'}. Lastcall changed nothing in Buffer.`],
        actions: [],
        postOnly: true,
      };
    case 'reconnect':
      return {
        subject: 'Reconnect Lastcall to Buffer',
        lead: [
          'Lastcall lost its connection to your Buffer account, so it has stopped checking and acting for you.',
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

const INK = '#0a0a0a';
const INK_2 = '#525252';
const RULE = '#e5e5e5';
const LINK = 'color:#0a0a0a';
const BUTTON = 'display:inline-block;padding:12px 20px;background:#d6006b;color:#ffffff;border-radius:8px;font-weight:600;text-decoration:none';
const WORDS = 'font-weight:500';
const FOOTER = 'Lastcall · Built on the Buffer API';

/** The app's status colours: amber needs the user, pink is held, green is back in the queue. */
const TONE: Record<EmailEvent, string> = {
  stale: '#f59e0b',
  cant_restore: '#f59e0b',
  reconnect: '#f59e0b',
  media: '#f59e0b',
  heads_up: '#f59e0b',
  held: '#ff2e93',
  restored: '#22c55e',
};

function PostBlock({ post, postOnly, tone }: { post: PostLine; postOnly?: boolean | undefined; tone: string }) {
  return (
    <dl style={`margin:1.25rem 0;padding:0.875rem 1rem;background:#fafafa;border:1px solid #e5e5e5;border-radius:12px;border-left:4px solid ${tone}`}>
      {postFields(post, postOnly).map(([label, value]) => (
        <>
          <dt style={`font-size:0.875rem;color:${INK_2}`}>{label}</dt>
          <dd style={`margin:0 0 0.5rem 0${label === 'Text' ? `;${WORDS}` : ''}`}>{label === 'Link' ? <a href={value} style={LINK}>{value}</a> : value}</dd>
        </>
      ))}
    </dl>
  );
}

/** One change: its lead, post and actions. The first action leads; any other is a plain link beside it. */
function Body({ c, post, event }: { c: Content; post?: PostLine | undefined; event: EmailEvent }) {
  return (
    <>
      {c.lead.map((line) => (
        <p>{line}</p>
      ))}
      {post && <PostBlock post={post} postOnly={c.postOnly} tone={TONE[event]} />}
      {c.list?.map((p) => <PostBlock post={p} tone={TONE[event]} />)}
      {c.actions.length > 0 && (
        <p>
          {c.actions.map((a, i) => (
            <a href={a.url} style={i === 0 ? BUTTON : `${LINK};margin-left:1rem`}>
              {a.label}
            </a>
          ))}
        </p>
      )}
    </>
  );
}

function Page({ title, children }: { title: string; children: Child }) {
  return (
    <>
      {raw('<!doctype html>')}
      <html lang="en">
        <head>
          <meta charset="utf-8" />
          <title>{title}</title>
        </head>
        <body style={`margin:0;font:16px/1.55 system-ui,sans-serif;color:${INK};background:#ffffff`}>
          <div role="main" style="max-width:36rem;margin:0 auto;padding:1.5rem 1rem">
            <p role="banner" style={`margin:0 0 1.5rem;padding-bottom:0.75rem;border-bottom:1px solid ${RULE};font-weight:600`}>
              Lastcall
            </p>
            <h1 style="font:650 1.625rem/1.2 system-ui,sans-serif;letter-spacing:-0.02em;margin:0 0 1rem">{title}</h1>
            {children}
            <p style={`margin-top:2rem;padding-top:0.75rem;border-top:1px solid ${RULE};color:${INK_2};font-size:0.875rem`}>{FOOTER}</p>
          </div>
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
    <Page title={c.subject}>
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
    <Page title={subject}>
      {sections.map(({ event, c, post }) => (
        <>
          <h2 style={`font-size:1.125rem;line-height:1.3;font-weight:500;margin:2rem 0 0.5rem;padding-top:1rem;border-top:1px solid ${RULE}`}>{c.subject}</h2>
          <Body c={c} post={post} event={event} />
        </>
      ))}
    </Page>
  );
  const lines = sections.flatMap(({ c, post }) => ['', c.subject, '', ...textBody(c, post)]);
  return { subject, html: String(html), text: [subject, ...lines, '', FOOTER].join('\n') };
}
