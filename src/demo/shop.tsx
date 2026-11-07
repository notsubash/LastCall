import type { Database } from 'better-sqlite3';
import { Hono } from 'hono';
import { raw } from 'hono/html';
import type { Child } from 'hono/jsx';
import { EVENTS, JOBS, PRODUCTS, RENAMED, type Product } from './catalogue';
import { createToggleLimiter, setDemoState, STATE_LABEL, TOGGLES } from './toggles';

// The demo shop (FR-I1): a fictional store on SHOP_HOST with one product in every state Lastcall reads.
// It answers the same signals real sites give: the Shopify `.js` feed, schema.org JSON-LD and plain HTTP.

const BRAND = 'Tidewater Tees';
const DAY_MS = 86_400_000;
const FLAKY_DELAY_MS = 11_000;
const PRICE = '25.00';
const stockUrl = (available: boolean) => (available ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock');

// The shop's own look: a harbour printer's signage, so it reads as a separate site. Lastcall's control sits apart, at the foot.
const STYLE = `*, *::before, *::after { box-sizing: border-box; }
html { overflow-x: clip; }
body { margin: 0; min-height: 100vh; display: flex; flex-direction: column; font: 18px/1.5 Georgia, "Noto Serif", serif; color: #12303f; background: #fff; overflow-wrap: anywhere; }
.banner { margin: 0; padding: 0.5rem 1rem; font: 0.875rem/1.4 system-ui, sans-serif; text-align: center; background: #12303f; color: #fff; }
h1 { max-width: 64rem; margin: 0 auto; padding: 1.25rem 1.5rem; font-size: 1rem; line-height: 1.4; font-weight: 400; letter-spacing: 0.16em; text-transform: uppercase; }
main { flex: 1; display: flex; flex-direction: column; width: 100%; max-width: 64rem; margin: 0 auto; padding: 1.5rem 1.5rem 0; }
h2 { margin: 1rem 0 1rem; font-size: clamp(3rem, 11vw, 7rem); line-height: 1; font-weight: 400; letter-spacing: -0.025em; }
main > p { margin: 0; font-size: 1.5rem; }
main > :nth-last-child(2) { margin-bottom: 3rem; }
ul { max-width: 30rem; margin: 1rem 0 0; padding: 0; list-style: none; font-size: 1.25rem; }
li { padding: 0.5rem 0; border-top: 1px solid #c3d0d6; }
li:last-child { border-bottom: 1px solid #c3d0d6; }
li a { display: inline-flex; align-items: center; min-height: 44px; }
a { color: inherit; text-underline-offset: 0.18em; text-decoration-thickness: 1px; }
.toggle { margin: auto calc(50% - 50vw) 0; padding: 1.25rem max(1.5rem, calc(50vw - 30.5rem)) 1.5rem; font: 1rem/1.5 system-ui, sans-serif; background: #15181a; color: #f2f3f1; }
.toggle p { margin: 0 0 0.75rem; font-size: 1rem; }
.toggle strong { font-weight: 600; }
.toggle form { display: inline-block; margin: 0 0.5rem 0.25rem 0; }
button { min-height: 44px; padding: 0.5rem 1rem; font: 500 1rem/1.2 system-ui, sans-serif; color: #15181a; background: #f2f3f1; border: 1px solid #f2f3f1; border-radius: 2px; cursor: pointer; transition: background-color 120ms ease, color 120ms ease, transform 120ms ease; }
button:active { transform: scale(0.98); }
:focus-visible { outline: 2px solid currentcolor; outline-offset: 2px; }
@media (hover: hover) { button:hover { background: transparent; color: #f2f3f1; } }
main[data-stamp] { position: relative; }
main[data-stamp]::before { content: attr(data-stamp); position: absolute; right: 1.5rem; top: 2rem; padding: 0.375rem 0.875rem; font: 700 1.125rem/1 system-ui, sans-serif; letter-spacing: 0.14em; text-transform: uppercase; color: #b4432b; border: 3px double #b4432b; border-radius: 4px; transform: rotate(-8deg); mix-blend-mode: multiply; animation: stamp 420ms cubic-bezier(0.2, 0.9, 0.3, 1.3) 250ms both; pointer-events: none; }
@keyframes stamp { from { opacity: 0; transform: rotate(-8deg) scale(1.8); } 70% { opacity: 1; } }
@media (max-width: 40rem) { main[data-stamp]::before { position: static; display: inline-block; margin-top: 1.5rem; order: -1; align-self: flex-start; } }
@media (prefers-reduced-motion: reduce) { *, *::before { transition: none !important; animation: none !important; } }`;

/** A full HTML page with the demo banner and, when given, one JSON-LD block and a stamp saying the item stopped being true. */
function render(title: string, jsonLd: object | null, body: Child, stamp?: string): string {
  const ld = jsonLd && JSON.stringify({ '@context': 'https://schema.org', ...jsonLd }).replace(/</g, '\\u003c');
  const page = (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{`${title} · ${BRAND}`}</title>
        <style>{raw(STYLE)}</style>
        {ld && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ld }} />}
      </head>
      <body>
        <header>
          <p class="banner">This is a demo shop for Lastcall. It isn’t a real store, and nothing here is for sale.</p>
          <h1>{BRAND}</h1>
        </header>
        <main {...(stamp && { 'data-stamp': stamp })}>{body}</main>
      </body>
    </html>
  );
  return `<!doctype html>${page}`;
}

/** The public toggle for a demo item (FR-I1): one button per state it isn't in. */
function Toggle({ id, state }: { id: string; state: string }) {
  const others = TOGGLES[id]!.states.filter((s) => s !== state);
  return (
    <section class="toggle">
      <p>
        Demo control. Now: <strong>{STATE_LABEL[state]}</strong>. Lastcall checks the posts that link here as soon as you change it. Anyone can change this,
        and it resets every hour.
      </p>
      {others.map((next) => (
        <form method="post" action={`/demo/toggle/${id}`}>
          <input type="hidden" name="state" value={next} />
          <button type="submit">Mark {STATE_LABEL[next]!.toLowerCase()}</button>
        </form>
      ))}
    </section>
  );
}

function productLd(product: Product, pageUrl: string): object {
  const offer = (available: boolean, url?: string) => ({
    '@type': 'Offer',
    ...(url && { url }),
    price: PRICE,
    priceCurrency: 'USD',
    availability: stockUrl(available),
  });
  const brand = { '@type': 'Brand', name: BRAND };
  if (product.variants.length === 1) {
    return { '@type': 'Product', name: product.title, brand, offers: offer(product.variants[0]!.available) };
  }
  return {
    '@type': 'ProductGroup',
    name: product.title,
    brand,
    hasVariant: product.variants.map((v) => ({
      '@type': 'Product',
      name: `${product.title} (${v.name})`,
      sku: v.sku,
      offers: offer(v.available, `${pageUrl}?variant=${v.id}`),
    })),
  };
}

export function createShopApp(deps: {
  db: Database;
  now: () => Date;
  random?: () => number;
  /** Called after a public toggle changes an item's state (FR-I4). */
  onDemoChange?: (id: string) => void;
}): Hono {
  const shop = new Hono();
  const random = deps.random ?? Math.random;
  const allowToggle = createToggleLimiter(deps.now);
  const origin = (url: string) => `https://${new URL(url).host}`;
  const fromNow = (days: number) => new Date(deps.now().getTime() + days * DAY_MS).toISOString();

  /** The toggled state of a demo item, or undefined for an item with no demo_items row (its state is in the catalogue). */
  const demoState = (id: string): string | undefined =>
    (deps.db.prepare('SELECT state FROM demo_items WHERE id = ?').get(id) as { state: string } | undefined)?.state;

  /** The catalogue product, with a toggled product's stock from demo_items. A deleted one is not found. */
  const find = (handle: string): Product | undefined => {
    const product = PRODUCTS[handle];
    const state = product && demoState(handle);
    if (!product || state === undefined) return product;
    if (state === 'deleted') return undefined;
    return { ...product, variants: product.variants.map((v) => ({ ...v, available: state !== 'sold_out' })) };
  };

  /** The catalogue event, with a toggled event's status and offer from demo_items. */
  const findEvent = (slug: string) => {
    const event = EVENTS[slug];
    const state = event && demoState(slug);
    if (!event || state === undefined) return event;
    if (state === 'cancelled') return { name: event.name, status: 'EventCancelled' as const };
    return { name: event.name, status: 'EventScheduled' as const, offer: state === 'sold_out' ? ('SoldOut' as const) : ('InStock' as const) };
  };

  /** The catalogue job; a toggled job that is closed reads as closed yesterday. */
  const findJob = (slug: string) => {
    const job = JOBS[slug];
    return job && demoState(slug) === 'closed' ? { ...job, openDays: -1 } : job;
  };

  shop.get('/products/:handle', (c) => {
    const param = c.req.param('handle');
    const feed = param.endsWith('.js');
    const handle = feed ? param.slice(0, -'.js'.length) : param;
    const renamed = RENAMED[handle];
    if (renamed) return c.redirect(`/products/${renamed}${feed ? '.js' : ''}`, 301);
    const product = find(handle);
    const state = demoState(handle);
    if (!product && state === 'deleted' && !feed) {
      return c.html(render('Not found', null, <><h2>This product was deleted</h2><Toggle id={handle} state={state} /></>, 'Deleted'), 404);
    }
    if (!product) return c.notFound();
    const { id, title, variants } = product;
    const available = variants.some((v) => v.available);
    if (feed) return c.json({ id, handle, title, available, variants: variants.map((v) => ({ id: v.id, available: v.available })) });

    const stock = (ok: boolean) => (ok ? 'In stock' : 'Sold out');
    return c.html(
      render(
        title,
        productLd(product, `${origin(c.req.url)}/products/${handle}`),
        <>
          <h2>{title}</h2>
          {variants.length === 1 ? (
            <p>${PRICE} · {stock(available)}</p>
          ) : (
            <ul>
              {variants.map((v) => (
                <li>
                  {v.name}: ${PRICE} · {stock(v.available)}
                </li>
              ))}
            </ul>
          )}
          {state !== undefined && <Toggle id={handle} state={state} />}
        </>,
        available ? undefined : 'Sold out',
      ),
    );
  });

  shop.get('/events/:slug', (c) => {
    const slug = c.req.param('slug');
    const event = findEvent(slug);
    if (!event) return c.notFound();
    const state = demoState(slug);
    const startDate = fromNow(30);
    const ld = {
      '@type': 'Event',
      name: event.name,
      startDate,
      eventStatus: `https://schema.org/${event.status}`,
      ...(event.offer && { offers: { '@type': 'Offer', availability: `https://schema.org/${event.offer}` } }),
    };
    const status = event.status === 'EventCancelled' ? 'Cancelled' : event.offer === 'SoldOut' ? 'Sold out' : 'Tickets on sale';
    return c.html(
      render(
        event.name,
        ld,
        <>
          <h2>{event.name}</h2>
          <p>
            {startDate.slice(0, 10)} · {status}
          </p>
          {state !== undefined && <Toggle id={slug} state={state} />}
        </>,
        status === 'Tickets on sale' ? undefined : status,
      ),
    );
  });

  shop.get('/jobs.json', (c) => {
    const open = Object.keys(JOBS)
      .map((slug) => [slug, findJob(slug)!] as const)
      .filter(([, job]) => job.openDays > 0);
    return c.json({
      jobs: open.map(([slug, { id, title }]) => ({ id, title, absolute_url: `${origin(c.req.url)}/jobs/${slug}` })),
    });
  });

  shop.get('/jobs/:slug', (c) => {
    const slug = c.req.param('slug');
    const job = findJob(slug);
    if (!job) return c.notFound();
    const state = demoState(slug);
    const validThrough = fromNow(job.openDays);
    return c.html(
      render(
        job.title,
        { '@type': 'JobPosting', title: job.title, validThrough, hiringOrganization: { '@type': 'Organization', name: BRAND } },
        <>
          <h2>{job.title}</h2>
          <p>{job.openDays > 0 ? `Open until ${validThrough.slice(0, 10)}` : 'Closed'}</p>
          {state !== undefined && <Toggle id={slug} state={state} />}
        </>,
        job.openDays > 0 ? undefined : 'Closed',
      ),
    );
  });

  shop.get('/collections/summer', (c) =>
    c.html(
      render(
        'Summer collection',
        { '@type': 'CollectionPage', name: 'Summer collection' },
        <>
          <h2>Summer collection</h2>
          <ul>
            {['harbour-tee', 'two-tone-hoodie'].map((handle) => (
              <li>
                <a href={`/products/${handle}`}>{PRODUCTS[handle]!.title}</a>
              </li>
            ))}
          </ul>
        </>,
      ),
    ),
  );

  shop.post('/demo/toggle/:id', async (c) => {
    const id = c.req.param('id');
    const form = await c.req.parseBody();
    const state = typeof form.state === 'string' ? form.state : '';
    const item = TOGGLES[id];
    if (!item?.states.includes(state)) return c.text('Unknown demo item or state', 400);
    // Caddy appends the client's address last; without a proxy (local runs) every toggle shares one bucket.
    const ip = c.req.header('x-forwarded-for')?.split(',').at(-1)?.trim() || 'direct';
    if (!allowToggle(ip)) return c.text('Too many toggles. Try again in a minute.', 429);
    if (setDemoState(deps.db, id, state, deps.now())) deps.onDemoChange?.(id);
    return c.redirect(item.path, 303);
  });

  shop.get('/flaky', async (c) => {
    if (random() < 0.5) return c.html(render('Unavailable', null, <p>Service unavailable. Try again later.</p>), 503);
    await new Promise((resolve) => setTimeout(resolve, FLAKY_DELAY_MS));
    return c.html(render('Flaky page', null, <p>This page answers slowly or not at all.</p>));
  });

  return shop;
}
