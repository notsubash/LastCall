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

// The shop's own look: a harbour print shop with navy ink, sand paper and a serif sign, so it reads as a separate site.
// It borrows Lastcall's vocabulary in its own way: the tee's print is the logo's stack, the gig's date is split-flap
// tiles, a deleted product leaves a dashed gap. Lastcall's control sits apart, at the foot, in Lastcall's own black.
const STYLE = `*, *::before, *::after { box-sizing: border-box; }
html { overflow-x: clip; }
body { margin: 0; min-height: 100vh; display: flex; flex-direction: column; font: 18px/1.5 Georgia, "Noto Serif", serif; color: #12303f; background: #fbf8f2; overflow-wrap: anywhere; }
.banner { margin: 0; padding: 0.5rem 1rem; font: 0.875rem/1.4 system-ui, sans-serif; text-align: center; background: #12303f; color: #fff; }
.masthead { border-bottom: 1px solid #e4dccd; background: #fff; }
.masthead-in { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem 2rem; max-width: 64rem; margin: 0 auto; padding: 1rem 1.5rem; }
h1 { margin: 0; font-size: 1rem; line-height: 1.4; font-weight: 400; letter-spacing: 0.16em; text-transform: uppercase; }
h1 a { text-decoration: none; display: inline-flex; align-items: center; gap: 0.625rem; min-height: 44px; }
.anchor { width: 1.5rem; height: 1.5rem; }
nav { display: flex; gap: 1.25rem; font: 0.9375rem/1.2 system-ui, sans-serif; }
nav a { display: inline-flex; align-items: center; min-height: 44px; text-decoration: none; color: #3d5a68; }
nav a[aria-current] { color: #12303f; text-decoration: underline; }
main { flex: 1; display: flex; flex-direction: column; width: 100%; max-width: 64rem; margin: 0 auto; padding: 2.5rem 1.5rem 0; }
h2 { margin: 0 0 0.75rem; font-size: clamp(2.5rem, 7vw, 4.5rem); line-height: 1; font-weight: 400; letter-spacing: -0.025em; }
.kicker { margin: 0 0 0.75rem; font: 600 0.8125rem/1.4 system-ui, sans-serif; letter-spacing: 0.14em; text-transform: uppercase; color: #6b7f88; }
.lede { margin: 0; font-size: 1.375rem; }
.pill { display: inline-flex; align-items: center; gap: 0.5rem; margin-top: 1rem; padding: 0.375rem 0.875rem; border-radius: 999px; font: 600 0.9375rem/1.2 system-ui, sans-serif; background: #e3f1e8; color: #1d6b3f; }
.pill::before { content: ""; width: 0.5rem; height: 0.5rem; border-radius: 2px; background: currentcolor; }
.pill.is-out { background: #f6e3de; color: #a33a24; }
.buy { display: flex; width: fit-content; align-items: center; justify-content: center; min-height: 48px; margin-top: 1.5rem; padding: 0 1.5rem; border-radius: 999px; font: 600 1rem/1 system-ui, sans-serif; background: #12303f; color: #fbf8f2; border: 0; }
.buy[aria-disabled] { background: #d9d2c5; color: #6b6458; cursor: not-allowed; }
.note { margin: 0.75rem 0 0; font: 0.875rem/1.5 system-ui, sans-serif; color: #6b7f88; }
main > :nth-last-child(2) { margin-bottom: 3rem; }
ul { max-width: 30rem; margin: 1rem 0 0; padding: 0; list-style: none; font-size: 1.125rem; }
li { padding: 0.5rem 0; border-top: 1px solid #e4dccd; }
li:last-child { border-bottom: 1px solid #e4dccd; }
li a { display: inline-flex; align-items: center; min-height: 44px; }
a { color: inherit; text-underline-offset: 0.18em; text-decoration-thickness: 1px; }

/* A product: the drawing on sand paper, the words beside it. The stamp lands on the drawing. */
.product { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); gap: 2.5rem; align-items: center; }
.art { position: relative; display: grid; place-items: center; aspect-ratio: 1; border-radius: 20px; background: radial-gradient(circle at 30% 25%, #fff 0, #f1ebdf 70%); box-shadow: inset 0 0 0 1px #e4dccd; }
.art svg { width: 72%; height: auto; }
.sizes { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-top: 1.25rem; padding: 0; }
.sizes li { padding: 0.375rem 0.875rem; border: 1px solid #c9bfae; border-radius: 8px; font: 500 0.9375rem/1.3 system-ui, sans-serif; }
.sizes li.is-out { color: #9b9284; text-decoration: line-through; }
.sizes li:last-child { border-bottom: 1px solid #c9bfae; }
.gap { position: relative; display: grid; place-items: center; aspect-ratio: 1; border: 3px dashed #c9bfae; border-radius: 20px; font: 600 1rem/1.4 system-ui, sans-serif; color: #9b9284; text-align: center; padding: 2rem; }

/* The gig: a ticket with a stub, the date on split-flap tiles. */
.ticket { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) 11rem; max-width: 48rem; border-radius: 18px; background: #12303f; color: #fbf8f2; overflow: hidden;
  -webkit-mask: radial-gradient(circle at calc(100% - 11rem) 0, #0000 14px, #000 15px) top / 100% 51% no-repeat, radial-gradient(circle at calc(100% - 11rem) 100%, #0000 14px, #000 15px) bottom / 100% 51% no-repeat;
  mask: radial-gradient(circle at calc(100% - 11rem) 0, #0000 14px, #000 15px) top / 100% 51% no-repeat, radial-gradient(circle at calc(100% - 11rem) 100%, #0000 14px, #000 15px) bottom / 100% 51% no-repeat; }
.ticket-main { padding: 2rem 2rem 2.25rem; }
.ticket .kicker { color: #9fb7c2; }
.ticket h2 { color: #fbf8f2; }
.ticket .lede { color: #d7e3e8; }
.flaps { display: flex; gap: 0.375rem; margin-top: 1.25rem; }
.flap { display: grid; place-items: center; min-width: 2.75rem; height: 3.5rem; padding: 0 0.375rem; border-radius: 6px; font: 700 1.75rem/1 ui-monospace, Menlo, monospace; color: #ffd84d;
  background: linear-gradient(#21485a 0 calc(50% - 1px), #0b1f29 calc(50% - 1px) calc(50% + 1px), #1a3d4d calc(50% + 1px)); }
.flap.sep { min-width: 0; background: none; color: #6f8f9c; }
.stub { display: flex; flex-direction: column; justify-content: center; gap: 0.5rem; padding: 1.5rem; border-left: 2px dashed #3d6273; font: 600 0.9375rem/1.3 system-ui, sans-serif; text-align: center; }
.stub b { font-size: 1.75rem; font-family: Georgia, serif; font-weight: 400; }

/* The job: a careers page, plain and roomy. */
.role { max-width: 44rem; padding: 2rem; border-radius: 16px; background: #fff; box-shadow: 0 1px 0 #e4dccd, 0 12px 32px -18px rgb(18 48 63 / 0.35); }
.facts { display: flex; flex-wrap: wrap; gap: 0.5rem; margin: 1rem 0 0; padding: 0; }
.facts li, .facts li:last-child { padding: 0.25rem 0.75rem; border: 0; border-radius: 999px; background: #eef3f5; font: 500 0.875rem/1.4 system-ui, sans-serif; }
.duties { font-size: 1.0625rem; }

/* The stamp: lands on the drawing, the ticket or the role. */
.stamped { position: relative; }
.stamped::after { content: attr(data-stamp); position: absolute; right: 1.25rem; top: 1.25rem; z-index: 2; padding: 0.375rem 0.875rem; font: 700 1.125rem/1 system-ui, sans-serif; letter-spacing: 0.14em; text-transform: uppercase; color: #b4432b; border: 3px double #b4432b; border-radius: 4px; background: rgb(251 248 242 / 0.85); transform: rotate(-8deg); animation: stamp 420ms cubic-bezier(0.2, 0.9, 0.3, 1.3) 250ms both; pointer-events: none; }
@keyframes stamp { from { opacity: 0; transform: rotate(-8deg) scale(1.8); } 70% { opacity: 1; } }

/* Lastcall's demo control: Lastcall's own black, its mark, its pink. */
.toggle { margin: auto calc(50% - 50vw) 0; padding: 1.25rem max(1.5rem, calc(50vw - 30.5rem)) 1.5rem; font: 1rem/1.5 system-ui, sans-serif; background: #000; color: #fafafa; border-top: 3px solid #ff2e93; }
.toggle .toggle-head { display: flex; align-items: center; gap: 0.5rem; margin: 0 0 0.25rem; font-size: 1rem; font-weight: 700; letter-spacing: -0.02em; color: #fafafa; }
.toggle-head svg { width: 1.375rem; height: 1.375rem; }
.toggle p { margin: 0 0 0.875rem; font-size: 0.9375rem; color: #a3a3a3; }
.toggle strong { font-weight: 600; color: #fafafa; }
.toggle form { display: inline-block; margin: 0 0.5rem 0.25rem 0; }
button { min-height: 44px; padding: 0.5rem 1.125rem; font: 650 1rem/1.2 system-ui, sans-serif; color: #0a0a0a; background: #ff5fae; border: 0; border-radius: 8px; cursor: pointer; transition: background-color 120ms ease, transform 120ms ease; }
button:active { transform: scale(0.97); }
:focus-visible { outline: 2px solid currentcolor; outline-offset: 2px; }
@media (hover: hover) { button:hover { background: #ff85c1; } }
@media (max-width: 44rem) {
  .product { grid-template-columns: minmax(0, 1fr); gap: 1.5rem; }
  .ticket { grid-template-columns: minmax(0, 1fr); -webkit-mask: none; mask: none; }
  .stub { border-left: 0; border-top: 2px dashed #3d6273; flex-direction: row; justify-content: space-between; }
  .flap { min-width: 2.25rem; height: 3rem; font-size: 1.375rem; }
  .role { padding: 1.5rem; }
}
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { transition: none !important; animation: none !important; } }`;

/** The shop's sign: an anchor made of three squares, a harbour printer's version of a stack. */
const Anchor = () => (
  <svg class="anchor" viewBox="0 0 24 24" aria-hidden="true">
    <rect x="9" y="2" width="6" height="6" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.8" />
    <path d="M12 8v13M5 14a7 7 0 0 0 14 0M8 11h8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
  </svg>
);

/** A full HTML page with the demo banner and, when given, one JSON-LD block. `section` lights the shop's nav. */
function render(title: string, jsonLd: object | null, body: Child, section?: 'shop' | 'events' | 'jobs'): string {
  const ld = jsonLd && JSON.stringify({ '@context': 'https://schema.org', ...jsonLd }).replace(/</g, '\\u003c');
  const nav: [typeof section, string, string][] = [
    ['shop', '/collections/summer', 'Shop'],
    ['events', '/events/harbour-gig', 'Events'],
    ['jobs', '/jobs/barista', 'Jobs'],
  ];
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
          <div class="masthead">
            <div class="masthead-in">
              <h1>
                <a href="/collections/summer">
                  <Anchor />
                  {BRAND}
                </a>
              </h1>
              <nav aria-label="Shop">
                {nav.map(([key, href, label]) => (
                  <a href={href} {...(key === section && { 'aria-current': 'page' })}>
                    {label}
                  </a>
                ))}
              </nav>
            </div>
          </div>
        </header>
        <main>{body}</main>
      </body>
    </html>
  );
  return `<!doctype html>${page}`;
}

/** Lastcall's mark, for the demo control (Lastcall's, not the shop's). */
const LastcallMark = () => (
  <svg viewBox="12 2 76 76" aria-hidden="true">
    <rect x="20" y="22" width="24" height="24" rx="6" fill="#fafafa" />
    <rect x="20" y="50" width="24" height="24" rx="6" fill="#fafafa" />
    <rect x="48" y="50" width="24" height="24" rx="6" fill="#fafafa" />
    <rect x="49.5" y="23.5" width="21" height="21" rx="5" fill="none" stroke="#5c5c5c" stroke-width="3" stroke-dasharray="5 4" />
    <rect x="56" y="10" width="24" height="24" rx="6" fill="#ff2e93" transform="rotate(12 68 22)" />
  </svg>
);

/** The public toggle for a demo item (FR-I1): one button per state it isn't in. */
function Toggle({ id, state }: { id: string; state: string }) {
  const others = TOGGLES[id]!.states.filter((s) => s !== state);
  return (
    <section class="toggle" aria-label="Lastcall demo control">
      <p class="toggle-head">
        <LastcallMark />
        Lastcall demo control
      </p>
      <p>
        Now: <strong>{STATE_LABEL[state]}</strong>. Lastcall checks the posts that link here as soon as you change it. Anyone can change this, and it resets
        every hour.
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

/** The tee, drawn: its print is the logo's stack of squares, one lifted out in pink. */
const TeeArt = () => (
  <svg viewBox="0 0 200 200" aria-hidden="true">
    <path d="M70 30 L40 42 L18 78 L44 90 L54 76 L54 176 L146 176 L146 76 L156 90 L182 78 L160 42 L130 30 Q100 52 70 30 Z" fill="#12303f" />
    <path d="M70 30 Q100 52 130 30" fill="none" stroke="#2b5568" stroke-width="4" />
    <rect x="80" y="92" width="16" height="16" rx="4" fill="#fbf8f2" />
    <rect x="80" y="111" width="16" height="16" rx="4" fill="#fbf8f2" />
    <rect x="99" y="111" width="16" height="16" rx="4" fill="#fbf8f2" />
    <rect x="100" y="93" width="14" height="14" rx="3" fill="none" stroke="#6f8f9c" stroke-width="2" stroke-dasharray="3.5 3" />
    <rect x="105" y="84" width="16" height="16" rx="4" fill="#ff5fae" transform="rotate(12 113 92)" />
  </svg>
);

/** The cap, drawn, with the shop's anchor on its front. */
const CapArt = () => (
  <svg viewBox="0 0 200 200" aria-hidden="true">
    <path d="M40 120 Q40 60 100 56 Q160 60 160 120 Z" fill="#c8553d" />
    <path d="M40 120 L160 120 Q190 124 188 136 L60 136 Q40 134 40 120 Z" fill="#a8432f" />
    <path d="M100 56 L100 120" stroke="#a8432f" stroke-width="3" />
    <circle cx="100" cy="56" r="5" fill="#a8432f" />
    <g transform="translate(108 76) scale(1.5)" fill="none" stroke="#fbf8f2" stroke-width="1.8" stroke-linecap="round">
      <rect x="9" y="2" width="6" height="6" rx="1.5" />
      <path d="M12 8v13M5 14a7 7 0 0 0 14 0M8 11h8" />
    </g>
  </svg>
);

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
      return c.html(
        render(
          'Not found',
          null,
          <>
            <div class="product">
              <div class="gap stamped" data-stamp="Deleted">
                This product was here.
              </div>
              <div>
                <p class="kicker">Not found</p>
                <h2>This product was deleted</h2>
                <p class="lede">The page now answers “not found”.</p>
              </div>
            </div>
            <Toggle id={handle} state={state} />
          </>,
          'shop',
        ),
        404,
      );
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
          <div class="product">
            <div class={available ? 'art' : 'art stamped'} {...(!available && { 'data-stamp': 'Sold out' })}>
              {handle === 'tidewater-cap' ? <CapArt /> : <TeeArt />}
            </div>
            <div>
              <p class="kicker">Summer collection</p>
              <h2>{title}</h2>
              <p class="lede">${PRICE}</p>
              {variants.length === 1 ? (
                <p class={available ? 'pill' : 'pill is-out'}>{stock(available)}</p>
              ) : (
                <ul class="sizes">
                  {variants.map((v) => (
                    <li class={v.available ? undefined : 'is-out'}>
                      {v.name}: ${PRICE} · {stock(v.available)}
                    </li>
                  ))}
                </ul>
              )}
              <span class="buy" {...(!available && { 'aria-disabled': 'true' })}>
                Add to bag
              </span>
              <p class="note">Printed by hand at the harbour. A demo item: nothing here is for sale.</p>
            </div>
          </div>
          {state !== undefined && <Toggle id={handle} state={state} />}
        </>,
        'shop',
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
    const day = new Date(startDate);
    const tiles = [...String(day.getUTCDate()).padStart(2, '0'), ' ', ...day.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' }).toUpperCase()];
    const stamped = status !== 'Tickets on sale';
    return c.html(
      render(
        event.name,
        ld,
        <>
          <div class={stamped ? 'ticket stamped' : 'ticket'} {...(stamped && { 'data-stamp': status })}>
            <div class="ticket-main">
              <p class="kicker">Live at the harbour</p>
              <h2>{event.name}</h2>
              <p class="lede">Pier 4, Tidewater · Doors 19:00</p>
              <p class="flaps" aria-label={startDate.slice(0, 10)}>
                {tiles.map((ch) => (
                  <span class={ch === ' ' ? 'flap sep' : 'flap'} aria-hidden="true">
                    {ch === ' ' ? '·' : ch}
                  </span>
                ))}
              </p>
            </div>
            <div class="stub">
              <span>Admit one</span>
              <b>{status}</b>
            </div>
          </div>
          <p class="note">
            {startDate.slice(0, 10)} · {status}
          </p>
          {state !== undefined && <Toggle id={slug} state={state} />}
        </>,
        'events',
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
          <article class={job.openDays > 0 ? 'role' : 'role stamped'} {...(job.openDays <= 0 && { 'data-stamp': 'Closed' })}>
            <p class="kicker">Careers at {BRAND}</p>
            <h2>{job.title}</h2>
            <ul class="facts">
              <li>Harbourside</li>
              <li>Full time</li>
              <li>{job.openDays > 0 ? `Open until ${validThrough.slice(0, 10)}` : 'Closed'}</li>
            </ul>
            <ul class="duties">
              <li>Pull a good espresso for the print shop’s café.</li>
              <li>Keep the counter calm on market days.</li>
            </ul>
            <span class="buy" {...(job.openDays <= 0 && { 'aria-disabled': 'true' })}>
              {job.openDays > 0 ? 'Apply' : 'No longer taking applications'}
            </span>
          </article>
          {state !== undefined && <Toggle id={slug} state={state} />}
        </>,
        'jobs',
      ),
    );
  });

  shop.get('/collections/summer', (c) =>
    c.html(
      render(
        'Summer collection',
        { '@type': 'CollectionPage', name: 'Summer collection' },
        <>
          <p class="kicker">Shop</p>
          <h2>Summer collection</h2>
          <ul>
            {['harbour-tee', 'two-tone-hoodie'].map((handle) => (
              <li>
                <a href={`/products/${handle}`}>{PRODUCTS[handle]!.title}</a>
              </li>
            ))}
          </ul>
        </>,
        'shop',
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
