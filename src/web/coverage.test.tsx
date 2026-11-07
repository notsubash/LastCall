import { describe, expect, it } from 'vitest';
import type { LinkEvidence } from '../db/checks';
import type { TimelineRow } from '../db/queue';
import { CoveragePage, coverageReport } from './coverage';

const AT = new Date('2026-11-05T12:00:00Z');
const verdict = (value: 'fresh' | 'stale' | 'cant_check' | 'checking', tierUsed: 1 | 2 | 3 | null, reason = 'in stock') => ({ verdict: value, reason, tierUsed, conflicts: [], decidedAt: AT });
const link = (displayUrl: string, over: Partial<LinkEvidence> = {}): LinkEvidence => ({ displayUrl, evidence: [], ignored: false, ...over });
const row = (...links: LinkEvidence[]) => ({ postId: 'p', links }) as unknown as TimelineRow;

describe('the coverage strip', () => {
  it('draws a filled square per readable link and a hollow one for the rest', async () => {
    const html = String(await (<CoveragePage report={{ total: 3, readable: 2, hosts: [] }} />).toString());

    const strip = html.slice(html.indexOf('class="queue-map"'), html.indexOf('</ol>'));
    expect(strip.match(/class="sq [^"]*"/g)).toEqual(['class="sq sq-fresh"', 'class="sq sq-fresh"', 'class="sq sq-hollow"']);
  });
});

describe('coverageReport (FR-H4)', () => {
  it('lists every host once, with its links, what reads them and the Can\'t check share', () => {
    const report = coverageReport([
      row(link('https://shop.test/products/a', { verdict: verdict('fresh', 1) }), link('https://shop.test/products/b', { verdict: verdict('stale', 1, 'sold out') })),
      row(link('https://www.etsy.com/listing/1', { verdict: verdict('cant_check', null) })),
      row(link('https://blog.test/event', { verdict: verdict('fresh', 2) })),
      row(link('https://plain.test/about', { verdict: verdict('fresh', 3, 'page loads') })),
    ]);

    expect(report.total).toBe(5);
    expect(report.readable).toBe(3);
    expect(report.hosts).toEqual([
      { host: 'www.etsy.com', links: 1, reads: "Can't check", cantCheckShare: 1, explanation: "etsy.com blocks automated checks, so we can't read this link." },
      { host: 'shop.test', links: 2, reads: 'Platform feed', cantCheckShare: 0, explanation: "Lastcall reads stock or status from the platform's own feed." },
      { host: 'blog.test', links: 1, reads: 'Structured data', cantCheckShare: 0, explanation: 'Lastcall reads stock or status from structured data on the page.' },
      { host: 'plain.test', links: 1, reads: 'Page status only', cantCheckShare: 0, explanation: 'Lastcall can tell whether the page loads, but not its stock or status.' },
    ]);
  });

  it('counts a link on two posts once', () => {
    const shared = link('https://shop.test/products/a', { verdict: verdict('fresh', 1) });
    expect(coverageReport([row(shared), row(shared)]).total).toBe(1);
  });

  it('leaves out ignored links', () => {
    expect(coverageReport([row(link('https://shop.test/products/a', { ignored: true }))]).hosts).toEqual([]);
  });

  it('reports a walled host before its first check, in the plural', () => {
    const [host] = coverageReport([row(link('https://www.etsy.com/listing/1'), link('https://www.etsy.com/listing/2'), link('https://www.etsy.com/listing/3'))]).hosts;
    expect(host).toMatchObject({ reads: "Can't check", cantCheckShare: 1, explanation: "etsy.com blocks automated checks, so we can't read these 3 links." });
  });

  it('names the reason when a site that is not walled can\'t be read', () => {
    const [host] = coverageReport([row(link('https://shy.test/x', { verdict: verdict('cant_check', null, 'blocked') }))]).hosts;
    expect(host).toMatchObject({ reads: "Can't check", cantCheckShare: 1, explanation: "Lastcall couldn't read this link: blocked." });
  });

  it('shows a partial share on a host with both kinds of link', () => {
    const [host] = coverageReport([row(link('https://mix.test/a', { verdict: verdict('cant_check', null, 'timeout') }), link('https://mix.test/b', { verdict: verdict('fresh', 2) }))]).hosts;
    expect(host).toMatchObject({ reads: 'Structured data', cantCheckShare: 0.5, explanation: "Lastcall can't read 1 of these 2 links right now." });
  });

  it('a page link with no check yet is pending, and a feed link already counts as a feed', () => {
    const report = coverageReport([row(link('https://blog.test/event')), row(link('https://shop.test/products/a'))]);
    expect(report.hosts.find((h) => h.host === 'blog.test')).toMatchObject({ reads: 'Not checked yet', explanation: 'Lastcall is still checking this link.' });
    expect(report.hosts.find((h) => h.host === 'shop.test')).toMatchObject({ reads: 'Platform feed' });
  });

  it('uses where a short link resolved to', () => {
    const [host] = coverageReport([row(link('https://bit.ly/x', { resolvedUrl: 'https://shop.test/products/a', verdict: verdict('fresh', 1) }))]).hosts;
    expect(host!.host).toBe('shop.test');
  });
});

describe('CoveragePage', () => {
  it('states the headline, shows the share in text and uses a table with headers', () => {
    const html = String(<CoveragePage report={coverageReport([row(link('https://www.etsy.com/listing/1'), link('https://shop.test/products/a'))])} />);
    expect(html).toContain('We can read 1 of 2 links.');
    expect(html).toContain('<th scope="col" role="columnheader">Host</th>');
    expect(html).toContain('100%');
  });

  it('has an empty state', () => {
    expect(String(<CoveragePage report={coverageReport([])} />)).toContain('No links in your queue yet');
  });
});
