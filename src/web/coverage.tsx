import { FEED_CHECKERS, route } from '../core/url/links';
import type { LinkEvidence } from '../db/checks';
import type { TimelineRow } from '../db/queue';
import { Layout } from './pages';

// The coverage report (FR-H4, W5.6): per host, what Lastcall can read, and why it can't read the rest.

type HostCoverage = { host: string; links: number; reads: string; cantCheckShare: number; explanation: string };
export type Coverage = { total: number; readable: number; hosts: HostCoverage[] };

/** How one link is read: a tier that decided, or why none did. */
type Read = 1 | 2 | 3 | 'walled' | 'cant_check' | 'pending';

const READS_LABEL: Record<Read, string> = {
  1: 'Platform feed',
  2: 'Structured data',
  3: 'Page status only',
  walled: "Can't check",
  cant_check: "Can't check",
  pending: 'Not checked yet',
};
const STRONGEST_FIRST: Read[] = [1, 2, 3, 'pending', 'cant_check', 'walled'];

function readOf(link: LinkEvidence): Read {
  const checker = route(link.resolvedUrl ?? link.displayUrl);
  if (checker === 'walled') return 'walled';
  if (link.verdict) return link.verdict.tierUsed ?? 'cant_check';
  if (FEED_CHECKERS.includes(checker)) return 1;
  return checker === 'unrouted' ? 'cant_check' : 'pending';
}

const these = (n: number) => (n === 1 ? 'this link' : `these ${n} links`);

function explain(host: string, links: LinkEvidence[], reads: Read[]): string {
  const blocked = reads.filter((r) => r === 'walled' || r === 'cant_check').length;
  if (reads.every((r) => r === 'walled')) return `${host.replace(/^www\./, '')} blocks automated checks, so we can't read ${these(links.length)}.`;
  if (blocked === links.length) return `Lastcall couldn't read ${these(links.length)}: ${links[0]?.verdict?.reason ?? 'no readable data'}.`;
  if (blocked > 0) return `Lastcall can't read ${blocked} of ${these(links.length)} right now.`;
  const strongest = STRONGEST_FIRST.find((r) => reads.includes(r));
  if (strongest === 1) return "Lastcall reads stock or status from the platform's own feed.";
  if (strongest === 2) return 'Lastcall reads stock or status from structured data on the page.';
  if (strongest === 3) return 'Lastcall can tell whether the page loads, but not its stock or status.';
  return `Lastcall is still checking ${these(links.length)}.`;
}

/** Counts each link once, however many posts carry it. Hosts with the most Can't check come first. */
export function coverageReport(rows: TimelineRow[]): Coverage {
  const links = new Map<string, LinkEvidence>();
  for (const row of rows) {
    for (const link of row.links ?? []) if (!link.ignored) links.set(link.displayUrl, link);
  }
  const byHost = new Map<string, LinkEvidence[]>();
  for (const link of links.values()) {
    const host = URL.parse(link.resolvedUrl ?? link.displayUrl)?.hostname ?? link.displayUrl;
    byHost.set(host, [...(byHost.get(host) ?? []), link]);
  }
  const hosts = [...byHost].map(([host, hostLinks]) => {
    const reads = hostLinks.map(readOf);
    const blocked = reads.filter((r) => r === 'walled' || r === 'cant_check').length;
    return {
      host,
      links: hostLinks.length,
      reads: READS_LABEL[STRONGEST_FIRST.find((r) => reads.includes(r))!],
      cantCheckShare: blocked / hostLinks.length,
      explanation: explain(host, hostLinks, reads),
    };
  });
  hosts.sort((a, b) => b.cantCheckShare - a.cantCheckShare || b.links - a.links || a.host.localeCompare(b.host));
  const readable = [...links.values()].filter((link) => [1, 2].includes(readOf(link) as number)).length;
  return { total: links.size, readable, hosts };
}

const COLUMNS = ['Host', 'Links', 'Read by', "Can't check", 'Why'];

export function CoveragePage({ report }: { report: Coverage }) {
  return (
    <Layout title="Coverage · Lastcall" nav="coverage">
      <h2>What Lastcall can read</h2>
      {report.total === 0 ? (
        <p class="panel">No links in your queue yet. Coverage shows here once your scheduled posts carry links.</p>
      ) : (
        <>
          <p class="lead">
            We can read {report.readable} of {report.total} {report.total === 1 ? 'link' : 'links'}.
          </p>
          <ol class="queue-map" aria-hidden="true">
            {Array.from({ length: report.total }, (_, i) => (
              <li class={`sq ${i < report.readable ? 'sq-fresh' : 'sq-hollow'}`} />
            ))}
          </ol>
          {/* The roles keep this a table for screen readers when the phone layout stacks its cells. */}
          <table class="stack" role="table">
            <thead role="rowgroup">
              <tr role="row">
                {COLUMNS.map((column) => (
                  <th scope="col" role="columnheader">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody role="rowgroup">
              {report.hosts.map((h) => (
                <tr role="row">
                  <td role="cell">
                    <strong>{h.host}</strong>
                  </td>
                  <td role="cell" data-label="Links">
                    {h.links}
                  </td>
                  <td role="cell" data-label="Read by">
                    {h.reads}
                  </td>
                  <td role="cell" data-label="Can't check">
                    {Math.round(h.cantCheckShare * 100)}%
                  </td>
                  <td role="cell">{h.explanation}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </Layout>
  );
}
