import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { Evidence } from '../core/evidence';

// ADR-0004: checkers and parsers return evidence; only the verdict engine decides (P2-01).

const SRC = fileURLToPath(new URL('../', import.meta.url));
const sourcesIn = (dir: string) =>
  (readdirSync(`${SRC}${dir}`, { recursive: true }) as string[])
    .map((path) => `${dir}/${path.replaceAll('\\', '/')}`)
    .filter((path) => /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path));

describe('checker boundary', () => {
  it('no checker or parser imports the verdict engine', () => {
    const files = [...sourcesIn('checkers'), ...sourcesIn('core/parse')];
    expect(files).toContain('core/parse/shopify.ts');
    const offenders = files.filter((path) => /from ['"][^'"]*verdict/.test(readFileSync(`${SRC}${path}`, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('Evidence has exactly the FR-D1 fields plus reason and notice', () => {
    expectTypeOf<keyof Evidence>().toEqualTypeOf<
      'tier' | 'source' | 'says' | 'detail' | 'rawExcerpt' | 'fetchedAt' | 'reason' | 'notice'
    >();
  });
});
