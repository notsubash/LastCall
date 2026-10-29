/** Max aliases per GraphQL document (spec §9). */
const MAX_ALIASES = 30;

export const ACCOUNT = 'query Account { account { id email organizations { id name } } }';

/** One query listing channels for every organization, aliased o0…oN. Variables are `{ o0: orgIds[0], … }`. */
export function channelsDocument(orgIds: string[]): string {
  if (orgIds.length > MAX_ALIASES) {
    throw new Error(`channelsDocument: ${orgIds.length} organizations exceeds ${MAX_ALIASES} aliases`);
  }
  const aliases = orgIds.map((_, i) => `o${i}`);
  const params = aliases.map((a) => `$${a}: OrganizationId!`).join(', ');
  const fields = aliases
    .map((a) => `  ${a}: channels(input: {organizationId: $${a}}) { id name service isDisconnected }`)
    .join('\n');
  return `query Channels(${params}) {\n${fields}\n}`;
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
