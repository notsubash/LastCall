// The claims audit as a page you can look at: each live URL as a person sees it (a screenshot taken in a real browser),
// beside exactly what Lastcall read from it and the verdict it reached. Written next to the JSON report.
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

export type Read = { tier: number; source: string; says: string; detail: string; excerpt: string };
export type ReportRow = { platform: string; url: string; expect: string; why: string; got: string; reason: string; tier: number | null; twice: boolean; read: Read[] };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const TIER = ['', 'The platform’s own feed', 'Structured data on the page', 'The page’s HTTP answer', 'Hints in the page text'];

/** Screenshots each URL in a real browser (one at a time, 20 s each at most). A page that won't load gets no picture. */
async function screenshots(rows: ReportRow[], dir: string): Promise<(string | null)[]> {
  mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch(process.env.CI ? {} : { channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  const shots: (string | null)[] = [];
  for (const [i, row] of rows.entries()) {
    const file = `${String(i + 1).padStart(2, '0')}.jpg`;
    try {
      await page.goto(row.url, { timeout: 20_000, waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `${dir}/${file}`, type: 'jpeg', quality: 60 });
      shots.push(file);
    } catch {
      shots.push(null);
    }
  }
  await browser.close();
  return shots;
}

export async function writeClaimsReport(rows: ReportRow[], reports: URL, date: string): Promise<string> {
  const folder = `claims-${date}`;
  const shots = await screenshots(rows, new URL(`${folder}/`, reports).pathname.replace(/^\/([A-Z]:)/, '$1'));
  const ok = rows.filter((r) => r.got === r.expect).length;
  const cards = rows
    .map((r, i) => {
      const pass = r.got === r.expect;
      const reads = r.read.length
        ? r.read
            .map(
              (e) => `<li class="t${e.tier}"><span class="tier">Tier ${e.tier}</span> <b>${esc(TIER[e.tier] ?? '')}</b> <code>${esc(e.source)}</code> said <b>${esc(e.says)}</b>${e.detail ? `: ${esc(e.detail)}` : ''}${
                e.excerpt ? `<pre>${esc(e.excerpt)}</pre>` : ''
              }</li>`,
            )
            .join('')
        : '<li>Nothing readable</li>';
      return `<article class="${pass ? 'pass' : 'miss'}">
  <header><h2>${esc(r.platform)}</h2><span class="badge">${pass ? 'As expected' : 'Missed'}</span></header>
  <a class="url" href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.url)}</a>
  <div class="cols">
    <figure>${shots[i] ? `<img src="${folder}/${shots[i]}" alt="The page as a browser shows it" loading="lazy">` : '<div class="noshot">The page wouldn’t load in a browser</div>'}<figcaption>What a person sees</figcaption></figure>
    <div class="read">
      <p class="verdict v-${esc(r.got)}">Lastcall: <b>${esc(r.got.replace('_', ' '))}</b>${r.reason ? ` · ${esc(r.reason)}` : ''}${r.tier ? ` · tier ${r.tier}` : ''}${r.twice ? ' · second sighting' : ''}</p>
      <p class="expect">Expected <b>${esc(r.expect.replace('_', ' '))}</b>: ${esc(r.why)}</p>
      <h3>What Lastcall read</h3>
      <ul>${reads}</ul>
    </div>
  </div>
</article>`;
    })
    .join('\n');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Platform claims, ${date}</title>
<style>
:root { --bg: #fafafa; --card: #fff; --fg: #0a0a0a; --fg2: #525252; --line: #e5e5e5; --ok: #15803d; --bad: #b4232c; --accent: #d6006b; }
@media (prefers-color-scheme: dark) { :root { --bg: #000; --card: #111; --fg: #fafafa; --fg2: #a3a3a3; --line: #262626; --ok: #3dd68c; --bad: #ff6b6b; --accent: #ff5fae; } }
* { box-sizing: border-box; } body { margin: 0; padding: 2rem 1rem 4rem; background: var(--bg); color: var(--fg); font: 15px/1.5 system-ui, sans-serif; }
main { max-width: 72rem; margin: 0 auto; } h1 { margin: 0; font-size: 2rem; letter-spacing: -0.02em; } .lede { color: var(--fg2); margin: 0.25rem 0 2rem; }
article { margin: 0 0 1.25rem; padding: 1.25rem; background: var(--card); border: 1px solid var(--line); border-left: 4px solid var(--ok); border-radius: 12px; }
article.miss { border-left-color: var(--bad); }
header { display: flex; align-items: center; justify-content: space-between; gap: 1rem; } h2 { margin: 0; font-size: 1.125rem; }
.badge { font-size: 0.8125rem; font-weight: 600; color: var(--ok); } .miss .badge { color: var(--bad); }
.url { display: block; margin: 0.25rem 0 1rem; color: var(--fg2); font-size: 0.875rem; overflow-wrap: anywhere; }
.cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr); gap: 1.25rem; } @media (max-width: 52rem) { .cols { grid-template-columns: minmax(0, 1fr); } }
figure { margin: 0; } img, .noshot { display: block; width: 100%; aspect-ratio: 1280 / 860; object-fit: cover; object-position: top; border: 1px solid var(--line); border-radius: 8px; }
.noshot { display: grid; place-items: center; color: var(--fg2); } figcaption { margin-top: 0.375rem; color: var(--fg2); font-size: 0.8125rem; }
.verdict { margin: 0; font-size: 1.0625rem; } .v-fresh b { color: var(--ok); } .v-stale b { color: var(--accent); } .expect { margin: 0.25rem 0 0; color: var(--fg2); }
h3 { margin: 1rem 0 0.5rem; font-size: 0.875rem; } ul { margin: 0; padding: 0; list-style: none; } li { padding: 0.5rem 0; border-top: 1px solid var(--line); font-size: 0.875rem; }
.tier { display: inline-block; padding: 0 0.375rem; border-radius: 4px; background: var(--line); font-size: 0.75rem; font-weight: 600; }
code { font-size: 0.8125rem; } pre { margin: 0.375rem 0 0; padding: 0.5rem; max-height: 8rem; overflow: auto; background: var(--bg); border-radius: 6px; font-size: 0.75rem; white-space: pre-wrap; overflow-wrap: anywhere; }
</style></head><body><main>
<h1>Platform claims, ${date}</h1>
<p class="lede">${ok} of ${rows.length} live URLs got the verdict they should. Each card: the page in a real browser, and what Lastcall read from it with its polite fetcher. 0 Buffer requests.</p>
${cards}
</main></body></html>`;
  const file = new URL(`${folder}.html`, reports);
  writeFileSync(file, html);
  return file.pathname.replace(/^\/([A-Z]:)/, '$1');
}
