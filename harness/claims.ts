// Platform claims audit: for every platform the home page and docs name, live URLs through the real fetcher, checkers
// and verdict engine, against the verdict each should get. Not part of the nightly corpus: fresh events and jobs drift
// into being over, and a drifted row there would read as a false Stale (decision log 4.24).
// A first-sighting Checking is decided again as a second sighting 11 minutes later, on the same evidence (rule 6).
// Run: npx tsx harness/claims.ts   (0 Buffer requests; about 40 polite fetches). Writes reports/claims-<date>.json.
// Add --report for a page to look at: each URL screenshotted in a real browser beside what Lastcall read
// (reports/claims-<date>.html).
import { writeFileSync } from 'node:fs';
import { gatherEvidence } from '../src/checkers/gather';
import { route } from '../src/core/url/links';
import { decide } from '../src/core/verdict/decide';
import { checkerUserAgent, createFetcher } from '../src/fetcher/fetcher';
import { writeClaimsReport, type Read } from './claimsReport';

const now = () => new Date();
const fetchPage = createFetcher({ fetch, now, sleep: (ms) => new Promise((r) => setTimeout(r, ms)), userAgent: checkerUserAgent('https://lastcall.subash-pandey.com') });

type Row = { platform: string; url: string; expect: 'fresh' | 'stale' | 'cant_check'; why: string };
const rows: Row[] = [
  { platform: 'YouTube', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', expect: 'fresh', why: 'public video' },
  { platform: 'YouTube', url: 'https://www.youtube.com/watch?v=zzzzzzzzzz0', expect: 'stale', why: 'no such video' },
  { platform: 'Eventbrite', url: 'https://www.eventbrite.com/e/lastcall-test-tickets-1000000000001', expect: 'stale', why: 'bogus id (404)' },
  { platform: 'Meetup', url: 'https://www.meetup.com/atlanta-startup-drinks/events/312317022/', expect: 'fresh', why: 'upcoming event' },
  { platform: 'Meetup', url: 'https://www.meetup.com/nepalcloudpro/events/999999999/', expect: 'stale', why: 'bogus id (404)' },
  { platform: 'Luma', url: 'https://luma.com/7w6gubxp', expect: 'fresh', why: 'research live event' },
  { platform: 'Luma', url: 'https://luma.com/zzlastcallzz', expect: 'stale', why: 'bogus slug (404)' },
  { platform: 'Dice', url: 'https://dice.fm/event/8ekrk5-again-new-years-eve-special-playing-fred-again-disclosure-more-31st-dec-dream-bags-jaguar-shoes-london-tickets', expect: 'fresh', why: 'listed event' },
  { platform: 'Dice', url: 'https://dice.fm/event/000000000000000000000000', expect: 'stale', why: 'bogus id (404)' },
  { platform: 'Tito', url: 'https://ti.to/eeca/eeconf-2026', expect: 'fresh', why: 'research live event' },
  { platform: 'Tito', url: 'https://ti.to/zzlastcallzz/zz-2026', expect: 'stale', why: 'bogus (404)' },
  { platform: 'Zoom', url: 'https://us02web.zoom.us/webinar/register/WN_zzzzzzzzzzzzzzzzzzzzzz', expect: 'stale', why: 'bogus webinar (404)' },
  { platform: 'Squarespace', url: 'https://savvy-studio.net/shop/p/stationery-set', expect: 'fresh', why: 'research InStock' },
  { platform: 'Squarespace', url: 'https://savvy-studio.net/shop/p/stationery-cards', expect: 'stale', why: 'research OutOfStock' },
  { platform: 'Squarespace', url: 'https://savvy-studio.net/shop/p/this-product-does-not-exist-xyz', expect: 'stale', why: 'bogus (404)' },
  { platform: 'Wix', url: 'https://www.vivietmargot.com/product-page/le-sac-de-jeanne', expect: 'fresh', why: 'research InStock' },
  { platform: 'Wix', url: 'https://www.vivietmargot.com/product-page/this-product-does-not-exist-xyz', expect: 'stale', why: 'bogus (404)' },
  { platform: 'Big Cartel', url: 'https://claycanoe.bigcartel.com/product/tiki', expect: 'stale', why: 'research sold-out' },
  { platform: 'Big Cartel', url: 'https://claycanoe.bigcartel.com/product/this-product-does-not-exist-xyz', expect: 'stale', why: 'bogus (redirect to home)' },
  { platform: 'Gumroad', url: 'https://nikoletadesign.gumroad.com/l/jade-biju-jewelry', expect: 'fresh', why: 'research LimitedAvailability' },
  { platform: 'Gumroad', url: 'https://nikoletadesign.gumroad.com/l/zzzz-does-not-exist-xyz', expect: 'stale', why: 'bogus (404)' },
  { platform: 'Lemon Squeezy', url: 'https://harlantest.lemonsqueezy.com/checkout/buy/00000000-0000-0000-0000-000000000000', expect: 'stale', why: 'bogus variant (404)' },
  { platform: 'Wellfound', url: 'https://wellfound.com/jobs/1-zz-lastcall-test', expect: 'stale', why: 'bogus (404)' },
  { platform: 'Patreon', url: 'https://www.patreon.com/ReShadeGOD', expect: 'fresh', why: 'research live creator' },
  { platform: 'Patreon', url: 'https://www.patreon.com/zzlastcallzz123', expect: 'stale', why: 'bogus (404)' },
  { platform: 'GoFundMe', url: 'https://www.gofundme.com/f/wildfire-relief-fund-2026', expect: 'fresh', why: 'research live fundraiser' },
  { platform: 'GoFundMe', url: 'https://www.gofundme.com/f/zz-lastcall-does-not-exist-xyz', expect: 'stale', why: 'bogus (404)' },
  { platform: 'Recruitee', url: 'https://vandebron.recruitee.com/o/marketing-project-manager', expect: 'fresh', why: 'listed by /api/offers today' },
  { platform: 'Recruitee', url: 'https://vandebron.recruitee.com/o/zz-lastcall-does-not-exist', expect: 'stale', why: 'bogus (404)' },
  { platform: 'SmartRecruiters', url: 'https://jobs.smartrecruiters.com/smartrecruiters/744000158320111', expect: 'fresh', why: 'listed by postings API today' },
  { platform: 'SmartRecruiters', url: 'https://jobs.smartrecruiters.com/smartrecruiters/744000000000001', expect: 'cant_check', why: 'bogus id: the posting API answers 400, unreadable, so never Stale' },
];

// A few live links scraped from the platforms' own listing pages.
async function discover(platform: string, listing: string, pattern: RegExp, n = 2) {
  const page = await fetchPage(listing);
  const found = [...new Set([...(page.ok ? page.body : "").matchAll(pattern)].map((m) => m[0]))].slice(0, n);
  console.error(`${platform}: ${listing} → ${page.ok ? page.status : page.error}, ${found.length} links`);
  for (const url of found) rows.push({ platform, url: url.startsWith('http') ? url : `https://wellfound.com${url}`, expect: 'fresh', why: 'linked from the platform’s listing today' });
}
await discover('Eventbrite', 'https://www.eventbrite.com/d/online/all-events/', /https:\/\/www\.eventbrite\.com\/e\/[a-z0-9-]+-tickets-\d+/g);
await discover('Wellfound', 'https://wellfound.com/role/ai-engineer', /\/jobs\/\d+-[a-z0-9-]+/g);

// The five platforms with their own feeds: today's right answers from each platform's own public listing.
async function fromListing(platform: string, listing: string, pick: (json: unknown) => Row[]) {
  const page = await fetchPage(listing);
  let picked: Row[] = [];
  try {
    picked = page.ok ? pick(JSON.parse(page.body)) : [];
  } catch {
    picked = [];
  }
  console.error(`${platform}: ${listing} → ${page.ok ? page.status : page.error}, ${picked.length} rows`);
  rows.push(...picked);
}
const UUID_GONE = '00000000-0000-4000-8000-000000000000';
type Json = Record<string, unknown>;
await fromListing('Greenhouse', 'https://boards-api.greenhouse.io/v1/boards/discord/jobs', (j) => {
  const open = ((j as Json).jobs as { absolute_url: string }[])[0]!;
  return [
    { platform: 'Greenhouse', url: open.absolute_url, expect: 'fresh', why: 'on the board’s open jobs list today' },
    { platform: 'Greenhouse', url: 'https://job-boards.greenhouse.io/discord/jobs/1000000001', expect: 'stale', why: 'not on the list, page gone' },
  ];
});
await fromListing('Lever', 'https://api.lever.co/v0/postings/spotify?mode=json', (j) => [
  { platform: 'Lever', url: (j as { hostedUrl: string }[])[0]!.hostedUrl, expect: 'fresh', why: 'on the board’s open jobs list today' },
  { platform: 'Lever', url: `https://jobs.lever.co/spotify/${UUID_GONE}`, expect: 'stale', why: 'not on the list, page gone' },
]);
await fromListing('Ashby', 'https://api.ashbyhq.com/posting-api/job-board/linear', (j) => [
  { platform: 'Ashby', url: ((j as Json).jobs as { jobUrl: string }[])[0]!.jobUrl, expect: 'fresh', why: 'on the board’s open jobs list today' },
  { platform: 'Ashby', url: `https://jobs.ashbyhq.com/linear/${UUID_GONE}`, expect: 'stale', why: 'not on the list, page gone' },
]);
await fromListing('Shopify', 'https://www.tentree.com/products.json?limit=250', (j) => {
  const products = (j as Json).products as { handle: string; variants: { available: boolean }[] }[];
  const inStock = products.find((p) => p.variants.every((v) => v.available));
  const soldOut = products.find((p) => p.variants.every((v) => !v.available));
  return [
    ...(inStock ? [{ platform: 'Shopify', url: `https://www.tentree.com/products/${inStock.handle}`, expect: 'fresh' as const, why: 'every variant available in the store’s products.json today' }] : []),
    ...(soldOut ? [{ platform: 'Shopify', url: `https://www.tentree.com/products/${soldOut.handle}`, expect: 'stale' as const, why: 'every variant unavailable in the store’s products.json today' }] : []),
  ];
});
for (const [stock, expect] of [['instock', 'fresh'], ['outofstock', 'stale']] as const) {
  await fromListing('WooCommerce', `https://burrowpress.com/wp-json/wc/store/v1/products?stock_status=${stock}&per_page=1`, (j) => [
    { platform: 'WooCommerce', url: new URL((j as { permalink: string }[])[0]!.permalink, 'https://burrowpress.com').href, expect, why: `listed as ${stock === 'instock' ? 'in stock' : 'out of stock'} by the store’s own API today` },
  ]);
}

const out: (Row & { route: string; got: string; reason: string; tier: number | null; twice: boolean; evidence: string; read: Read[] })[] = [];
const byHost = new Map<string, Row[]>();
for (const r of rows) byHost.set(new URL(r.url).hostname, [...(byHost.get(new URL(r.url).hostname) ?? []), r]);
await Promise.all(
  [...byHost.values()].map(async (list) => {
    for (const r of list) {
      const evidence = await gatherEvidence({ fetchPage, now }, r.url);
      const first = decide(evidence, undefined, now());
      const second = first.verdict === 'checking' ? decide(evidence, { ...first, needsConfirmation: new Date(Date.now() - 11 * 60_000), decidedAt: new Date(Date.now() - 11 * 60_000) }, now()) : undefined;
      const got = (second ?? first).verdict;
      out.push({ ...r, route: route(r.url), got, reason: (second ?? first).reason, tier: (second ?? first).tierUsed, twice: !!second, evidence: evidence.map((e) => `t${e.tier} ${e.source}: ${e.says}`).join('; '), read: evidence.map((e) => ({ tier: e.tier, source: e.source, says: e.says, detail: e.detail, excerpt: e.rawExcerpt.slice(0, 400) })) });
    }
  }),
);
out.sort((a, b) => a.platform.localeCompare(b.platform));
const date = new Date().toISOString().slice(0, 10);
writeFileSync(new URL(`reports/claims-${date}.json`, import.meta.url), `${JSON.stringify({ date, results: out }, null, 2)}
`);
const missed = out.filter((o) => o.got !== o.expect);
console.log(`${out.length - missed.length} of ${out.length} as expected`);
for (const o of out) console.log([o.got === o.expect ? 'OK  ' : 'MISS', o.platform.padEnd(15), `${o.expect}→${o.got}`.padEnd(22), `t${o.tier ?? '-'}`, o.twice ? '2x' : '  ', o.reason.slice(0, 40).padEnd(40), o.url.slice(0, 80)].join(' '));
if (process.argv.includes('--report')) console.log(`
Report: ${await writeClaimsReport(out, new URL('reports/', import.meta.url), date)}`);
