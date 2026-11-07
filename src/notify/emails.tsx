import { raw } from 'hono/html';
import type { Child } from 'hono/jsx';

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
      if (data.tagless) lead.push("Buffer didn't let Lastcall add the held: tag, so look for this post in Drafts.");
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
        subject: `Can't restore · ${channel}`,
        lead: [
          `Lastcall can't put this post back: ${data.why ?? 'Buffer refused the change'}.`,
          'It stays in your Buffer drafts. You can set a time for it by hand in Buffer, or try again here.',
        ],
        actions: hold,
      };
    case 'heads_up':
      return {
        subject: `Can't check a post due soon · ${channel}`,
        lead: ["Lastcall couldn't check a link in this post twice in a row, and it's due within 2 hours. Lastcall won't act on it."],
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
  ['Post', `${p.network} · ${p.channelName}, scheduled ${p.dueAtLocal}`],
  ['Text', p.excerpt],
  ...(postOnly
    ? []
    : ([
        ['Link', p.link],
        ['Why', p.reason],
        ['Evidence', p.evidenceLine],
      ] as [string, string][])),
];

const LINK = 'color:#284b63';
const BUTTON = 'display:inline-block;padding:12px 20px;background:#284b63;color:#ffffff;border-radius:6px;font-weight:600;text-decoration:none';
const PANEL = 'margin:1rem 0;padding:0.75rem 1rem;background:#fbfcfa;border-radius:6px;';
const FOOTER = 'Lastcall · Built on the Buffer API';

/** The app's ticket colours: yellow needs the user, teal is out of the queue, slate is back in it. */
const TONE: Record<EmailEvent, string> = {
  stale: '#ffd23f',
  cant_restore: '#ffd23f',
  reconnect: '#ffd23f',
  media: '#ffd23f',
  heads_up: '#ffd23f',
  held: '#3c6e71',
  restored: '#284b63',
};

function Ticket({ event }: { event: EmailEvent }) {
  return <span style={`display:inline-block;width:14px;height:14px;margin-right:8px;border-radius:3px;background:${TONE[event]}`} />;
}

function PostBlock({ post, postOnly }: { post: PostLine; postOnly?: boolean | undefined }) {
  return (
    <dl style={PANEL}>
      {postFields(post, postOnly).map(([label, value]) => (
        <>
          <dt style="font-weight:600;font-size:0.875rem;color:#44585f">{label}</dt>
          <dd style="margin:0 0 0.5rem 0">{label === 'Link' ? <a href={value} style={LINK}>{value}</a> : value}</dd>
        </>
      ))}
    </dl>
  );
}

/** One change: its lead, post and actions. */
function Body({ c, post }: { c: Content; post?: PostLine | undefined }) {
  return (
    <>
      {c.lead.map((line) => (
        <p>{line}</p>
      ))}
      {post && <PostBlock post={post} postOnly={c.postOnly} />}
      {c.list?.map((p) => <PostBlock post={p} />)}
      {c.actions.map((a) => (
        <p>
          <a href={a.url} style={BUTTON}>
            {a.label}
          </a>
        </p>
      ))}
    </>
  );
}

function Page({ title, event, children }: { title: string; event?: EmailEvent; children: Child }) {
  return (
    <>
      {raw('<!doctype html>')}
      <html lang="en">
        <head>
          <meta charset="utf-8" />
          <title>{title}</title>
        </head>
        <body style="margin:0;font:16px/1.5 system-ui,sans-serif;color:#14262e;background:#e4ecea">
          <div role="banner" style="padding:10px 16px;background:#284b63;color:#ffffff;font-weight:800;font-size:1.125rem">
            Lastcall
          </div>
          <div role="main" style="max-width:36rem;margin:0 auto;padding:1rem">
            <h1 style="font-size:1.375rem;line-height:1.25;margin:0.5rem 0 1rem">
              {event && <Ticket event={event} />}
              {title}
            </h1>
            {children}
            <p style="color:#44585f;font-size:0.875rem">{FOOTER}</p>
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
    <Page title={c.subject} event={event}>
      <Body c={c} post={post} />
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
          <h2 style="font-size:1.125rem;margin-top:1.75rem">
            <Ticket event={event} />
            {c.subject}
          </h2>
          <Body c={c} post={post} />
        </>
      ))}
    </Page>
  );
  const lines = sections.flatMap(({ c, post }) => ['', c.subject, '', ...textBody(c, post)]);
  return { subject, html: String(html), text: [subject, ...lines, '', FOOTER].join('\n') };
}
