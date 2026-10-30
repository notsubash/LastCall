import { describe, expect, it } from 'vitest';
import { ACCOUNT } from './documents';
import { assertSafe, UnsafeRequestError } from './guards';

describe('assertSafe', () => {
  it('rejects shareNow in the document text', () => {
    const doc = 'mutation { createPost(input: { mode: shareNow }) { __typename } }';
    expect(() => assertSafe(doc, {})).toThrow(UnsafeRequestError);
  });

  it('rejects shareNext nested in variables', () => {
    expect(() => assertSafe('mutation M($input: X!) { m(input: $input) }', { input: { mode: 'shareNext' } })).toThrow(
      UnsafeRequestError,
    );
  });

  it('rejects publish modes inside arrays', () => {
    expect(() => assertSafe('query Q { a }', { list: [{ m: ['x', 'shareNow'] }] })).toThrow(UnsafeRequestError);
  });

  it('allows customScheduled and the ACCOUNT document', () => {
    expect(() => assertSafe('mutation { m(input: { mode: customScheduled }) }', { mode: 'customScheduled' })).not.toThrow();
    expect(() => assertSafe(ACCOUNT, {})).not.toThrow();
  });
});
