// Probe pages for machine-readable freshness signals.
import fs from 'node:fs';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const H = { 'user-agent': UA, 'accept': 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8', 'accept-language': 'en-US,en;q=0.9' };

async function get(url, ms = 15000) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(url, { headers: H, redirect: 'follow', signal: ac.signal });
    return { status: r.status, final: r.url, redirected: r.redirected, body: await r.text() };
  } catch (e) { return { status: 0, final: url, body: '', err: String(e.name || e) }; }
  finally { clearTimeout(t); }
}

function walk(node, acc) {
  if (Array.isArray(node)) { node.forEach(n => walk(n, acc)); return; }
  if (!node || typeof node !== 'object') return;
  const t = node['@type'];
  if (t) acc.types.add([].concat(t).join('|'));
  if (node.availability) acc.avail.add(String(node.availability).replace(/^https?:\/\/schema\.org\//, ''));
  if (node.eventStatus) acc.eventStatus.add(String(node.eventStatus).replace(/^https?:\/\/schema\.org\//, ''));
  if (node.validThrough) acc.validThrough.add(String(node.validThrough));
  if (node.price !== undefined) acc.price.add(String(node.price));
  for (const k of Object.keys(node)) if (typeof node[k] === 'object') walk(node[k], acc);
}

function analyse(body) {
  const acc = { types: new Set(), avail: new Set(), eventStatus: new Set(), validThrough: new Set(), price: new Set(), ldBlocks: 0, ldErrors: 0 };
  for (const m of body.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    acc.ldBlocks++;
    try { walk(JSON.parse(m[1].trim()), acc); } catch { acc.ldErrors++; }
  }
  const og = [...body.matchAll(/<meta[^>]+property=["'](product:availability|og:availability|product:price:amount)["'][^>]+content=["']([^"']+)/gi)].map(m => `${m[1]}=${m[2]}`);
  const micro = [...body.matchAll(/itemprop=["']availability["'][^>]*(?:href|content)=["']([^"']+)/gi)].map(m => m[1].replace(/^https?:\/\/schema\.org\//, ''));
  const challenge = /cf-chl|challenge-platform|Just a moment\.\.\.|captcha|px-captcha|Access Denied/i.test(body);
  const soldText = /sold out|out of stock/i.test(body);
  return { types: [...acc.types].slice(0, 8), avail: [...acc.avail], eventStatus: [...acc.eventStatus], validThrough: [...acc.validThrough].slice(0, 2), ldBlocks: acc.ldBlocks, ldErrors: acc.ldErrors, og, micro: [...new Set(micro)], challenge, soldText };
}

const gathered = JSON.parse(fs.readFileSync('gathered.json', 'utf8'));
const targets = [];
for (const g of gathered) (g.urls || []).forEach((u, i) => targets.push({ kind: g.kind, url: u, expect: g.expect?.[i] }));

// Event discovery: pull a few real event URLs from listing pages.
for (const [kind, list, re] of [
  ['eventbrite', 'https://www.eventbrite.com/d/online/all-events/', /https:\/\/www\.eventbrite\.com\/e\/[a-z0-9-]+-\d+/g],
  ['luma', 'https://lu.ma/discover', /"url":"([a-z0-9-]{5,})"/g],
]) {
  const r = await get(list);
  const found = [...new Set([...r.body.matchAll(re)].map(m => kind === 'luma' ? `https://lu.ma/${m[1]}` : m[0]))].slice(0, 3);
  console.error(kind, 'listing', r.status, found.length);
  found.forEach(u => targets.push({ kind, url: u }));
}

// Known-shape extras: dead links and other platforms.
targets.push(
  { kind: 'shopify-404', url: 'https://allbirds.com/products/this-product-does-not-exist-xyz' },
  { kind: 'greenhouse-closed', url: 'https://job-boards.greenhouse.io/discord/jobs/1234567890' },
  { kind: 'lever-closed', url: 'https://jobs.lever.co/spotify/00000000-0000-0000-0000-000000000000' },
  { kind: 'amazon', url: 'https://www.amazon.com/dp/B0BSHF7WHW' },
  { kind: 'etsy', url: 'https://www.etsy.com/listing/1234567890/test' },
  { kind: 'gumroad', url: 'https://gumroad.com/l/test' },
  { kind: 'kickstarter', url: 'https://www.kickstarter.com/projects/elanlee/exploding-kittens' },
);

const rows = [];
for (const t of targets) {
  const r = await get(t.url);
  const a = analyse(r.body);
  let shopifyJs = null;
  if (t.kind.startsWith('shopify')) {
    const j = await get(t.url.split('?')[0] + '.js');
    try { const p = JSON.parse(j.body); shopifyJs = { status: j.status, available: p.available, variants: p.variants?.length }; } catch { shopifyJs = { status: j.status }; }
  }
  rows.push({ ...t, status: r.status, err: r.err, redirected: r.redirected, final: r.final !== t.url ? r.final : undefined, ...a, shopifyJs });
}

// YouTube oEmbed: a public video and a non-existent id.
for (const [label, id] of [['yt-public', 'dQw4w9WgXcQ'], ['yt-missing', 'aaaaaaaaaaa'], ['yt-missing2', 'zz00zz00zz0']]) {
  const r = await get(`https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=${id}`);
  rows.push({ kind: label, url: id, status: r.status, body: r.body.slice(0, 60) });
}
fs.writeFileSync('results.json', JSON.stringify(rows, null, 1));
for (const r of rows) console.log([r.kind, r.expect || '', r.status, r.redirected ? 'R' : '', (r.types || []).join(','), 'avail=' + (r.avail || []).join('/'), 'ev=' + (r.eventStatus || []).join('/'), 'vt=' + (r.validThrough || []).join('/'), 'og=' + (r.og || []).join('/'), 'micro=' + (r.micro || []).join('/'), r.challenge ? 'CHALLENGE' : '', r.shopifyJs ? 'js=' + JSON.stringify(r.shopifyJs) : '', r.final || '', r.body || ''].join(' | '));
