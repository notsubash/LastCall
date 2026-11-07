import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkerUserAgent, createFetcher, type FetchResult } from '../src/fetcher/fetcher';

// Accuracy-harness corpus builder (spec §13.4): real URLs with known truth, fetched politely with the Lastcall UA.
// Run: npx tsx harness/corpus.ts   (0 Buffer requests; it says how many URLs it fetched)

export type CorpusRow = { url: string; truth: 'stale' | 'fresh' | 'cant_check'; source: string; note?: string };

const HERE = new URL('./', import.meta.url);
const PER_STATE = 4;
const JOBS_PER_BOARD = 3;
/** Public Shopify stores: the probe's (plans/probe/gathered.json) plus a few more; failures are skipped. */
const STORES = [
  'allbirds.com',
  'gymshark.com',
  'colourpop.com',
  'deathwishcoffee.com',
  'brooklinen.com',
  'tentree.com',
  'kyliecosmetics.com',
  'fashionnova.com',
  'manitobah.ca',
  'bombas.com',
  'kith.com',
  'ugmonk.com',
  'taylorstitch.com',
  'beardbrand.com',
];
/** Public WooCommerce stores whose Store API answers an honest UA (docs/research/link-coverage/commerce.md). */
const WOO_STORES = ['jococups.com', 'porterandyork.com', 'burrowpress.com', 'www.mandarinstone.com'];
const GREENHOUSE = ['airbnb', 'discord', 'figma', 'gitlab', 'duolingo'];
const LEVER = ['spotify', 'palantir'];
const ASHBY = ['notion', 'ramp', 'linear'];
/** Job URLs known not to exist any more (closed or never real): their truth is Stale. */
const CLOSED_JOBS = [
  'https://job-boards.greenhouse.io/discord/jobs/1234567890',
  'https://jobs.lever.co/spotify/00000000-0000-0000-0000-000000000000',
  'https://jobs.ashbyhq.com/notion/00000000-0000-0000-0000-000000000000',
];
/** No legitimate signal (walled) or a bot wall: the right answer is Can't check. */
const CANT_CHECK = [
  'https://www.etsy.com/listing/1234567890/test',
  'https://www.amazon.com/dp/B0BSHF7WHW',
  'https://www.kickstarter.com/projects/elanlee/exploding-kittens',
];

/** A product with any available variant is fresh, one with none is stale; unreadable products are skipped. */
export function truthFromProductsJson(storeOrigin: string, json: unknown, perState: number): CorpusRow[] {
  const products = (json as { products?: unknown } | null | undefined)?.products;
  if (!Array.isArray(products)) return [];
  const rows: CorpusRow[] = [];
  const taken = { fresh: 0, stale: 0 };
  for (const product of products as { handle?: unknown; variants?: unknown }[]) {
    const variants = product.variants;
    if (typeof product.handle !== 'string' || !Array.isArray(variants) || variants.length === 0) continue;
    const stock = variants.map((v: { available?: unknown }) => v.available);
    if (!stock.every((a) => typeof a === 'boolean')) continue;
    const truth = stock.includes(true) ? 'fresh' : 'stale';
    if (taken[truth] >= perState) continue;
    taken[truth] += 1;
    rows.push({ url: `${storeOrigin}/products/${product.handle}`, truth, source: 'shopify products.json' });
  }
  return rows;
}

async function json(fetchPage: (url: string) => Promise<FetchResult>, url: string): Promise<unknown> {
  const res = await fetchPage(url);
  if (!res.ok || res.status !== 200) return undefined;
  try {
    return JSON.parse(res.body);
  } catch {
    return undefined;
  }
}

async function build(): Promise<void> {
  let requests = 0;
  const politeFetch = createFetcher({
    fetch,
    now: () => new Date(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    userAgent: checkerUserAgent(process.env.APP_BASE_URL ?? 'https://lastcall.subash-pandey.com'),
  });
  const fetchPage = (url: string) => {
    requests++;
    return politeFetch(url);
  };

  const groups = await Promise.all([
    ...STORES.map(async (store) => truthFromProductsJson(`https://${store}`, await json(fetchPage, `https://${store}/products.json?limit=250`), PER_STATE)),
    ...WOO_STORES.map(async (host) => truthFromWooProducts(await json(fetchPage, `https://${host}/wp-json/wc/store/v1/products?per_page=50`), PER_STATE)),
    ...GREENHOUSE.map(async (board) => {
      const data = (await json(fetchPage, `https://boards-api.greenhouse.io/v1/boards/${board}/jobs`)) as { jobs?: { absolute_url?: string }[] } | undefined;
      return open(data?.jobs?.map((j) => j.absolute_url), 'greenhouse open jobs');
    }),
    ...LEVER.map(async (company) => {
      const data = (await json(fetchPage, `https://api.lever.co/v0/postings/${company}?mode=json`)) as { hostedUrl?: string }[] | undefined;
      return open(Array.isArray(data) ? data.map((j) => j.hostedUrl) : [], 'lever open jobs');
    }),
    ...ASHBY.map(async (org) => {
      const data = (await json(fetchPage, `https://api.ashbyhq.com/posting-api/job-board/${org}`)) as { jobs?: { jobUrl?: string }[] } | undefined;
      return open(data?.jobs?.map((j) => j.jobUrl), 'ashby open jobs');
    }),
  ]);
  const own = JSON.parse(readFileSync(new URL('own-items.json', HERE), 'utf8')) as CorpusRow[];
  const corpus: CorpusRow[] = [
    ...groups.flat(),
    ...CLOSED_JOBS.map((url) => ({ url, truth: 'stale' as const, source: 'known closed job' })),
    ...CANT_CHECK.map((url) => ({ url, truth: 'cant_check' as const, source: 'walled or blocked' })),
    ...own,
  ];
  writeFileSync(new URL('corpus.json', HERE), `${JSON.stringify(corpus, null, 2)}\n`);
  const count = (truth: CorpusRow['truth']) => corpus.filter((r) => r.truth === truth).length;
  console.log(`corpus.json: ${corpus.length} rows (stale ${count('stale')}, fresh ${count('fresh')}, cant_check ${count('cant_check')}); ${requests} fetches, 0 Buffer requests`);
}

/** In stock is fresh, out of stock stale. A custom permalink or a catalogue-only item is skipped: its truth isn't plain. */
export function truthFromWooProducts(json: unknown, perState: number): CorpusRow[] {
  if (!Array.isArray(json)) return [];
  const rows: CorpusRow[] = [];
  const taken = { fresh: 0, stale: 0 };
  for (const product of json as { permalink?: unknown; type?: unknown; is_in_stock?: unknown; is_purchasable?: unknown }[]) {
    if (typeof product.permalink !== 'string' || !product.permalink.includes('/product/') || product.type === 'variation') continue;
    if (typeof product.is_in_stock !== 'boolean' || product.is_purchasable !== true) continue;
    const truth = product.is_in_stock ? 'fresh' : 'stale';
    if (taken[truth] >= perState) continue;
    taken[truth] += 1;
    rows.push({ url: product.permalink, truth, source: 'woo store api' });
  }
  return rows;
}

function open(urls: (string | undefined)[] | undefined, source: string): CorpusRow[] {
  return (urls ?? [])
    .filter((url): url is string => typeof url === 'string')
    .slice(0, JOBS_PER_BOARD)
    .map((url) => ({ url, truth: 'fresh', source }));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await build();
