import { deleteUserData } from '../db/accounts';
import { listTimeline, liveSampleIds } from '../db/queue';
import { endRun } from './freeze';
import { restore } from './holdEngine';
import { deleteSamples, type SampleDeps } from './samples';
import { withUserLock } from './userLock';

export type HeldPost = { holdId: number; excerpt: string; channelName: string; sample: boolean };
export type DeleteResult = {
  restored: number;
  released: number;
  /** Held posts still in the user's Buffer Drafts that a restore was meant to put back. */
  leftInDrafts: HeldPost[];
  /** Held posts left in Drafts on purpose: not in `restoreOnly`. */
  notRestored: HeldPost[];
  /** Holds whose last write Buffer never confirmed: the post may be in Drafts. */
  unsettled: HeldPost[];
  samplesLeft: number;
  deleted: boolean;
};

const postsInStates = (db: SampleDeps['db'], userId: number, states: string[]): HeldPost[] =>
  listTimeline(db, userId)
    .filter((row) => row.hold !== undefined && states.includes(row.hold.state))
    .map((row) => ({ holdId: row.hold!.id, excerpt: row.excerpt, channelName: row.channelName, sample: row.sample === true }));

/** The user's held posts, for the delete pages. */
export const heldPosts = (db: SampleDeps['db'], userId: number) => postsInStates(db, userId, ['held']);

/**
 * FR-A5 "Delete my data": restores the held posts (when asked), deletes the sample posts in Buffer, then every row of
 * the user. `restoreOnly` limits the restore to those holds; the others stay in Drafts. `keepIfLeft` keeps the data
 * when anything that was meant to go (a restore, a sample) is still in Buffer, so a later run can finish the cleanup.
 */
export async function deleteAccount(
  deps: SampleDeps,
  userId: number,
  opts: { restoreFirst: boolean; restoreOnly?: (holdId: number) => boolean; keepIfLeft?: boolean },
): Promise<DeleteResult> {
  const { db } = deps;
  const meant = (holdId: number) => opts.restoreOnly?.(holdId) ?? true;
  // A run still going would hold more posts behind this, then write to a deleted user.
  await endRun(db, userId);
  let restored = 0;
  let released = 0;
  const settled = new Set<number>();
  // A sample is deleted below, so restoring it first would spend 2 requests on nothing.
  const toRestore = heldPosts(db, userId).filter((h) => !h.sample && meant(h.holdId));
  if (opts.restoreFirst && toRestore.length > 0) {
    // A restore that fails doesn't block the deletion: what's left in Drafts is listed.
    try {
      for (const o of await restore(deps, userId, toRestore.map((h) => h.holdId), 'manual')) {
        if (o.kind === 'restored') restored += 1;
        if (o.kind === 'released') released += 1;
        if (o.kind === 'restored' || o.kind === 'released') settled.add(o.holdId);
      }
    } catch (err) {
      console.error(`Restore before delete failed: ${err instanceof Error ? err.name : 'unknown error'}`);
    }
  }
  // Sample posts sit 6 months out: once the data is gone, nothing could ever delete them (1 request).
  try {
    await deleteSamples(deps, userId);
  } catch (err) {
    console.error(`Deleting samples before delete failed: ${err instanceof Error ? err.name : 'unknown error'}`);
  }
  // Listed again inside the lock, just before the delete: an automatic hold may have landed since the restore.
  const left = await withUserLock(userId, async () => {
    const held = heldPosts(db, userId).filter((h) => !settled.has(h.holdId));
    const leftInDrafts = held.filter((h) => h.sample || meant(h.holdId));
    const notRestored = held.filter((h) => !h.sample && !meant(h.holdId));
    const unsettled = postsInStates(db, userId, ['holding', 'restoring']);
    const samplesLeft = liveSampleIds(db, userId).length;
    const keep = opts.keepIfLeft === true && (leftInDrafts.length > 0 || unsettled.length > 0 || samplesLeft > 0);
    if (!keep) deleteUserData(db, userId);
    return { leftInDrafts, notRestored, unsettled, samplesLeft, deleted: !keep };
  });
  return { restored, released, ...left };
}
