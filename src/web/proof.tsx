import { readdirSync, readFileSync } from 'node:fs';
import { Icon } from './icons';
import { Layout, type Shell } from './pages';

// Proof (/proof): the platform audit (harness/claims.ts) published. Each platform Lastcall names, checked on live pages
// with the same code that checks users' links, against the answer decided beforehand. Platforms and the kinds of case
// only: the shops and listings themselves are small businesses' pages, not named here. The newest committed report is
// read once at start; a release reruns the audit (docs/qa/live-checks-runbook.md).

type Result = { platform: string; expect: string; got: string; reason: string; tier: number | null };
type ClaimsFile = { date: string; results: Result[] };
export type PlatformProof = { platform: string; checks: number; right: number; cases: string[]; reads: string[] };
export type Proof = { date: string; checks: number; right: number; platforms: PlatformProof[]; misses: (Result & { label: string })[] };

const READ_FROM: Record<number, string> = { 1: 'its own feed', 2: 'data on the page', 3: 'whether the page is there' };

/** What kind of case one check was, in a reader's words. */
function caseOf(r: Result): string {
  if (r.expect === 'fresh') return 'a live listing';
  if (r.expect === 'cant_check') return 'an unreadable answer';
  if (r.reason === 'page gone') return 'a removed page';
  if (r.reason === 'page moved') return 'a moved page';
  return r.reason === 'video removed' ? 'a removed video' : r.reason;
}

/** The audit, per platform: how many live checks, how many right, which kinds of case, and how Lastcall read them. */
export function summariseClaims(file: ClaimsFile): Proof {
  const by = new Map<string, Result[]>();
  for (const r of file.results) by.set(r.platform, [...(by.get(r.platform) ?? []), r]);
  const platforms = [...by].map(([platform, results]) => ({
    platform,
    checks: results.length,
    right: results.filter((r) => r.got === r.expect).length,
    cases: [...new Set(results.map(caseOf))],
    reads: [...new Set(results.filter((r) => r.got === r.expect && r.tier).map((r) => READ_FROM[r.tier!]!))],
  }));
  const misses = file.results.filter((r) => r.got !== r.expect).map((r) => ({ ...r, label: caseOf(r) }));
  return { date: file.date, checks: file.results.length, right: file.results.length - misses.length, platforms, misses };
}

/** The newest `claims-YYYY-MM-DD.json` in the folder, summarised, or undefined when there is none. */
export function latestProof(dir: URL): Proof | undefined {
  try {
    const newest = readdirSync(dir).filter((f) => /^claims-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().at(-1);
    return newest ? summariseClaims(JSON.parse(readFileSync(new URL(newest, dir), 'utf8')) as ClaimsFile) : undefined;
  } catch {
    return undefined;
  }
}

export const PROOF = latestProof(new URL('../../harness/reports/', import.meta.url));

const longDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const joinWords = (words: string[]) => (words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

/** One line for the landing page, under the platforms. */
export function ProofLine({ proof = PROOF }: { proof?: Proof | undefined }) {
  if (!proof) return null;
  return (
    <p class="proof-line">
      <Icon name="seal-check" />
      <span>
        Checked against live pages on {longDate(proof.date)}: <b>{proof.right} of {proof.checks}</b> right.{' '}
        <a href="/proof">See how</a>
      </span>
    </p>
  );
}

export function ProofPage({ proof = PROOF, shell }: { proof?: Proof | undefined; shell?: Shell }) {
  return (
    <Layout title="Proof · Lastcall" {...shell}>
      <div class="prose proof-page">
        <p class="eyebrow">
          <Icon name="seal-check" />
          Proof
        </p>
        <h1>Checked against live pages</h1>
        {!proof ? (
          <p>The live check hasn’t been published yet.</p>
        ) : (
          <>
            <p class="lede">
              On {longDate(proof.date)}, Lastcall checked {proof.checks} live pages across {proof.platforms.length} platforms with the same code that checks your links. It got{' '}
              <b>
                {proof.right} of {proof.checks}
              </b>{' '}
              right.
            </p>
            <h2>How it was checked</h2>
            <ul>
              <li>For each platform, at least one live page that is still true, and one that isn’t: sold out, removed, or no longer there.</li>
              <li>The right answer was decided from the page itself before Lastcall checked it.</li>
              <li>The same polite reader as always: it says who it is, and asks each site at most once every 5 seconds. No Buffer account is involved.</li>
              <li>A page that’s gone counts on its second sighting, as it does for your posts.</li>
              <li>It’s run again before each release; this page shows the latest run.</li>
            </ul>
            <h2>Platform by platform</h2>
            <table class="proof-table">
              <thead>
                <tr>
                  <th>Platform</th>
                  <th>Checked</th>
                  <th>Read from</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {proof.platforms.map((p) => (
                  <tr>
                    <td>{p.platform}</td>
                    <td>{joinWords(p.cases)}</td>
                    <td>{joinWords(p.reads) || '–'}</td>
                    <td class={p.right === p.checks ? 'is-right' : 'is-wrong'}>
                      <Icon name={p.right === p.checks ? 'check-circle' : 'warning-circle'} />
                      {p.right} of {p.checks}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {proof.misses.length > 0 && (
              <>
                <h2>Where it got it wrong</h2>
                <ul>
                  {proof.misses.map((m) => (
                    <li>
                      {m.platform}, {m.label}: expected {m.expect.replace('_', ' ')}, Lastcall said {m.got.replace('_', ' ')}.
                    </li>
                  ))}
                </ul>
              </>
            )}
            <h2>What this doesn’t prove</h2>
            <p>
              A platform passing here doesn’t mean every page on it can be read: some sites block automated checks. Then Lastcall says Can’t check and leaves the post alone, rather
              than guess. The <a href="/docs/coverage">platforms and coverage</a> page says what each one reads.
            </p>
          </>
        )}
      </div>
    </Layout>
  );
}
