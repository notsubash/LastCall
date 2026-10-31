import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { autoHoldAllowed } from './harnessGate';

describe('autoHoldAllowed (P3-13)', () => {
  let dir: string;
  const report = (date: string, stalePrecision: number) =>
    writeFileSync(join(dir, `report-${date}.json`), JSON.stringify({ summary: { n: 122, stalePrecision } }));

  beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'lastcall-gate-'))));
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('is open when the newest report has 100% Stale precision', () => {
    report('2026-10-30', 0.98);
    report('2026-10-31', 1);
    expect(autoHoldAllowed(dir)).toBe(true);
  });

  it('is closed when the newest report is below 100%, even if an older one was perfect', () => {
    report('2026-10-30', 1);
    report('2026-10-31', 0.98);
    expect(autoHoldAllowed(dir)).toBe(false);
  });

  it('is closed with no report, a missing directory or a bad file', () => {
    expect(autoHoldAllowed(dir)).toBe(false);
    expect(autoHoldAllowed(join(dir, 'missing'))).toBe(false);
    writeFileSync(join(dir, 'report-2026-10-31.json'), '{not json');
    expect(autoHoldAllowed(dir)).toBe(false);
  });

  it('ignores files that are not reports', () => {
    report('2026-10-30', 1);
    writeFileSync(join(dir, 'report-2026-10-31.md'), '# not json');
    writeFileSync(join(dir, 'zzz.json'), JSON.stringify({ summary: { stalePrecision: 0 } }));
    expect(autoHoldAllowed(dir)).toBe(true);
  });
});
