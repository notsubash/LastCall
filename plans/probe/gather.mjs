// Gather real product/job URLs from public JSON endpoints, then probe each page.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const H = { 'user-agent': UA, 'accept': 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8', 'accept-language': 'en-US,en;q=0.9' };

async function get(url, ms = 15000) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(url, { headers: H, redirect: 'follow', signal: ac.signal });
    const body = await r.text();
    return { status: r.status, url: r.url, body, ct: r.headers.get('content-type') || '' };
  } catch (e) { return { status: 0, url, body: '', err: String(e.name || e) }; }
  finally { clearTimeout(t); }
}

const shopify = ['allbirds.com','gymshark.com','colourpop.com','deathwishcoffee.com','bombas.com','ruggable.com','brooklinen.com','tentree.com','kyliecosmetics.com','fashionnova.com','skims.com','manitobah.ca'];
const greenhouse = ['airbnb','discord','figma','gitlab','duolingo'];
const lever = ['spotify','palantir','plaid','lever'];
const ashby = ['notion','ramp','linear'];
const out = [];

for (const d of shopify) {
  const r = await get(`https://${d}/products.json?limit=30`);
  let ps = []; try { ps = JSON.parse(r.body).products || []; } catch {}
  const inStock = ps.find(p => p.variants.some(v => v.available));
  const soldOut = ps.find(p => p.variants.every(v => !v.available));
  out.push({ kind: 'shopify', src: d, productsJson: r.status, n: ps.length,
    urls: [inStock && `https://${d}/products/${inStock.handle}`, soldOut && `https://${d}/products/${soldOut.handle}`].filter(Boolean),
    expect: [inStock && 'in', soldOut && 'out'].filter(Boolean) });
}
for (const c of greenhouse) {
  const r = await get(`https://boards-api.greenhouse.io/v1/boards/${c}/jobs`);
  let j = []; try { j = JSON.parse(r.body).jobs || []; } catch {}
  out.push({ kind: 'greenhouse', src: c, api: r.status, urls: j.slice(0, 1).map(x => x.absolute_url) });
}
for (const c of lever) {
  const r = await get(`https://api.lever.co/v0/postings/${c}?mode=json&limit=1`);
  let j = []; try { j = JSON.parse(r.body); } catch {}
  out.push({ kind: 'lever', src: c, api: r.status, urls: Array.isArray(j) ? j.slice(0, 1).map(x => x.hostedUrl) : [] });
}
for (const c of ashby) {
  const r = await get(`https://api.ashbyhq.com/posting-api/job-board/${c}`);
  let j = []; try { j = JSON.parse(r.body).jobs || []; } catch {}
  out.push({ kind: 'ashby', src: c, api: r.status, urls: j.slice(0, 1).map(x => x.jobUrl) });
}
console.log(JSON.stringify(out, null, 1));
