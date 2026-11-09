import type { ScheduleDay } from '../../src/core/schedule/slots';

const ENDPOINT = 'https://api.buffer.com';

export type MockPost = {
  id: string;
  orgId: string;
  channelId: string;
  status: 'scheduled' | 'draft' | 'sent';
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
  postingSchedule?: ScheduleDay[];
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
type GqlError = { message: string; path: (string | number)[]; extensions?: { code: string } };
/** A union failure queued by `failNext`, as Buffer returns it in place of the success type. */
type Failure = { __typename: string; message: string };
type Ctx = {
  /** Adds Buffer's not-found error for `alias`; that alias's data is null. */
  notFound(alias: string): null;
  /** Adds the error queued by `errorNext` for `alias`, consumed, and returns true; false if none is queued. */
  queuedError(alias: string): boolean;
  /** The queued failure for `alias`, consumed, or undefined. */
  failure(alias: string): Failure | undefined;
};
type Handler = (state: MockState, query: string, variables: Vars, ctx: Ctx) => unknown;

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
  assets: p.assets,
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

const tagRefs = (p: MockPost) => p.tags.map(({ id }) => ({ id }));

/** Applies only the fields Lastcall may change (non-negotiable 3). Metadata and assets are never touched. */
function applyEdit(p: MockPost, input: Vars, tags: MockState['tags']) {
  if (typeof input.text === 'string') p.text = input.text;
  if (typeof input.saveToDraft === 'boolean') p.status = input.saveToDraft ? 'draft' : 'scheduled';
  if (typeof input.mode === 'string') p.shareMode = input.mode;
  if (typeof input.dueAt === 'string') p.dueAt = input.dueAt;
  if (Array.isArray(input.tagIds)) {
    p.tags = (input.tagIds as string[]).map((id) => ({ id, name: tags.find((t) => t.id === id)?.name ?? id }));
  }
}

/** One handler per operation name. A later task adds its operation here. */
const handlers: Record<string, Handler> = {
  Account: (state) => ({ account: { ...state.account, organizations: state.organizations } }),

  Sync: (state, query, v, ctx) => {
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
        .map(({ id, name, service, timezone, isDisconnected, postingSchedule = [] }) => ({
          id,
          name,
          service,
          timezone,
          isDisconnected,
          postingSchedule,
        }));
    }
    if (/\bheld:/.test(query)) {
      const heldTags = new Set(v.heldTags as string[]);
      const held = inOrg.filter((p) => p.status === 'draft' && p.tags.some((t) => heldTags.has(t.id)));
      data.held = connection(held, Number(v.first), undefined);
    }
    for (const [alias, id] of Object.entries(v).filter(([key]) => /^s\d+$/.test(key))) {
      const p = state.posts.find((post) => post.id === id);
      data[alias] = p ? node(p) : ctx.notFound(alias);
    }
    return data;
  },

  ReadPosts: (state, query, v, ctx) =>
    Object.fromEntries(
      Object.entries(v).map(([alias, id]) => {
        if (ctx.queuedError(alias)) return [alias, null];
        const p = state.posts.find((post) => post.id === id);
        if (!p) return [alias, ctx.notFound(alias)];
        const { status, dueAt, text, shareMode } = p;
        // Like Buffer, the link card comes back only when the document asks for it (a Quick Swap's re-read)
        const card = query.includes('metadata') ? { metadata: p.metadata } : {};
        return [alias, { id: p.id, status, dueAt, text, shareMode, tags: tagRefs(p), ...card }];
      }),
    ),

  EditPosts: (state, _query, v, ctx) =>
    Object.fromEntries(
      Object.entries(v).map(([alias, input]) => {
        const failure = ctx.failure(alias);
        if (failure) return [alias, failure];
        const p = state.posts.find((post) => post.id === (input as Vars).id);
        if (!p) return [alias, { __typename: 'NotFound', message: 'Post not found' }];
        applyEdit(p, input as Vars, state.tags);
        const post = { id: p.id, status: p.status, dueAt: p.dueAt, tags: tagRefs(p) };
        return [alias, { __typename: 'PostActionSuccess', post }];
      }),
    ),

  CreatePosts: (state, _query, v, ctx) =>
    Object.fromEntries(
      Object.entries(v).map(([alias, raw]) => {
        const failure = ctx.failure(alias);
        if (failure) return [alias, failure];
        const input = raw as Vars & { assets?: { image: { url: string; metadata: { altText: string } } }[] };
        const channel = state.channels.find((c) => c.id === input.channelId);
        const p: MockPost = {
          id: `post_fake_created_${state.posts.length + 1}`,
          orgId: channel?.orgId ?? '',
          channelId: String(input.channelId),
          status: 'scheduled',
          dueAt: String(input.dueAt),
          shareMode: String(input.mode),
          text: String(input.text),
          tags: [],
          metadata: { __typename: 'BlueskyPostMetadata', linkAttachment: null },
          assets: (input.assets ?? []).map((a) => ({ __typename: 'ImageAsset', source: a.image.url, mimeType: 'image/png', image: { altText: a.image.metadata.altText } })),
          updatedAt: new Date(0).toISOString(),
        };
        state.posts.push(p);
        const { id, status, dueAt, text, shareMode } = p;
        return [alias, { __typename: 'PostActionSuccess', post: { id, status, dueAt, text, shareMode } }];
      }),
    ),

  /** A sample post (FR-I2): `t0` creates the held tag when asked, then `c0` creates the post. */
  CreateSample: (state, query, v, ctx) => {
    const data: Vars = {};
    if (/\bt0:/.test(query)) {
      data.t0 = ctx.queuedError('t0') ? null : (handlers.CreateTag!(state, query, v, { ...ctx, failure: () => ctx.failure('t0') }) as Vars).createTag;
    }
    const created = (handlers.CreatePosts!(state, query, { c0: v.post }, ctx) as Vars).c0 as Vars;
    if (created.__typename === 'PostActionSuccess') (created.post as Vars).tags = [];
    data.c0 = created;
    return data;
  },

  DeletePosts: (state, _query, v, ctx) =>
    Object.fromEntries(
      Object.entries(v).map(([alias, id]) => {
        if (ctx.queuedError(alias)) return [alias, null];
        const failure = ctx.failure(alias);
        if (failure) return [alias, failure];
        const i = state.posts.findIndex((p) => p.id === id);
        if (i < 0) return [alias, { __typename: 'NotFoundError', message: 'Post not found' }];
        state.posts.splice(i, 1);
        return [alias, { __typename: 'DeletePostSuccess', id }];
      }),
    ),

  /** The end-to-end script's full read: content fields included, to compare before and after. */
  E2ERead: (state, _query, v, ctx) =>
    Object.fromEntries(
      Object.entries(v).map(([alias, id]) => {
        const p = state.posts.find((post) => post.id === id);
        if (!p) return [alias, ctx.notFound(alias)];
        const { status, dueAt, text, shareMode, metadata, assets } = p;
        return [alias, { id: p.id, status, dueAt, text, shareMode, tags: tagRefs(p), metadata, assets }];
      }),
    ),

  HeldTags: (state, _query, v) => ({
    tagsV2: { edges: state.tags.filter((t) => t.orgId === v.org).map((t) => ({ node: { id: t.id, name: t.name } })) },
  }),

  CreateTag: (state, _query, v, ctx) => {
    const failure = ctx.failure('createTag');
    if (failure) return { createTag: failure };
    // As Buffer answers (real run, 2026-10-31): one name per organization.
    if (state.tags.some((t) => t.orgId === v.org && t.name === v.name)) {
      return { createTag: { __typename: 'MutationError', message: 'Tag with the same name already exists' } };
    }
    const tag = { id: `tag_fake_${state.tags.length + 1}`, orgId: String(v.org), name: String(v.name) };
    state.tags.push(tag);
    return { createTag: { __typename: 'TagActionSuccess', tag: { id: tag.id, name: tag.name } } };
  },
};

/**
 * A fake of https://api.buffer.com answering from `state`. An access token the token server does not
 * recognise gets a 401. Every answered request is recorded in `requests`. Other URLs go to the token server.
 * `failNext(alias, typename, message)` makes the next answer for that alias the given union failure.
 * `onRequest(fn)` calls `fn(operation, variables)` before each handler runs.
 * `failAfterApply(operation)` makes the next request for that operation apply to `state`, then fail as a network error.
 * `errorNext(alias, error)` makes the next read of that alias null, with the given GraphQL error.
 * `rateLimitNext(seconds)` answers the next API request 429 with that Retry-After.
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
  const failures = new Map<string, Failure[]>();
  const applyThenFail = new Set<string>();
  const queuedErrors = new Map<string, GqlError>();
  let hook: ((operation: string, variables: Vars) => void) | undefined;
  let rateLimitedFor: number | undefined;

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
    hook?.(operation, variables);
    if (rateLimitedFor !== undefined) {
      const seconds = rateLimitedFor;
      rateLimitedFor = undefined;
      return new Response('{}', { status: 429, headers: { 'retry-after': String(seconds) } });
    }
    const errors: GqlError[] = [];
    const ctx: Ctx = {
      notFound: (alias) => (errors.push({ message: 'Post not found', path: [alias], extensions: { code: 'NOT_FOUND' } }), null),
      failure: (alias) => failures.get(alias)?.shift(),
      queuedError: (alias) => {
        const error = queuedErrors.get(alias);
        if (!error) return false;
        queuedErrors.delete(alias);
        errors.push(error);
        return true;
      },
    };
    const data = handler(state, query, variables, ctx);
    if (applyThenFail.delete(operation)) throw new TypeError('fetch failed');
    return json(errors.length > 0 ? { data, errors } : { data }, 200);
  }) as typeof fetch;

  /** Queues a failure: each call fails one more answer for that alias. */
  const failNext = (alias: string, typename: string, message: string) =>
    failures.set(alias, [...(failures.get(alias) ?? []), { __typename: typename, message }]);

  const onRequest = (fn: (operation: string, variables: Vars) => void) => (hook = fn);
  const failAfterApply = (operation: string) => applyThenFail.add(operation);
  const errorNext = (alias: string, error: GqlError) => queuedErrors.set(alias, error);
  const rateLimitNext = (seconds: number) => (rateLimitedFor = seconds);

  return { fetch: fakeFetch, state, requests, failNext, onRequest, failAfterApply, errorNext, rateLimitNext };
}
