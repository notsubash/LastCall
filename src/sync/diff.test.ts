import { describe, expect, it } from 'vitest';
import { type CachedPost, type Change, diffSync, type FreshPost } from './diff';

const cached: CachedPost = { id: 'p1', dueAt: '2026-11-02T09:00:00.000Z', textHash: 'h1', linkKeys: ['shop.com/a'], inQueue: true };
const fresh: FreshPost = { id: 'p1', dueAt: '2026-11-02T09:00:00.000Z', textHash: 'h1', linkKeys: ['shop.com/a'] };
const { inQueue: _, ...freshOfCached } = cached;

describe('diffSync', () => {
  it.each<[string, CachedPost[], FreshPost[], Change[]]>([
    ['new post', [], [fresh], [{ kind: 'new', postId: 'p1' }]],
    ['text edited', [cached], [{ ...fresh, textHash: 'h2' }], [{ kind: 'text_edited', postId: 'p1' }]],
    ['links changed', [cached], [{ ...fresh, linkKeys: ['shop.com/b'] }], [{ kind: 'links_changed', postId: 'p1' }]],
    ['due moved', [cached], [{ ...fresh, dueAt: '2026-11-03T09:00:00.000Z' }], [{ kind: 'due_moved', postId: 'p1' }]],
    ['left the queue', [cached], [], [{ kind: 'left_queue', postId: 'p1' }]],
    ['unchanged', [cached], [freshOfCached], []],
    ['already out of the queue and still missing', [{ ...cached, inQueue: false }], [], []],
    [
      'text and links both changed',
      [cached],
      [{ ...fresh, textHash: 'h2', linkKeys: [] }],
      [
        { kind: 'text_edited', postId: 'p1' },
        { kind: 'links_changed', postId: 'p1' },
      ],
    ],
    ['same links in another order', [{ ...cached, linkKeys: ['a', 'b'] }], [{ ...fresh, linkKeys: ['b', 'a'] }], []],
  ])('%s', (_, before, after, changes) => {
    expect(diffSync({ posts: before }, { posts: after })).toEqual(changes);
  });

  it('reports a channel that became disconnected', () => {
    expect(
      diffSync(
        { posts: [], channels: [{ id: 'c1', isDisconnected: false }, { id: 'c2', isDisconnected: true }] },
        { posts: [], channels: [{ id: 'c1', isDisconnected: true }, { id: 'c2', isDisconnected: true }] },
      ),
    ).toEqual([{ kind: 'channel_disconnected', channelId: 'c1' }]);
  });

  it.each([
    ['reconnected', { id: 'c1', isDisconnected: true }, { id: 'c1', isDisconnected: false }],
    ['still connected', { id: 'c1', isDisconnected: false }, { id: 'c1', isDisconnected: false }],
  ])('ignores a channel that is %s', (_, b, a) => {
    expect(diffSync({ posts: [], channels: [b] }, { posts: [], channels: [a] })).toEqual([]);
  });

  it('ignores channels unless both sides have them', () => {
    const disconnected = [{ id: 'c1', isDisconnected: true }];
    expect(diffSync({ posts: [] }, { posts: [], channels: disconnected })).toEqual([]);
    expect(diffSync({ posts: [], channels: [{ id: 'c1', isDisconnected: false }] }, { posts: [] })).toEqual([]);
  });
});
