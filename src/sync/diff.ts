export type CachedPost = { id: string; dueAt: string; textHash: string; linkKeys: string[]; inQueue: boolean };
export type FreshPost = { id: string; dueAt: string; textHash: string; linkKeys: string[] };
export type Change =
  | { kind: 'new' | 'text_edited' | 'links_changed' | 'due_moved' | 'left_queue'; postId: string }
  | { kind: 'channel_disconnected'; channelId: string };

type ChannelState = { id: string; isDisconnected: boolean };

function sameKeys(a: string[], b: string[]): boolean {
  const set = new Set(a);
  return set.size === new Set(b).size && b.every((key) => set.has(key));
}

/** What changed between the cached queue and a fresh sync. Pure; one post can yield several changes. */
export function diffSync(
  before: { posts: CachedPost[]; channels?: ChannelState[] },
  after: { posts: FreshPost[]; channels?: ChannelState[] },
): Change[] {
  const changes: Change[] = [];
  const cached = new Map(before.posts.map((p) => [p.id, p]));
  const freshIds = new Set(after.posts.map((p) => p.id));

  for (const post of after.posts) {
    const old = cached.get(post.id);
    if (!old) {
      changes.push({ kind: 'new', postId: post.id });
      continue;
    }
    if (old.textHash !== post.textHash) changes.push({ kind: 'text_edited', postId: post.id });
    if (!sameKeys(old.linkKeys, post.linkKeys)) changes.push({ kind: 'links_changed', postId: post.id });
    if (Date.parse(old.dueAt) !== Date.parse(post.dueAt)) changes.push({ kind: 'due_moved', postId: post.id });
  }
  for (const old of before.posts) {
    if (old.inQueue && !freshIds.has(old.id)) changes.push({ kind: 'left_queue', postId: old.id });
  }

  if (before.channels && after.channels) {
    const wasDisconnected = new Map(before.channels.map((c) => [c.id, c.isDisconnected]));
    for (const c of after.channels) {
      if (c.isDisconnected && wasDisconnected.get(c.id) === false) {
        changes.push({ kind: 'channel_disconnected', channelId: c.id });
      }
    }
  }
  return changes;
}
