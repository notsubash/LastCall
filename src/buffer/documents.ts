/** Max aliases per GraphQL document (spec §9). */
const MAX_ALIASES = 30;

export const ACCOUNT = 'query Account { account { id email organizations { id name } } }';

/** Posts per sync page. Provisional: Buffer documents no maximum `first` (Q9). */
export const PAGE_SIZE = 50;

/**
 * Link-carrying fields per PostMetadata union member. Only BlueskyPostMetadata.linkAttachment is verified
 * (docs reference); add a member here once the reference lists it.
 */
const METADATA_LINKS = '__typename ... on BlueskyPostMetadata { linkAttachment { url } }';

const SYNC_NODE = `id status dueAt text channelId shareMode updatedAt tags { id name } assets { source } metadata { ${METADATA_LINKS} }`;
const SYNC_CONNECTION = `{ edges { node { ${SYNC_NODE} } } pageInfo { hasNextPage endCursor } }`;

/**
 * The one sync request per organization (and per page): upcoming scheduled posts, plus the organization's channels,
 * held drafts and tracked sample posts when asked. Without held tags there is no `held` alias (an empty tagIds list
 * is unverified). Samples are dated 6 months ahead, outside the window, so each is read by ID (`s0…`).
 */
export function syncDocument(opts: { channels: boolean; held: boolean; samples?: number }): string {
  const samples = aliasesFor('syncDocument', 's', opts.samples ?? 0);
  const params = ['$org: OrganizationId!', '$start: DateTime!', '$end: DateTime!', '$first: Int!', '$after: String'];
  if (opts.held) params.push('$heldTags: [TagId!]!');
  params.push(...samples.map((a) => `$${a}: PostId!`));
  const fields = [
    `  upcoming: posts(first: $first, after: $after, input: {organizationId: $org, filter: {status: [scheduled], dueAt: {start: $start, end: $end}}, sort: [{field: dueAt, direction: asc}]}) ${SYNC_CONNECTION}`,
  ];
  if (opts.channels) {
    fields.unshift('  channels: channels(input: {organizationId: $org}) { id name service timezone isDisconnected postingSchedule { day paused times } }');
  }
  if (opts.held) {
    fields.push(
      `  held: posts(first: $first, input: {organizationId: $org, filter: {status: [draft], tagIds: $heldTags}}) ${SYNC_CONNECTION}`,
    );
  }
  fields.push(...samples.map((a) => `  ${a}: post(input: { id: $${a} }) { ${SYNC_NODE} }`));
  return `query Sync(${params.join(', ')}) {\n${fields.join('\n')}\n}`;
}

/** Post fields read back after a write or a re-read. */
const POST_FIELDS = 'id status dueAt text shareMode';

/**
 * Error fragments per union (docs reference, checked 2026-10-29). PostActionPayload's members all implement the
 * MutationError interface and include InvalidInputError. DeletePostPayload is DeletePostSuccess | VoidMutationError,
 * so it takes no InvalidInputError fragment.
 */
const POST_ACTION_RESULT = `__typename ... on PostActionSuccess { post { ${POST_FIELDS} } } ... on MutationError { message } ... on InvalidInputError { message }`;

export const CREATE_POST = `mutation CreatePost($input: CreatePostInput!) { createPost(input: $input) { ${POST_ACTION_RESULT} } }`;

export const READ_POST = `query ReadPost($id: PostId!) { post(input: { id: $id }) { ${POST_FIELDS} } }`;

export const EDIT_POST = `mutation EditPost($input: EditPostInput!) { editPost(input: $input) { ${POST_ACTION_RESULT} } }`;

export const DELETE_POST =
  'mutation DeletePost($id: PostId!) { deletePost(input: { id: $id }) { __typename ... on DeletePostSuccess { id } ... on MutationError { message } } }';

/** `$p0: PostId!, $p1: PostId!, …` for aliases `prefix0…prefix(n−1)`, refusing more than MAX_ALIASES. */
function aliasesFor(name: string, prefix: string, n: number): string[] {
  if (n > MAX_ALIASES) throw new Error(`${name}: ${n} posts exceeds ${MAX_ALIASES} aliases`);
  return Array.from({ length: n }, (_, i) => `${prefix}${i}`);
}

/** The batched re-read before a write, aliased p0…p(n−1). Variables are `{ p0: postIds[0], … }`. */
/** With `cards`, it also reads the link-card URL (the metadata field sync reads), so a Quick Swap can see it. */
export function readPostsDocument(n: number, opts: { cards?: boolean } = {}): string {
  const aliases = aliasesFor('readPostsDocument', 'p', n);
  const params = aliases.map((a) => `$${a}: PostId!`).join(', ');
  const card = opts.cards ? ` metadata { ${METADATA_LINKS} }` : '';
  const fields = aliases
    .map((a) => `  ${a}: post(input: { id: $${a} }) { id status dueAt text shareMode tags { id }${card} }`)
    .join('\n');
  return `query ReadPosts(${params}) {\n${fields}\n}`;
}

/** Fields of an edited post, read only from a PostActionSuccess. */
const EDIT_RESULT =
  '__typename ... on PostActionSuccess { post { id status dueAt tags { id } } } ... on MutationError { message } ... on InvalidInputError { message }';

/** The batched hold or restore, aliased e0…e(n−1). Variables are `{ e0: EditPostInput, … }`. */
export function editPostsDocument(n: number): string {
  const aliases = aliasesFor('editPostsDocument', 'e', n);
  const params = aliases.map((a) => `$${a}: EditPostInput!`).join(', ');
  const fields = aliases.map((a) => `  ${a}: editPost(input: $${a}) { ${EDIT_RESULT} }`).join('\n');
  return `mutation EditPosts(${params}) {\n${fields}\n}`;
}

/** The end-to-end script's test posts in one request, aliased c0…c(n−1). Variables are `{ c0: CreatePostInput, … }`. */
export function createPostsDocument(n: number): string {
  const aliases = aliasesFor('createPostsDocument', 'c', n);
  const params = aliases.map((a) => `$${a}: CreatePostInput!`).join(', ');
  const fields = aliases.map((a) => `  ${a}: createPost(input: $${a}) { ${POST_ACTION_RESULT} }`).join('\n');
  return `mutation CreatePosts(${params}) {\n${fields}\n}`;
}

/**
 * A sample post (FR-I2) in one request: `t0` creates the held tag first when it isn't cached yet, then `c0` creates
 * the post. Aliases in a mutation run in order.
 */
export function createSampleDocument(withTag: boolean): string {
  const params = ['$post: CreatePostInput!', ...(withTag ? ['$org: OrganizationId!', '$name: String!', '$color: String!'] : [])];
  const tag = withTag
    ? '  t0: createTag(input: { organizationId: $org, tag: { name: $name, color: $color } }) { __typename ... on TagActionSuccess { tag { id name } } ... on MutationError { message } }\n'
    : '';
  const post = `  c0: createPost(input: $post) { __typename ... on PostActionSuccess { post { ${POST_FIELDS} tags { id } } } ... on MutationError { message } ... on InvalidInputError { message } }`;
  return `mutation CreateSample(${params.join(', ')}) {\n${tag}${post}\n}`;
}

/** Deletes posts Lastcall created, aliased d0…d(n−1). DeletePostPayload has no InvalidInputError member. */
export function deletePostsDocument(n: number): string {
  const aliases = aliasesFor('deletePostsDocument', 'd', n);
  const params = aliases.map((a) => `$${a}: PostId!`).join(', ');
  const fields = aliases
    .map((a) => `  ${a}: deletePost(input: { id: $${a} }) { __typename ... on DeletePostSuccess { id } ... on MutationError { message } }`)
    .join('\n');
  return `mutation DeletePosts(${params}) {\n${fields}\n}`;
}

/** Colour of every held tag Lastcall creates. */
export const HELD_TAG_COLOR = '#B45309';

/**
 * The organization's tags (first page of up to 100, sorted by name), read only when creating a held tag fails:
 * the tag may already exist from an earlier install or a deleted account.
 */
export const HELD_TAGS = 'query HeldTags($org: OrganizationId!) { tagsV2(first: 100, input: { organizationId: $org }) { edges { node { id name } } } }';

/** CreateTagPayload is TagActionSuccess or a MutationError member; it has no InvalidInputError (docs reference). */
export const CREATE_TAG =
  'mutation CreateTag($org: OrganizationId!, $name: String!, $color: String!) { createTag(input: { organizationId: $org, tag: { name: $name, color: $color } }) { __typename ... on TagActionSuccess { tag { id name } } ... on MutationError { message } } }';
