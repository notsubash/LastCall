/** A post as re-read from Buffer immediately before a write. `text` is exactly what Buffer sent. */
export type ReadPost = { id: string; status: string; dueAt: string; text: string; shareMode: string; tagIds: string[] };

/**
 * What an editPost sends. Non-negotiable 3: only draft state, dueAt and tags change, and `text` is the
 * just-read text resent unchanged (an edit without text fails). There is no field for assets or metadata.
 */
export type EditPostInput = {
  id: string;
  text: string;
  saveToDraft: boolean;
  tagIds: string[];
  mode?: 'customScheduled';
  dueAt?: string;
};

/** Hold: the post becomes a draft, keeping its tags plus the held tag (none on a tagless hold). */
export function holdEdit(post: ReadPost, heldTagId: string | null): EditPostInput {
  const tagIds = [...new Set(heldTagId === null ? post.tagIds : [...post.tagIds, heldTagId])];
  return { id: post.id, text: post.text, saveToDraft: true, tagIds };
}

/** Restore: the post is scheduled again at `dueAt` with the tags it had before the hold. */
export function restoreEdit(post: ReadPost, tagIdsBefore: string[], dueAt: string): EditPostInput {
  return { id: post.id, text: post.text, saveToDraft: false, mode: 'customScheduled', dueAt, tagIds: tagIdsBefore };
}
