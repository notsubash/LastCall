import { describe, expect, it } from 'vitest';
import { holdEdit, restoreEdit, swapEdit, type ReadPost } from './edits';

const DUE = '2027-06-01T09:00:00.000Z';
const read = (over: Partial<ReadPost> = {}): ReadPost => ({
  id: 'post_1',
  status: 'scheduled',
  dueAt: DUE,
  text: 'Last few left 🎉 https://shop.example/products/tee  \n',
  shareMode: 'customScheduled',
  tagIds: ['tag_a'],
  ...over,
});

describe('holdEdit', () => {
  it('resends the read text unchanged, emoji and trailing whitespace included', () => {
    const post = read();
    expect(holdEdit(post, 'tag_held').text).toBe(post.text);
  });

  it('turns the post into a draft and adds the held tag to the existing tags', () => {
    expect(holdEdit(read(), 'tag_held')).toEqual({
      id: 'post_1',
      text: read().text,
      saveToDraft: true,
      tagIds: ['tag_a', 'tag_held'],
    });
  });

  it('does not duplicate a held tag the post already has', () => {
    expect(holdEdit(read({ tagIds: ['tag_held', 'tag_a'] }), 'tag_held').tagIds).toEqual(['tag_held', 'tag_a']);
  });

  it('keeps the existing tags on a tagless hold', () => {
    expect(holdEdit(read({ tagIds: ['tag_a', 'tag_b'] }), null).tagIds).toEqual(['tag_a', 'tag_b']);
  });

  it('never carries assets, metadata, mode or dueAt', () => {
    expect(Object.keys(holdEdit(read(), 'tag_held')).sort()).toEqual(['id', 'saveToDraft', 'tagIds', 'text']);
  });
});

describe('restoreEdit', () => {
  const held = read({ status: 'draft', tagIds: ['tag_a', 'tag_held'] });

  it('resends the read text unchanged', () => {
    expect(restoreEdit(held, ['tag_a'], DUE).text).toBe(held.text);
  });

  it('schedules the post at the given time with the tags from before the hold', () => {
    expect(restoreEdit(held, ['tag_a'], DUE)).toEqual({
      id: 'post_1',
      text: held.text,
      saveToDraft: false,
      mode: 'customScheduled',
      dueAt: DUE,
      tagIds: ['tag_a'],
    });
  });

  it('restores an empty tag list when the post had no tags before', () => {
    expect(restoreEdit(held, [], DUE).tagIds).toEqual([]);
  });

  it('never carries assets or metadata', () => {
    const keys = Object.keys(restoreEdit(held, ['tag_a'], DUE));
    expect(keys).not.toContain('assets');
    expect(keys).not.toContain('metadata');
  });
});

describe('swapEdit (ADR-0009)', () => {
  const read = (text: string): ReadPost => ({ id: 'p1', status: 'draft', dueAt: '2026-11-10T09:00:00.000Z', text, shareMode: 'customScheduled', tagIds: ['t-held', 't1'] });
  const OLD = 'https://shop.test/products/tee';
  const NEW = 'https://shop.test/collections/hoodies';

  it.each([
    ['the URL alone', `Tee's back ${OLD}`, `Tee's back ${NEW}`],
    ['every copy, and a full stop after it', `${OLD} or ${OLD}.`, `${NEW} or ${NEW}.`],
    ['the link as written, with tracking and a trailing slash', `Get it: ${OLD}/?utm_source=bsky!`, `Get it: ${NEW}!`],
    ['the host in upper case', 'Get it: https://Shop.TEST/products/tee', `Get it: ${NEW}`],
    ['in brackets', `(${OLD})`, `(${NEW})`],
  ])('replaces %s and nothing else', (_, text, swapped) => {
    expect(swapEdit(read(text), OLD, NEW, ['t1'], '2026-11-10T09:00:00.000Z')).toEqual({
      id: 'p1',
      text: swapped,
      saveToDraft: false,
      mode: 'customScheduled',
      dueAt: '2026-11-10T09:00:00.000Z',
      tagIds: ['t1'],
    });
  });

  it.each([
    ['a longer URL that starts with it', `${OLD}-shirt`],
    ['a longer path', `${OLD}/size-l`],
    ['a file extension', `${OLD}.html`],
    ['a path parameter', `${OLD};size=l`],
    ['another host that ends in it', 'www.my-shop.test/products/tee or https://www.shop.test.example/products/tee'],
    ['a bare host with no scheme or www., which sync never reads as a link', 'shop.test/products/tee'],
    ['a handle', '@shop.test/products/tee'],
    ['the link only in a link card', 'Tee is back, link below'],
  ])('leaves %s alone and refuses', (_, text) => {
    expect(swapEdit(read(text), OLD, NEW, [], '2026-11-10T09:00:00.000Z')).toBeNull();
  });

  it('treats $ in the new URL as text', () => {
    expect(swapEdit(read(OLD), OLD, 'https://x.test/?a=$1', [], '2026-11-10T09:00:00.000Z')!.text).toBe('https://x.test/?a=$1');
  });
});
