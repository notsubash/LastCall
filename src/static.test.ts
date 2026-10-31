import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('./', import.meta.url));

/** Every non-test source file under src/, as forward-slash paths relative to the repo root. */
const sources = (readdirSync(SRC, { recursive: true }) as string[])
  .map((path) => `src/${path.replaceAll('\\', '/')}`)
  .filter((path) => /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path));
const filesContaining = (needle: string) =>
  sources.filter((path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').includes(needle));

describe('one door per Buffer host', () => {
  it('finds the source files', () => {
    expect(sources).toContain('src/buffer/gateway.ts');
  });

  it('api.buffer.com appears only in the gateway', () => {
    expect(filesContaining('api.buffer.com')).toEqual(['src/buffer/gateway.ts']);
  });

  it('auth.buffer.com/token appears only in the OAuth client', () => {
    expect(filesContaining('auth.buffer.com/token')).toEqual(['src/auth/oauth.ts']);
  });
});

describe('P3-17 deletePost (FR-F8)', () => {
  it('the deletePost mutation is written only in the documents module', () => {
    expect(filesContaining('deletePost(')).toEqual(['src/buffer/documents.ts']);
  });

  it('only the client sends a delete document, through the gateway and its guard', () => {
    const users = [...new Set([...filesContaining('deletePostsDocument'), ...filesContaining('DELETE_POST')])].sort();
    expect(users).toEqual(['src/buffer/client.ts', 'src/buffer/documents.ts']);
  });
});
