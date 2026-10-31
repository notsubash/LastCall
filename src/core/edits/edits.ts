import type { Reason } from '../evidence';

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

/** Tag names, exactly as spec FR-F2 lists them. Two reasons share a tag; the hold row keeps the true reason. */
export const HELD_TAG: Record<Reason | 'frozen', string> = {
  'sold out': 'held: sold out',
  'event sold out': 'held: sold out',
  'job closed': 'held: job closed',
  'event cancelled': 'held: event cancelled',
  'page gone': 'held: page gone',
  'page moved': 'held: page gone',
  'video removed': 'held: video removed',
  frozen: 'held: frozen',
};

/** The held tag for a hold's stored reason. */
export const heldTagName = (reason: string): string => HELD_TAG[reason as keyof typeof HELD_TAG] ?? `held: ${reason}`;
