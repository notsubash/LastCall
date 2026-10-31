import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const REPORT = /^report-.+\.json$/;

/**
 * Spec §13.4: automatic holds are offered only while the newest accuracy-harness report shows 100% Stale
 * precision. No report, or one that can't be read, keeps them off.
 */
export function autoHoldAllowed(reportsDir: string): boolean {
  try {
    const newest = readdirSync(reportsDir).filter((name) => REPORT.test(name)).sort().at(-1);
    if (!newest) return false;
    const report = JSON.parse(readFileSync(join(reportsDir, newest), 'utf8')) as { summary?: { stalePrecision?: unknown } };
    return report.summary?.stalePrecision === 1;
  } catch {
    return false;
  }
}
