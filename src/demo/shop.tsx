import type { Database } from 'better-sqlite3';
import { Hono } from 'hono';

// The demo shop (FR-I1): a fictional store on SHOP_HOST whose one product's stock the operator toggles.
// It answers the same two signals real shops give: the Shopify `.js` feed and a schema.org Product page.

const BRAND = 'Tidewater Tees';
/** Fixed catalogue facts; the stock state lives in demo_items. */
const PRODUCTS: Record<string, { id: number; variantId: number; title: string }> = {
  'lastcall-tee': { id: 9000001, variantId: 9100001, title: 'Lastcall Tee' },
};

const STYLE = `body { font: 16px/1.5 system-ui, sans-serif; max-width: 40rem; margin: 2rem auto; padding: 0 1rem; color: #1d3b4a; background: #f4f8f9; }
.banner { background: #fff3c4; padding: 0.5rem 1rem; }`;

export function createShopApp(deps: { db: Database; now: () => Date }): Hono {
  const shop = new Hono();

  const find = (handle: string) => {
    const product = PRODUCTS[handle];
    const row = product
      ? (deps.db.prepare("SELECT state FROM demo_items WHERE id = ? AND kind = 'product'").get(handle) as
          | { state: 'in_stock' | 'sold_out' }
          | undefined)
      : undefined;
    return product && row ? { ...product, handle, available: row.state === 'in_stock' } : undefined;
  };

  shop.get('/products/:handle', (c) => {
    const param = c.req.param('handle');
    const feed = param.endsWith('.js');
    const product = find(feed ? param.slice(0, -'.js'.length) : param);
    if (!product) return c.notFound();
    const { id, variantId, handle, title, available } = product;
    if (feed) return c.json({ id, handle, title, available, variants: [{ id: variantId, available }] });

    const jsonLd = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: title,
      brand: { '@type': 'Brand', name: BRAND },
      offers: {
        '@type': 'Offer',
        price: '25.00',
        priceCurrency: 'USD',
        availability: available ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      },
    }).replace(/</g, '\\u003c');
    const page = (
      <html lang="en">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>{`${title} · ${BRAND}`}</title>
          <style>{STYLE}</style>
          <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
        </head>
        <body>
          <p class="banner">
            This is a demo shop for Lastcall. It isn't a real store, and nothing here is for sale.
          </p>
          <h1>{BRAND}</h1>
          <h2>{title}</h2>
          <p>$25.00 · {available ? 'In stock' : 'Sold out'}</p>
        </body>
      </html>
    );
    return c.html(`<!doctype html>${page}`);
  });

  return shop;
}
