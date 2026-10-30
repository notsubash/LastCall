import { describe, expect, it } from 'vitest';
import { holdEdit, restoreEdit, type ReadPost } from './edits';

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
