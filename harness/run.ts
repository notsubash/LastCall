import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gatherEvidence } from '../src/checkers/gather';
import { route } from '../src/core/url/links';
import { decide } from '../src/core/verdict/decide';
import { checkerUserAgent, createFetcher } from '../src/fetcher/fetcher';
import type { CorpusRow } from './corpus';
import { summarize, type HarnessResult } from './metrics';

// Accuracy harness runner (spec §13.4): every corpus URL through the real fetcher, checkers and verdict engine.
// One check per URL, so tier-3 gone/moved shows as Checking (never Stale): that lowers recall, never precision.
// Run: npx tsx harness/run.ts   (0 Buffer requests). Exits 1 when Stale precision is below 100%.

const HERE = new URL('./', import.meta.url);
const now = () => new Date();
const fetchPage = createFetcher({
  fetch,
  now,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  userAgent: checkerUserAgent(process.env.APP_BASE_URL ?? 'https://lastcall.subash-pandey.com'),
});

async function check(row: CorpusRow): Promise<HarnessResult> {
  const started = Date.now();
  let url = row.url;
  if (route(url) === 'shortener') {
    const res = await fetchPage(url);
    url = res.ok ? res.finalUrl : url;
  }
  const evidence = route(url) === 'shortener' ? [] : await gatherEvidence({ fetchPage, now }, url);
  return { row, verdict: decide(evidence, undefined, now()).verdict, ms: Date.now() - started };
}

const corpus = JSON.parse(readFileSync(new URL('corpus.json', HERE), 'utf8')) as CorpusRow[];
// Hosts run in parallel; the fetcher spaces requests within a host.
const byHost = new Map<string, CorpusRow[]>();
for (const row of corpus) {
  const host = new URL(row.url).hostname;
  byHost.set(host, [...(byHost.get(host) ?? []), row]);
}
const results = (
  await Promise.all(
    [...byHost.values()].map(async (rows) => {
      const done: HarnessResult[] = [];
      for (const row of rows) done.push(await check(row));
      return done;
    }),
  )
).flat();

const summary = summarize(results);
const date = new Date().toISOString().slice(0, 10);
const reports = new URL('reports/', HERE);
mkdirSync(reports, { recursive: true });
writeFileSync(new URL(`report-${date}.json`, reports), `${JSON.stringify({ date, summary, results }, null, 2)}\n`);

const pct = (v: number | null) => (v === null ? 'n/a' : `${(v * 100).toFixed(1)}%`);
const blocked = Object.entries(summary.cantCheckShareByHost)
  .filter(([, share]) => share > 0)
  .map(([host, share]) => `| ${host} | ${pct(share)} |`);
const markdown = [
  `# Accuracy harness, ${date}`,
  '',
  `${summary.n} URLs. Stale precision **${pct(summary.stalePrecision)}** (gate: 100%), Stale recall ${pct(summary.staleRecall)}.`,
  `Latency p50 ${summary.p50Ms} ms, p95 ${summary.p95Ms} ms.`,
  '',
  summary.falseStale.length === 0 ? 'No false Stale.' : `False Stale:\n${summary.falseStale.map((u) => `- ${u}`).join('\n')}`,
  '',
  "## Can't check share by host",
  '',
  '| Host | Share |',
  '|---|---|',
  ...blocked,
  '',
].join('\n');
writeFileSync(new URL(`report-${date}.md`, reports), markdown);
console.log(markdown);
process.exitCode = summary.stalePrecision !== null && summary.stalePrecision < 1 ? 1 : 0;
