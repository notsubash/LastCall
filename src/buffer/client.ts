import type { EditPostInput, ReadPost } from '../core/edits/edits';
import { extractLinks } from '../core/url/links';
import { logActivity } from '../db/activity';
import { finishLoggedWrite, logWrite } from '../db/holds';
import { CREATE_TAG, createPostsDocument, createSampleDocument, HELD_TAGS, deletePostsDocument, editPostsDocument, HELD_TAG_COLOR, readPostsDocument } from './documents';
import { UnsafeRequestError } from './guards';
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
  opts: { cards?: boolean } = {},
): Promise<(ReadPost | null)[]> {
  const variables = Object.fromEntries(ids.map((id, i) => [`p${i}`, id]));
  const data = await request<Raw>(gw, grantId, readPostsDocument(ids.length, opts), variables, purpose, { partial: true });
  return ids.map((_, i) => {
    const node = data[`p${i}`];
    if (node == null) return null;
    const { values, tagIds } = postFields(node, ['id', 'status', 'dueAt', 'text', 'shareMode'], purpose);
    const { id, status, dueAt, text, shareMode } = values as Omit<ReadPost, 'tagIds' | 'cardUrls'>;
    if (!opts.cards) return { id, status, dueAt, text, shareMode, tagIds };
    const metadata = (node as { metadata?: unknown }).metadata;
    return { id, status, dueAt, text, shareMode, tagIds, cardUrls: extractLinks('', metadata).map((l) => l.url) };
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

/**
 * The ID of the organization's tag with exactly this name, or undefined. Tags are an experimental surface, so an
 * answer of another shape reads as "not found" rather than an error.
 */
export async function findTag(gw: GatewayDeps, grantId: number, orgId: string, name: string): Promise<string | undefined> {
  // shortcut: reads the first 100 tags only; an organization with more needs `after` paging.
  const data = await request<Raw>(gw, grantId, HELD_TAGS, { org: orgId }, 'find tag');
  const edges = isObject(data.tagsV2) && Array.isArray(data.tagsV2.edges) ? data.tagsV2.edges : [];
  for (const edge of edges) {
    const node = isObject(edge) && isObject(edge.node) ? edge.node : undefined;
    if (node && node.name === name && typeof node.id === 'string') return node.id;
  }
  return undefined;
}

/** A test post for the end-to-end script. Creating a post may carry an image; no edit ever carries assets (ADR-0001). */
export type CreatePostInput = {
  channelId: string;
  text: string;
  schedulingType: 'automatic';
  mode: 'customScheduled';
  dueAt: string;
  assets?: { image: { url: string; metadata: { altText: string } } }[];
};

/**
 * Creates test posts in one request, logged in the WAL first. Each created post becomes a sample post, the only
 * kind `deletePosts` may remove (FR-F8).
 */
export async function createPosts(
  gw: GatewayDeps,
  grantId: number,
  userId: number,
  inputs: CreatePostInput[],
  purpose: string,
): Promise<AliasResult<{ id: string }>[]> {
  const { db } = gw;
  const writeId = logWrite(db, userId, 'createPost', { channelIds: inputs.map((i) => i.channelId), dueAts: inputs.map((i) => i.dueAt) }, gw.now());
  const variables = Object.fromEntries(inputs.map((input, i) => [`c${i}`, input]));
  const data = await request<Raw>(gw, grantId, createPostsDocument(inputs.length), variables, purpose);
  // Each created post is recorded as a sample before the next alias is read, so a bad answer later in the batch
  // never leaves a post Lastcall made but may not delete (FR-F8).
  const record = db.prepare('INSERT OR IGNORE INTO sample_posts (user_id, post_id, created_at) VALUES (?, ?, ?)');
  const results: AliasResult<{ id: string }>[] = [];
  const ids: string[] = [];
  const settle = () => {
    const failed = inputs.length - ids.length;
    finishLoggedWrite(db, userId, writeId, failed === 0 ? `ok:${ids.join(',')}` : `ok:${ids.join(',')}; failed: ${failed}`, gw.now());
  };
  for (let i = 0; i < inputs.length; i++) {
    const result = toResult<unknown>(data[`c${i}`], 'PostActionSuccess', 'post');
    if (!result.ok) {
      results.push(result);
      continue;
    }
    if (!isObject(result.value) || typeof result.value.id !== 'string') {
      settle();
      throw new BufferError(200, `Buffer returned a post without an id for ${purpose}`);
    }
    record.run(userId, result.value.id, gw.now().toISOString());
    ids.push(result.value.id);
    results.push({ ok: true, value: { id: result.value.id } });
  }
  settle();
  logActivity(db, userId, 'test_posts_created', `Created ${ids.length} test posts`, { postIds: ids }, gw.now());
  return results;
}

/** A sample post's input (FR-I2): never assets or metadata. */
export type SamplePostInput = { channelId: string; text: string; schedulingType: 'automatic'; mode: 'customScheduled'; dueAt: string };
export type CreatedPost = { id: string; status: string; dueAt: string; text: string; shareMode: string; tagIds: string[] };

/**
 * A sample post, plus its held tag when `tag` is given, in one request. Each write is logged in the WAL first. The
 * created post is recorded as a sample before anything else is read, so Lastcall may always delete it (FR-F8).
 */
export async function createSamplePost(
  gw: GatewayDeps,
  grantId: number,
  userId: number,
  post: SamplePostInput,
  tag?: { orgId: string; name: string },
): Promise<{ tag?: AliasResult<{ id: string }>; post: AliasResult<CreatedPost> }> {
  const { db } = gw;
  const tagWrite = tag && logWrite(db, userId, 'createTag', { orgId: tag.orgId, name: tag.name }, gw.now());
  const postWrite = logWrite(db, userId, 'createPost', { channelIds: [post.channelId], dueAts: [post.dueAt] }, gw.now());
  const variables: Record<string, unknown> = { post, ...(tag && { org: tag.orgId, name: tag.name, color: HELD_TAG_COLOR }) };
  const data = await request<Raw>(gw, grantId, createSampleDocument(tag !== undefined), variables, 'create sample', { tolerate: ['t0'] });
  const settle = (writeId: number, result: AliasResult<{ id: string }>) =>
    finishLoggedWrite(db, userId, writeId, result.ok ? `ok:${result.value.id}` : `failed: ${result.message || result.type}`, gw.now());

  let tagResult: AliasResult<{ id: string }> | undefined;
  if (tagWrite !== undefined) {
    const raw = toResult<unknown>(data.t0, 'TagActionSuccess', 'tag');
    const tagId = raw.ok && isObject(raw.value) && typeof raw.value.id === 'string' ? raw.value.id : undefined;
    if (raw.ok) tagResult = tagId ? { ok: true, value: { id: tagId } } : { ok: false, type: 'missing', message: 'Buffer returned a tag without an id' };
    else tagResult = raw;
    settle(tagWrite, tagResult);
  }

  const raw = toResult<unknown>(data.c0, 'PostActionSuccess', 'post');
  if (!raw.ok) {
    settle(postWrite, raw);
    return { ...(tagResult && { tag: tagResult }), post: raw };
  }
  const id = isObject(raw.value) && typeof raw.value.id === 'string' ? raw.value.id : undefined;
  if (id === undefined) {
    finishLoggedWrite(db, userId, postWrite, 'failed: Buffer returned a post without an id', gw.now());
    throw new BufferError(200, 'Buffer returned a post without an id for create sample');
  }
  db.prepare('INSERT OR IGNORE INTO sample_posts (user_id, post_id, created_at) VALUES (?, ?, ?)').run(userId, id, gw.now().toISOString());
  settle(postWrite, { ok: true, value: { id } });
  const { values, tagIds } = postFields(raw.value, ['id', 'status', 'dueAt', 'text', 'shareMode'], 'create sample');
  const { status, dueAt, text, shareMode } = values as Omit<CreatedPost, 'tagIds' | 'id'>;
  return { ...(tagResult && { tag: tagResult }), post: { ok: true, value: { id, status, dueAt, text, shareMode, tagIds } } };
}

/** Deletes test posts this user's runs created, in one request. The gateway's guard refuses any other ID. */
export async function deletePosts(gw: GatewayDeps, grantId: number, userId: number, ids: string[], purpose: string): Promise<AliasResult<{ id: string }>[]> {
  const { db } = gw;
  const writeId = logWrite(db, userId, 'deletePost', { postIds: ids }, gw.now());
  const variables = Object.fromEntries(ids.map((id, i) => [`d${i}`, id]));
  let data: Raw;
  try {
    // A post already deleted in Buffer answers not-found on its own alias only.
    data = await request<Raw>(gw, grantId, deletePostsDocument(ids.length), variables, purpose, { partial: true });
  } catch (err) {
    // Refused before sending: nothing reached Buffer, so the write is settled now.
    if (err instanceof UnsafeRequestError) finishLoggedWrite(db, userId, writeId, `refused: ${err.message}`, gw.now());
    throw err;
  }
  const results = ids.map((id, i): AliasResult<{ id: string }> => {
    const result = toResult<unknown>(data[`d${i}`], 'DeletePostSuccess', 'id');
    if (result.ok) return { ok: true, value: { id: String(result.value) } };
    // Not found means it's gone already: the goal of the delete.
    const gone = data[`d${i}`] === null || /not ?found/i.test(`${result.type} ${result.message}`);
    return gone ? { ok: true, value: { id } } : result;
  });
  const deleted = results.filter((r) => r.ok).length;
  finishLoggedWrite(db, userId, writeId, deleted === ids.length ? 'ok' : `ok: ${deleted} of ${ids.length}`, gw.now());
  logActivity(db, userId, 'test_posts_deleted', `Deleted ${deleted} test posts`, { postIds: ids }, gw.now());
  return results;
}
