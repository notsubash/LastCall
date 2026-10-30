const ENDPOINT = 'https://api.buffer.com';

export type MockPost = {
  id: string;
  orgId: string;
  channelId: string;
  status: 'scheduled' | 'draft';
  dueAt: string;
  shareMode: string;
  /** Null for a media-only post, as Buffer sends it. */
  text: string | null;
  tags: { id: string; name: string }[];
  metadata: unknown;
  assets: unknown[];
  updatedAt: string;
};
export type MockChannel = {
  id: string;
  orgId: string;
  name: string;
  service: string;
  timezone: string;
  isDisconnected: boolean;
};
type MockState = {
  account: { id: string; email: string };
  organizations: { id: string; name: string }[];
  channels: MockChannel[];
  posts: MockPost[];
  tags: { id: string; orgId: string; name: string }[];
};
type MockRequest = { operation: string; variables: Record<string, unknown> };

type Vars = Record<string, unknown>;
type Handler = (state: MockState, query: string, variables: Vars) => unknown;

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const node = (p: MockPost) => ({
  id: p.id,
  status: p.status,
  dueAt: p.dueAt,
  text: p.text,
  channelId: p.channelId,
  shareMode: p.shareMode,
  updatedAt: p.updatedAt,
  tags: p.tags,
  metadata: p.metadata,
});

/** A posts connection: the cursor is the post ID, `after` resumes behind it. */
function connection(posts: MockPost[], first: number, after: unknown) {
  const start = typeof after === 'string' ? posts.findIndex((p) => p.id === after) + 1 : 0;
  const page = posts.slice(start, start + first);
  return {
    edges: page.map((p) => ({ cursor: p.id, node: node(p) })),
    pageInfo: { hasNextPage: start + first < posts.length, endCursor: page.at(-1)?.id ?? null },
  };
}

/** One handler per operation name. A later task adds its operation here. */
const handlers: Record<string, Handler> = {
  Account: (state) => ({ account: { ...state.account, organizations: state.organizations } }),

  Sync: (state, query, v) => {
    const inOrg = state.posts.filter((p) => p.orgId === v.org);
    const start = Date.parse(String(v.start));
    const end = Date.parse(String(v.end));
    const upcoming = inOrg
      .filter((p) => p.status === 'scheduled' && Date.parse(p.dueAt) >= start && Date.parse(p.dueAt) <= end)
      .sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt));
    const data: Record<string, unknown> = { upcoming: connection(upcoming, Number(v.first), v.after) };
    if (/\bchannels:/.test(query)) {
      data.channels = state.channels
        .filter((c) => c.orgId === v.org)
        .map(({ id, name, service, timezone, isDisconnected }) => ({ id, name, service, timezone, isDisconnected }));
    }
    if (/\bheld:/.test(query)) {
      const heldTags = new Set(v.heldTags as string[]);
      const held = inOrg.filter((p) => p.status === 'draft' && p.tags.some((t) => heldTags.has(t.id)));
      data.held = connection(held, Number(v.first), undefined);
    }
    return data;
  },
};

/**
 * A fake of https://api.buffer.com answering from `state`. An access token the token server does not
 * recognise gets a 401. Every answered request is recorded in `requests`. Other URLs go to the token server.
 */
export function createMockBuffer(tokens: { isAccessTokenValid(token: string): boolean; fetch: typeof fetch }) {
  const state: MockState = {
    account: { id: 'acct_fake_0001', email: 'user@example.com' },
    organizations: [],
    channels: [],
    posts: [],
    tags: [],
  };
  const requests: MockRequest[] = [];

  const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url !== ENDPOINT) return tokens.fetch(input, init);

    const token = new Headers(init?.headers).get('authorization')?.replace(/^Bearer /, '') ?? '';
    if (!tokens.isAccessTokenValid(token)) return json({ errors: [{ message: 'Unauthorized' }] }, 401);

    const { query, variables = {} } = JSON.parse(String(init?.body)) as { query: string; variables?: Vars };
    const operation = /^\s*(?:query|mutation)\s+(\w+)/.exec(query)?.[1] ?? '';
    const handler = handlers[operation];
    if (!handler) throw new Error(`mock Buffer: no handler for operation "${operation}"`);
    requests.push({ operation, variables });
    return json({ data: handler(state, query, variables) }, 200);
  }) as typeof fetch;

  return { fetch: fakeFetch, state, requests };
}
