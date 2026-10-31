import type { Database } from 'better-sqlite3';
import { Hono } from 'hono';
import type { Child } from 'hono/jsx';
import { EVENTS, JOBS, PRODUCTS, RENAMED, type Product } from './catalogue';

// The demo shop (FR-I1): a fictional store on SHOP_HOST with one product in every state Lastcall reads.
// It answers the same signals real sites give: the Shopify `.js` feed, schema.org JSON-LD and plain HTTP.

const BRAND = 'Tidewater Tees';
const DAY_MS = 86_400_000;
const FLAKY_DELAY_MS = 11_000;
const PRICE = '25.00';
const stockUrl = (available: boolean) => (available ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock');

const STYLE = `body { font: 16px/1.5 system-ui, sans-serif; max-width: 40rem; margin: 2rem auto; padding: 0 1rem; color: #1d3b4a; background: #f4f8f9; }
.banner { background: #fff3c4; padding: 0.5rem 1rem; }`;

/** A full HTML page with the demo banner and, when given, one JSON-LD block. */
function render(title: string, jsonLd: object | null, body: Child): string {
  const ld = jsonLd && JSON.stringify({ '@context': 'https://schema.org', ...jsonLd }).replace(/</g, '\\u003c');
  const page = (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{`${title} · ${BRAND}`}</title>
        <style>{STYLE}</style>
        {ld && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ld }} />}
      </head>
      <body>
        <p class="banner">This is a demo shop for Lastcall. It isn't a real store, and nothing here is for sale.</p>
        <h1>{BRAND}</h1>
        {body}
      </body>
    </html>
  );
  return `<!doctype html>${page}`;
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

export function createShopApp(deps: { db: Database; now: () => Date; random?: () => number }): Hono {
  const shop = new Hono();
  const random = deps.random ?? Math.random;
  const origin = (url: string) => `https://${new URL(url).host}`;
  const fromNow = (days: number) => new Date(deps.now().getTime() + days * DAY_MS).toISOString();

  /** The catalogue product, with `lastcall-tee`'s stock read from demo_items (no row → not found). */
  const find = (handle: string): Product | undefined => {
    const product = PRODUCTS[handle];
    if (!product || handle !== 'lastcall-tee') return product;
    const row = deps.db.prepare("SELECT state FROM demo_items WHERE id = ? AND kind = 'product'").get(handle) as
      | { state: 'in_stock' | 'sold_out' }
      | undefined;
    return row && { ...product, variants: product.variants.map((v) => ({ ...v, available: row.state === 'in_stock' })) };
  };

  shop.get('/products/:handle', (c) => {
    const param = c.req.param('handle');
    const feed = param.endsWith('.js');
    const handle = feed ? param.slice(0, -'.js'.length) : param;
    const renamed = RENAMED[handle];
    if (renamed) return c.redirect(`/products/${renamed}${feed ? '.js' : ''}`, 301);
    const product = find(handle);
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
        </>,
      ),
    );
  });

  shop.get('/events/:slug', (c) => {
    const event = EVENTS[c.req.param('slug')];
    if (!event) return c.notFound();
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
        </>,
      ),
    );
  });

  shop.get('/jobs.json', (c) => {
    const open = Object.entries(JOBS).filter(([, job]) => job.openDays > 0);
    return c.json({
      jobs: open.map(([slug, { id, title }]) => ({ id, title, absolute_url: `${origin(c.req.url)}/jobs/${slug}` })),
    });
  });

  shop.get('/jobs/:slug', (c) => {
    const slug = c.req.param('slug');
    const found = JOBS[slug];
    if (!found) return c.notFound();
    // A job with a demo_items row takes its state from it: closed reads as closed yesterday.
    const row = deps.db.prepare("SELECT state FROM demo_items WHERE id = ? AND kind = 'job'").get(slug) as { state: string } | undefined;
    const job = row?.state === 'closed' ? { ...found, openDays: -1 } : found;
    const validThrough = fromNow(job.openDays);
    return c.html(
      render(
        job.title,
        { '@type': 'JobPosting', title: job.title, validThrough, hiringOrganization: { '@type': 'Organization', name: BRAND } },
        <>
          <h2>{job.title}</h2>
          <p>{job.openDays > 0 ? `Open until ${validThrough.slice(0, 10)}` : 'Closed'}</p>
        </>,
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

  shop.get('/flaky', async (c) => {
    if (random() < 0.5) return c.text('Service unavailable. Try again later.', 503);
    await new Promise((resolve) => setTimeout(resolve, FLAKY_DELAY_MS));
    return c.html(render('Flaky page', null, <p>This page answers slowly or not at all.</p>));
  });

  return shop;
}
