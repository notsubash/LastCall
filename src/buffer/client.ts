import type { EditPostInput, ReadPost } from '../core/edits/edits';
import { CREATE_TAG, editPostsDocument, HELD_TAG_COLOR, readPostsDocument } from './documents';
import { type AliasResult, BufferError, type GatewayDeps, request, toResult } from './gateway';

type EditedPost = { id: string; status: string; dueAt: string; tagIds: string[] };

type Raw = Record<string, unknown>;
const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null;

/** The given string fields and `tags { id }` of a post node, or a BufferError naming the first bad field. */
function postFields(
  node: unknown,
  fields: string[],
  purpose: string,
): { values: Record<string, string>; tagIds: string[] } {
  if (!isObject(node)) throw new BufferError(200, `Buffer returned no post object for ${purpose}`);
  const values: Record<string, string> = {};
  for (const field of fields) {
    const value = node[field];
    if (typeof value !== 'string') throw new BufferError(200, `Buffer post has no ${field} for ${purpose}`);
    values[field] = value;
  }
  const tags = node.tags;
  if (!Array.isArray(tags) || !tags.every((t) => isObject(t) && typeof t.id === 'string')) {
    throw new BufferError(200, `Buffer post has no tags for ${purpose}`);
  }
  return { values, tagIds: tags.map((t) => (t as { id: string }).id) };
}

/** Re-reads posts in one request. A post deleted in Buffer comes back null. `text` is passed through untouched. */
export async function readPosts(
  gw: GatewayDeps,
  grantId: number,
  ids: string[],
  purpose: string,
): Promise<(ReadPost | null)[]> {
  const variables = Object.fromEntries(ids.map((id, i) => [`p${i}`, id]));
  const data = await request<Raw>(gw, grantId, readPostsDocument(ids.length), variables, purpose, { partial: true });
  return ids.map((_, i) => {
    const node = data[`p${i}`];
    if (node == null) return null;
    const { values, tagIds } = postFields(node, ['id', 'status', 'dueAt', 'text', 'shareMode'], purpose);
    const { id, status, dueAt, text, shareMode } = values as Omit<ReadPost, 'tagIds'>;
    return { id, status, dueAt, text, shareMode, tagIds };
  });
}

/** Sends the edits in one request. Each alias is ok only as a PostActionSuccess; a failure carries no post fields. */
export async function editPosts(
  gw: GatewayDeps,
  grantId: number,
  inputs: EditPostInput[],
  purpose: string,
): Promise<AliasResult<EditedPost>[]> {
  const variables = Object.fromEntries(inputs.map((input, i) => [`e${i}`, input]));
  const data = await request<Raw>(gw, grantId, editPostsDocument(inputs.length), variables, purpose);
  return inputs.map((_, i) => {
    const result = toResult<unknown>(data[`e${i}`], 'PostActionSuccess', 'post');
    if (!result.ok) return result;
    const { values, tagIds } = postFields(result.value, ['id', 'status', 'dueAt'], purpose);
    const { id, status, dueAt } = values as Omit<EditedPost, 'tagIds'>;
    return { ok: true, value: { id, status, dueAt, tagIds } };
  });
}

/** Creates a held tag in the organization. Needs organization admin; a refusal comes back as a failed result. */
export async function createTag(
  gw: GatewayDeps,
  grantId: number,
  orgId: string,
  name: string,
): Promise<AliasResult<{ id: string }>> {
  const data = await request<Raw>(gw, grantId, CREATE_TAG, { org: orgId, name, color: HELD_TAG_COLOR }, 'createTag');
  const result = toResult<unknown>(data.createTag, 'TagActionSuccess', 'tag');
  if (!result.ok) return result;
  if (!isObject(result.value) || typeof result.value.id !== 'string') {
    throw new BufferError(200, 'Buffer returned a tag without an id');
  }
  return { ok: true, value: { id: result.value.id } };
}
