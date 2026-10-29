# Link coverage: commerce and marketplaces

Research date 2026-10-28. Live probes ran from a home connection with the honest UA `Lastcall/0.1 (+https://subash-pandey.com; link-coverage research)`, `--max-time 10`, 2 MB cap, no cookies, at least 5.5 s between requests to the same registrable domain, and no retries with another UA. 96 requests in total (at most 6 to any one host), none to api.buffer.com. The script and raw output are in the session scratchpad (`coverage-commerce/`), not in the repo.

Probe rows are cited as **[P-label]**. See the probe table at the end. "Unverified" means I didn't confirm it from a primary source or a live response in this session.

## Key findings

1. **Shopify cart and checkout links can be checked without touching the cart.** `/variants/<id>.js` returned the variant with `available` and `product_id` [P-shopify-variant-js]. A cart permalink `/cart/<variant_id>:<qty>` ([Shopify help](https://help.shopify.com/en/manual/checkout-settings/cart-permalink)) can be checked through that endpoint. Never fetch the `/cart/...` URL itself: it starts a checkout, and store robots.txt disallows `/cart/` and `/cart.js` [P-robots tentree]. `/variants/<id>.js` isn't documented. Only `/products/<handle>.js` is ([Shopify Ajax Product API](https://shopify.dev/docs/api/ajax/reference/product)).
2. **WooCommerce Store API worked on 2 of 4 stores.** One store returned a WAF 403 and one returned a Cloudflare challenge [P-woo-list-*]. Two traps showed up. First, permalinks don't always contain the slug: `burrowpress.com/creatures` has the slug `we-are-all-but-fumbling-creatures` [P-woo-list-burrow]. Second, `?slug=` can also return the product's variations [P-woo-slug-mandarin].
3. **Spec §16.1 is wrong about WooCommerce JSON-LD.** Neither WooCommerce product page had Product JSON-LD: both run Yoast, which emits its own schema graph without the product. One page had microdata `itemprop="availability" href="https://schema.org/OutOfStock"` [P-woo-page-*]. **Tier 2 should also read schema.org microdata.** The same gap appeared on BigCommerce (point 5).
4. **Squarespace, Wix, Big Cartel, Gumroad, Vinted and Poshmark expose correct Product/Offer JSON-LD to an honest UA.** That includes OutOfStock for sold-out items on Squarespace and Big Cartel [P-sqs-page-sold, P-bcart-page-sold]. The generic JSON-LD checker already covers them, so they cost almost nothing in the MVP.
5. **BigCommerce:** the two pages probed had no Product JSON-LD. They did carry inline platform state, `BCData.product_attributes.instock` and `purchasable`, plus `og:availability` [P-bc-page-*]. A small BigCommerce parser would close the gap.
6. **Removed items mostly give a clean tier-3 signal:** 404 on Woo, Wix, BigCommerce, Squarespace, Gumroad, Lemon Squeezy, Vinted, Poshmark, Amazon and Fourthwall. **Big Cartel redirects a removed product to the store home page** with status 200 [P-bcart-page-gone], which should be classified as moved. Facebook and Instagram return 200 shells for nonexistent IDs [P-fb-commerce, P-ig-shop], so a 200 there means nothing.
7. **Hard walls for an honest UA (Can't check):** Etsy (DataDome, 403), eBay (403 error page), Walmart (PerimeterX, 412 with a captcha script), Depop (403), Payhip (Cloudflare "Attention Required", 403), Ko-fi and Redbubble (Cloudflare "Just a moment", 403).
8. **Official APIs for the walled marketplaces are mostly out of reach by Nov 7–11:**
   - eBay's Buy APIs need an eBay Partner Network application and a business-model review ([eBay Buy requirements](https://www.developer.ebay.com/api-docs/buy/buy-requirements.html)).
   - Amazon PA-API 5 is deprecated and replaced by the Creators API ([Amazon notice](https://affiliate-program.amazon.com/creatorsapi/docs/en-us/paapiv5-deprecation)). The Creators API needs an approved account plus at least 10 qualifying sales in the past 30 days ([Creators API intro](https://affiliate-program.amazon.com/creatorsapi/docs/en-us/introduction), as quoted by search; not fetched directly).
   - Etsy Open API v3 is the one realistic option. It needs an app key with Etsy approval (point 9).
9. **Etsy is worth applying for now.** The v3 listing `state` enum (`active`, `sold_out`, `expired`, `inactive`, `draft`) maps directly onto Lastcall's rules ([Etsy definitions](https://developer.etsy.com/documentation/essentials/definitions/)). Approval time is the risk. Etsy's terms split use into personal and commercial, and access is granted only after review ([Etsy API terms](https://www.etsy.com/legal/api), which returned 403 to WebFetch, so this is summarised from search results).
10. **Amazon pages load for an honest UA** and show "Currently unavailable" text [P-shopify-amazon-dp]. Amazon's Conditions of Use bar robots and data-extraction tools, so fetching Amazon is a policy question, not a technical one (see Open questions).

## Summary table

Tiers: 1 = official API or platform feed, 2 = JSON-LD or microdata, 3 = HTTP status or redirect, 4 = page hints. Priorities: **MVP** (by Nov 7), **Final** (by Nov 11), **Stretch**, **v2**, **Can't** (Can't check).

| Platform | Link shapes | Stale states | Best signal | Tier | Probe result | Auth | Recommendation | Effort |
|---|---|---|---|---|---|---|---|---|
| Shopify | `*/products/<handle>[?variant=<id>]`, `*/cart/<variant>:<qty>`, `*.myshopify.com` | sold out (product or variant), unpublished (404) | `/products/<handle>.js` `available` and `variants[].available`; `/variants/<id>.js` | 1 | `.js` 200 with `available`; `/variants/<id>.js` 200 | none | **MVP** (exists); add the variant and cart-permalink path | S |
| WooCommerce | WordPress `/product/<slug>/` (custom permalinks common) | out of stock, not purchasable, removed (404) | Store API `/wp-json/wc/store/v1/products?slug=` (`is_in_stock`, `is_purchasable`) | 1 | 2 of 4 answered; 403 WAF and Cloudflare on the others; no Product JSON-LD on 2 of 2 pages; microdata on 1 | none | **Final**; fall back to microdata or tier 3 | M |
| Squarespace | `*/<collection>/p/<slug>`, `*.squarespace.com` | sold out (stock 0), removed (404) | JSON-LD Product/Offer | 2 | InStock and OutOfStock correct; removed 404 | none | **MVP** via generic JSON-LD; don't use `?format=json` | S (none) |
| Wix Stores | `*/product-page/<slug>`, `*.wixsite.com/<site>/product-page/<slug>` | out of stock, removed (404) | JSON-LD Product/Offer | 2 | InStock on 3 of 3; removed 404; sold out not observed | none | **MVP** via JSON-LD | S (none) |
| BigCommerce | `*/<product-slug>/` (no fixed prefix; detect `cdn11.bigcommerce.com`) | out of stock, not purchasable, removed (404) | inline `BCData.product_attributes.instock` and `purchasable` | 1 (inline) | no Product JSON-LD on 2 of 2; BCData present; removed 404 | none | **Final** (small parser) | S |
| Big Cartel | `<store>.bigcartel.com/product/<permalink>`, custom domains | sold-out, removed (redirect to home) | `/product/<permalink>.js` `status` and `options[].sold_out`; JSON-LD | 1 / 2 | `.js` `status: sold-out`; JSON-LD OutOfStock; removed 302 to home | none | **MVP** via JSON-LD; `.js` in **Final**; redirect to home = moved | S |
| Etsy | `etsy.com/listing/<id>/<slug>`, `etsy.me/...` | sold_out, expired, inactive, removed | Open API v3 `getListing` `state` | 1 | 403 DataDome on pages | API key + Etsy approval | **Stretch** if a key arrives in time, else **Can't** | M |
| Amazon | `amazon.<tld>/dp/<ASIN>`, `/gp/product/<ASIN>`, `amzn.to/...` | unavailable, removed (404) | page text only; Creators API needs sales | 4 / 3 | 200 with "Currently unavailable" text; unknown ASIN 404 | Creators API: 10 sales in 30 days | **Can't** (ToS); open question | n/a |
| eBay | `ebay.<tld>/itm/<id>`, `ebay.us/...` | ended, out of stock, removed | Browse API `estimatedAvailabilityStatus` and `itemEndDate` | 1 | 403 on pages | OAuth app token + EPN business approval | **v2**; **Can't** for contest | L |
| Gumroad | `<user>.gumroad.com/l/<perm>`, `gumroad.com/l/<perm>` | sold out (quantity 0), unpublished, removed (404) | JSON-LD; `/l/<perm>.json` (`is_published`, `quantity_remaining`) | 2 / 1 | JSON-LD LimitedAvailability; `.json` 200; removed 404 | none | **MVP** via JSON-LD; `.json` **Stretch** (undocumented) | S |
| Lemon Squeezy | `<store>.lemonsqueezy.com/checkout/buy/<variant-uuid>`, `/buy/<uuid>` | variant deleted or unpublished | HTTP status | 3 | bad UUID 404 | API needs merchant key | **MVP** via tier 3 | S (none) |
| Ecwid | `<store>.company.site/products/<slug>`, embedded on other sites | out of stock | JSON-LD (Ecwid says it adds it) | 2? | not probed | none / store public token | **Stretch**; verify honest-UA HTML first | M |
| Square Online | `<store>.square.site/product/<slug>/<id>` | sold out | unknown | ? | not probed | — | **Stretch** (probe first) | ? |
| Payhip | `payhip.com/b/<code>` | removed, unpublished | — | — | 403 Cloudflare | — | **Can't** | — |
| Ko-fi Shop | `ko-fi.com/s/<id>`, `ko-fi.com/<user>/shop` | sold out, removed | — | — | 403 Cloudflare challenge | — | **Can't** | — |
| Stan Store | `stan.store/<user>[/p/<slug>]` | removed | — | — | 200 SPA shell (2.9 KB), no data | — | **Can't** (a 200 says nothing) | — |
| Walmart | `walmart.com/ip/<slug>/<id>` | out of stock, removed | Affiliate API (walmart.io) | 1 | 412 PerimeterX | affiliate account + key (unverified) | **v2** / **Can't** | L |
| Vinted | `vinted.<tld>/items/<id>-<slug>` | sold, removed (404) | JSON-LD Offer | 2 | InStock JSON-LD; removed 404; sold not observed | none | **MVP** via JSON-LD (ToS unverified) | S (none) |
| Poshmark | `poshmark.com/listing/<slug>-<24hex>` | sold, removed (404) | JSON-LD Offer + og | 2 | InStock JSON-LD; removed 404; sold not observed | none | **MVP** via JSON-LD (ToS unverified) | S (none) |
| Depop | `depop.com/products/<slug>/` | sold, removed | — | — | 403 | — | **Can't** | — |
| Redbubble | `redbubble.com/i/<type>/<slug>/<id>` | removed | — | — | 403 Cloudflare challenge | — | **Can't** | — |
| Spring (Teespring) | `<store>.creator-spring.com/listing/<slug>`, `teespring.com/...` | ended campaign, removed | unknown | ? | `spri.ng` says "Spring is moving to Amaze Commerce" | — | **v2** (platform in flux) | ? |
| Fourthwall | `<shop>.fourthwall.com/products/<slug>`, custom domains | sold out, removed (404) | unknown (no product found to test) | 3 | removed 404 | — | **MVP** via tier 3 only | S (none) |
| Facebook / Instagram shop | `facebook.com/commerce/products/<id>`, `instagram.com/p/<code>` (product tags) | removed | — | — | 200 login shell even for fake IDs | — | **Can't** | — |

## Platform notes

### Shopify
- **Already proven** (spec §16.1: 12 of 12 correct). `/products/<handle>.js` returns a top-level `available` and `variants[].available`, with at most 250 variants ([Shopify Ajax Product API](https://shopify.dev/docs/api/ajax/reference/product)). Confirmed again: 200 with `available: true` [P-shopify-js-in].
- **Variant rule:** when the URL has `?variant=<id>`, use that variant's `available`. Otherwise apply the "any variant available" rule (spec §7).
- **Cart permalinks:** the format is `/cart/<variant_id>:<quantity>[,...]`, which "creates a new checkout" ([Shopify help](https://help.shopify.com/en/manual/checkout-settings/cart-permalink); [shopify.dev](https://shopify.dev/docs/apps/build/checkout/create-cart-permalinks)). Parse the variant IDs and check each one through `/variants/<id>.js`. That endpoint returned `id`, `available`, `product_id` and `inventory_management` [P-shopify-variant-js]. It's undocumented, so it's a tier-1 candidate that needs a contract test. Never GET the permalink. Tentree's robots.txt disallows `/cart/` and `/cart.js` [P-robots].
- **Gaps:** headless storefronts return 404 for `.js` (Fashion Nova in spec §16.1). Fall back to JSON-LD there, and never treat a `.js` 404 alone as Stale.
- **Detector false positive:** the earlier probe's `challenge: True` on almost every Shopify page in `plans/probe/results.json` comes from matching captcha script names in normal pages. A wall check should only count captcha markers on non-200 or tiny responses.

### WooCommerce
- **Store API:** `GET /wp-json/wc/store/v1/products?slug=<slug>` and `GET /products/:id` (also `/products/:slug`). It is public with no auth and has a `stock_status` filter ([WooCommerce Store API: products](https://developer.woocommerce.com/docs/apis/store-api/resources-endpoints/products)). Fields observed: `is_in_stock`, `is_purchasable`, `is_on_backorder`, `low_stock_remaining` [P-woo-slug-mandarin].
- **Results:** Burrow Press and Mandarin Stone answered. Cipher Skincare returned a plain 403 and Wild Souls a Cloudflare challenge [P-woo-list-*]. An unknown slug returned `200 []` [P-woo-slug-burrow-gone], which means "not found by slug", not gone. Check the page's HTTP status before calling it gone.
- **Slug derivation:** take the last path segment of `/product/<slug>/`. When it doesn't match (custom permalinks like `/creatures`), fall back to the page. A `?slug=` result can include variation rows whose `permalink` carries `?attribute_pa_...`. Match the parent by `type`, or by a `permalink` without a query string.
- **Detection:** Woo markers in the HTML (`wp-content/plugins/woocommerce`), or the Store API answering. Shops are WordPress sites on custom domains, so detection needs one page fetch first.
- **JSON-LD:** WooCommerce core emits Product structured data, but sites running SEO plugins may not. 0 of 2 pages had Product JSON-LD, and 1 had microdata OutOfStock [P-woo-page-*].

### Squarespace Commerce
- **URL shape:** `/<collection>/p/<slug>`, seen as `/shop/p/...` [P-sqs-*]. Detect via `static1.squarespace.com` in the HTML.
- **JSON-LD** Product/Offer gave InStock and OutOfStock correctly, and a removed product returned 404 [P-sqs-page-in, P-sqs-page-sold, P-sqs-page-gone].
- **Don't use `?format=json`.** It works (variant `qtyInStock` and `unlimited`) [P-sqs-item-json-sold], but Squarespace says the JSON "is not static and should not be used as an alternative to our APIs" ([Squarespace developers](https://developers.squarespace.com/view-json-data)). The probed site's robots.txt also disallows `/*?format=json` [P-robots savvy-studio]. That is probably the platform default, but I checked only one site.
- **Official API:** the Commerce Inventory API needs the merchant's OAuth ([Squarespace Inventory API](https://developers.squarespace.com/commerce-apis/inventory-overview)), so it's v2 at best.

### Wix Stores
- **URL shape:** `/product-page/<slug>` by default. Owners can remove the prefix ([Wix help](https://support.wix.com/en/article/seo-for-your-wix-stores-product-pages)). Detect via `parastorage.com` or `wixstatic`.
- Wix generates Product markup automatically ([Wix help: default SEO settings](https://support.wix.com/en/article/default-seo-settings-for-products-in-wix-stores)). Live: JSON-LD InStock on 3 of 3, removed 404 [P-wix-*]. The inline store data also carries `"inventory":{"status":"in_stock"}`.
- **Unverified:** I didn't observe a sold-out Wix page. Add one to the accuracy harness.

### BigCommerce
- **URL shape:** a root-level slug, `/<product-slug>/`. Detect via `cdn11.bigcommerce.com` in the HTML.
- **Signals:** no Product JSON-LD on 2 of 2 Saddleback Leather pages, but the inline `var BCData = {"product_attributes":{..."instock":true,"purchasable":true,...}}` and `og:availability=instock` were both present. A removed product returned 404 [P-bc-page-*, P-bc-gone].
- **Recommendation:** treat `BCData.product_attributes.instock`/`purchasable` as tier 1 (inline platform state). This is undocumented, and theme dependence is unverified. The Storefront GraphQL API needs a storefront token. Skip it.

### Big Cartel
- **v0 public API:** `https://api.bigcartel.com/<subdomain>/products.json` needs no auth and is "deprecated, meaning its current functionality is stable but unchangeable" ([Big Cartel API v0](https://developers.bigcartel.com/api/v0)). It answered [P-bc-store-json-claycanoe-api].
- **Storefront endpoints:** `/products.js` and `/product/<permalink>.js` also answered, with `status: "sold-out"` and `options[].sold_out: true` [P-bc-store-js-claycanoe, P-bcart-prod-js-sold]. These aren't documented. Other status values (`active`, and possibly `coming-soon`) are unverified.
- **Page and removal:** the product page JSON-LD said OutOfStock. A removed permalink redirected to the store home page with 200 [P-bcart-page-sold, P-bcart-page-gone]. Classify a redirect from `/product/...` to `/` as moved.

### Etsy
- **Pages:** 403 behind DataDome for an honest UA, consistent with spec §16.1 [P-etsy-*].
- **API:** Open API v3. Listing states are `active`, `sold_out` ("no longer has any available quantity"), `expired`, `inactive` and `draft` ([Etsy definitions](https://developer.etsy.com/documentation/essentials/definitions/)). Every request needs `x-api-key` as `keystring:shared_secret` ([Etsy listings tutorial](https://developer.etsy.com/documentation/tutorials/listings)).
- **Rate limits:** per-key QPS and QPD with a sliding window ([Etsy rate limits](https://developers.etsy.com/documentation/essentials/rate-limits)).
- **Unverified:** whether `GET /v3/application/listings/{listing_id}` returns non-active listings with only an API key. Test it as soon as a key exists.
- **Terms:** an app must be approved, and personal and commercial use are distinguished ([Etsy API terms](https://www.etsy.com/legal/api), summarised via search; the page returned 403 to WebFetch). Developers report slow approvals, especially for commercial use ([GitHub discussion](https://github.com/etsy/open-api/discussions/1060)). Unverified: whether checking other sellers' public listings for their promoter fits the approved uses.
- **Action:** apply for a key now. If it isn't approved by Nov 9, Etsy is Can't check.

### Amazon
- **API:** PA-API 5 "has been deprecated and is being replaced by the Creators API" ([Amazon](https://affiliate-program.amazon.com/creatorsapi/docs/en-us/paapiv5-deprecation)). Third parties cite April 30 or May 15, 2026 as the shutdown ([dev.to](https://dev.to/th3nate/amazon-pa-api-v5-is-shutting-down-april-30-2026-here-is-what-changes-at-the-auth-layer-22ek)).
- **Eligibility:** the Creators API needs an approved account and 10 qualifying sales in 30 days, and only the primary Associates account owner can register ([Creators API registration](https://affiliate-program.amazon.com/creatorsapi/docs/en-us/onboarding/register-for-creators-api), quoted via search). Lastcall can't qualify.
- **Pages:**
  - `/dp/B0BSHF7WHW` returned 200 with "Currently unavailable. We don't know when or if this item will be back in stock." and no JSON-LD [P-shopify-amazon-dp].
  - An invalid ASIN returned 404 [P-amazon-gone].
  - `/dp/B000000000` returned 200 for an unrelated product (Takis) [P-amazon-bogus]. A 200 doesn't prove the linked item exists.
  - robots.txt allows `/dp/<ASIN>` for `*` but disallows `/dp/product-availability/` and the AI bots [P-robots amazon].
- **Terms:** Amazon's Conditions of Use exclude "data mining, robots, or similar data gathering and extraction tools" from the site licence ([Amazon Conditions of Use](https://www.amazon.com/gp/help/customer/display.html?nodeId=508088); the fetch returned 503, so this is quoted from memory and is unverified this session).
- **Recommendation:** **Can't check** by default. Expanding `amzn.to` short links is fine. If the owner allows a tier-3 check, use 404 only and never parse text.

### eBay
- **Pages:** 403 "Error Page | eBay" on item pages and the homepage [P-ebay-*].
- **API:** the Browse API needs an application access token (client credentials) ([eBay getItem](https://www.developer.ebay.com/api-docs/buy/browse/resources/item/methods/getItem)). Production Buy API access needs an eBay Partner Network application and a review "based on the proposed business model" ([eBay Buy requirements](https://www.developer.ebay.com/api-docs/buy/buy-requirements.html)).
- **Signals:** OUT_OF_STOCK means supply is zero, and `itemEndDate` must be checked ([AvailabilityStatusEnum](https://www.developer.ebay.com/api-docs/buy/browse/types/gct:AvailabilityStatusEnum), [EstimatedAvailability](https://www.developer.ebay.com/api-docs/buy/browse/types/gct:EstimatedAvailability)). Ended items probably return 404 errorId 11001 or 11003 (forum reports only, unverified) ([eBay community](https://community.ebay.com/t5/RESTful-Buy-APIs-Browse/Getitem-returns-Error-quot-The-specified-item-Id-was-not-found/m-p/34729090/highlight/true)).
- **Terms:** the User Agreement bans robots and scrapers "except with the prior express permission of eBay" ([eBay UK UA](https://www.ebay.co.uk/help/policies/member-behavior-policies/user-agreement?id=4259); [The Register, Jan 2026](https://www.theregister.com/2026/01/22/ebay_updates_legalese_to_ban/)).
- **Recommendation:** **Can't check** for the contest, API in v2.

### Gumroad
- **URL shape and signals:** `<user>.gumroad.com/l/<permalink>`. JSON-LD Product/Offer is present. The probed product showed `LimitedAvailability` (quantity-limited, with `quantity_remaining: 10` in the JSON), which already maps to available. A removed product returned 404 [P-gumroad-*].
- **Public JSON:** `/l/<permalink>.json` returned `is_published`, `is_sales_limited` and `quantity_remaining` [P-gumroad-json]. It's undocumented. The official API is OAuth for the seller's own products ([Gumroad API](https://gumroad.com/api)), so it's v2.
- **Unverified:** the JSON-LD value for a sold-out product (probably OutOfStock).

### Lemon Squeezy
- **URL shape:** checkout links are `https://[STORE].lemonsqueezy.com/checkout/buy/[VARIANT_ID]` ([Lemon Squeezy docs](https://docs.lemonsqueezy.com/help/checkout/prefilled-checkout-fields)). `/buy/<uuid>` also appears in the wild ([Nuxt Scripts example](https://scripts.nuxt.com/scripts/lemon-squeezy)).
- **Signal:** a fake variant UUID returned 404 [P-lemon-gone]. The REST API needs the merchant's API key ([Lemon Squeezy API](https://docs.lemonsqueezy.com/guides/developer-guide/taking-payments)), so v2. Tier 3 only for now.

### Ecwid and Square Online (not probed)
- **Ecwid** says it adds Schema.org JSON-LD and microdata automatically on Instant Site, and serves search engines a "static HTML copy" ([Ecwid help](https://support.ecwid.com/hc/en-us/articles/207100509)). That suggests an honest non-search UA may get the JS shell instead. Unverified.
- **Square Online:** no primary source found and no live probe. Unverified.

### Payhip, Ko-fi, Stan Store, Redbubble, Depop, Walmart
- **Payhip** `payhip.com/b/<code>`: 403 Cloudflare "Attention Required" [P-payhip-in].
- **Ko-fi** `ko-fi.com/<user>`: 403 "Just a moment..." [P-kofi-shop].
- **Redbubble:** 403 "Just a moment..." [P-redbubble-home].
- **Depop:** 403 "Forbidden" [P-depop-*].
- **Walmart:** 412 with a PerimeterX block payload (`/px/.../captcha`) [P-walmart-*]. Walmart has an affiliate API on walmart.io, but I found no primary doc for its access rules (only a [CRAN wrapper README](https://cloud.r-project.org/web/packages/walmartAPI/readme/README.html)). Unverified, v2.
- **Stan Store:** the page is a 2.9 KB SPA shell, so a 200 says nothing [P-stan-home].
- **All of the above: Can't check.**

### Vinted and Poshmark
- **Vinted** item: 200 with Product/Offer JSON-LD InStock; a removed item returned 404 [P-vinted-*]. robots.txt allows `/` for `*` and only disallows `/items` for one ad bot (grapeshot) [P-robots vinted].
- **Poshmark** listing: 200 with JSON-LD InStock and `og` availability; a removed listing returned 404 [P-posh-*]. robots.txt disallows `/listings` (plural) and listing actions (`/listing/*/buy`), not `/listing/<id>` [P-robots poshmark].
- **Unverified:** the sold-item JSON-LD value on both. The Poshmark sold-list request timed out. Each site's ToS on automated access wasn't checked.

### Spring, Fourthwall
- **Spring:** `www.spri.ng` titled "Spring is moving to Amaze Commerce" [P-spring-home]. The platform is in flux, so v2.
- **Fourthwall:** a removed product returned 404 [P-fw-gone]. No product page was found to test JSON-LD.

### Facebook and Instagram shop links
- Meta moved Shops to website checkout in 2025 (secondary sources: [Shopifreaks](https://www.shopifreaks.com/meta-ditches-onsite-checkout-on-facebook-and-instagram/), [BigCommerce blog](https://www.bigcommerce.com/blog/updates-to-meta-shops-checkout-for-bigcommerce/)), so buyers now land on the merchant's own product page.
- A fake `facebook.com/commerce/products/<id>` and a fake `instagram.com/p/<code>` both returned 200 generic shells [P-fb-commerce, P-ig-shop]. **Can't check.** The sibling events report notes Facebook's robots.txt disallows generic bots.

## How often these are linked

There's no good evidence on how often social posts link to each platform. I found no Buffer blog post, case study or dataset that breaks scheduled-post links down by store platform. Store-platform share is the best proxy available:

- **HTTP Archive Web Almanac 2025** ([ecommerce chapter](https://almanac.httparchive.org/en/2025/ecommerce)):
  - About 19.9% of desktop sites and 19.2% of mobile sites are ecommerce.
  - Share of ecommerce sites, desktop / mobile: WooCommerce 35.4% / 44.4%, Shopify 21.5% / 25.3%, Squarespace Commerce 9.1% / 9.9%, Wix 7.8% / 11.1%, PrestaShop 3.2% / 3.7%, BigCommerce 0.8% on desktop. Square Online is 0.9% on mobile.
  - Ecwid and Big Cartel aren't in the top 10.
- **Marketplaces and creator platforms:** Etsy, Amazon, eBay, Gumroad and the rest don't show up in platform-share data, because sellers link to marketplace URLs rather than running their own sites. I found no reliable data on how often they're linked. Treat their priority as a judgement call: Etsy and Amazon are probably the most-linked marketplaces from small-business and creator posts (unverified).

## Recommended priority

1. **MVP (Nov 7):**
   - Shopify `.js`, plus `/variants/<id>.js` for `?variant=` and `/cart/` permalinks.
   - The generic JSON-LD checker, **extended to read microdata `itemprop="availability"`**. This covers Squarespace, Wix, Big Cartel, Gumroad, Vinted and Poshmark.
   - Tier 3 with a "redirect from a product path to the site root = moved" rule (Big Cartel).
   - A **Can't-check host list**: Etsy (until an API key exists), eBay, Walmart, Depop, Payhip, Ko-fi, Redbubble, Stan, Facebook, Instagram, and Amazon pending the policy decision.
2. **Final (Nov 11):** the WooCommerce Store API (slug fallback and variation filtering), a BigCommerce `BCData` parser, and Big Cartel `/product/<permalink>.js`.
3. **Stretch:** Etsy Open API v3 if a key is approved, Gumroad `.json`, an Ecwid and Square Online probe pass.
4. **v2:** the eBay Browse API (EPN), Walmart affiliate, Amazon Creators API, Squarespace, Lemon Squeezy and Gumroad merchant-OAuth APIs.

## Live-probe table

Date for all rows: 2026-10-28 (UTC 11:46–12:50). "JSON-LD" = `availability` values found inside `application/ld+json`; "-" = none. "Challenge" = a bot wall or captcha marker on a non-200 or tiny response.

| Label | URL | Status | Final URL | JSON-LD availability | Challenge |
|---|---|---|---|---|---|
| shopify-js-in | www.tentree.com/products/slogan-peak-hat-deep-olive-i-like-your-dog.js | 200 | same | n/a (JSON `available: true`) | none |
| shopify-variant-js | www.tentree.com/variants/44904928411834.js | 200 | same | n/a (JSON `available: true`) | none |
| woo-list-cipher | cipherskincare.com/wp-json/wc/store/v1/products?per_page=3 | 403 | same | - | WAF 403 |
| woo-list-burrow | burrowpress.com/wp-json/wc/store/v1/products?per_page=3 | 200 | same | n/a (`is_in_stock`) | none |
| woo-list-mandarin | www.mandarinstone.com/wp-json/wc/store/v1/products?per_page=3 | 200 | same | n/a | none |
| woo-list-wildsouls | wildsouls.gr/wp-json/wc/store/v1/products?per_page=3 | 403 | same | - | Cloudflare "Just a moment" |
| woo-slug-mandarin | www.mandarinstone.com/wp-json/wc/store/v1/products?slug=nomade-porcelain | 200 | same | n/a (`is_in_stock: false`, + variation row) | none |
| woo-oos-burrow | burrowpress.com/wp-json/wc/store/v1/products?stock_status=outofstock&per_page=3 | 200 | same | n/a (3 OOS) | none |
| woo-slug-burrow-gone | burrowpress.com/wp-json/wc/store/v1/products?slug=this-product-does-not-exist-xyz | 200 | same | n/a (`[]`) | none |
| woo-page-mandarin-oos | www.mandarinstone.com/product/nomade-porcelain/ | 200 | same | - (microdata OutOfStock) | none |
| woo-page-burrow-in | burrowpress.com/creatures | 200 | burrowpress.com/creatures/ | - | none |
| woo-page-mandarin-gone | www.mandarinstone.com/product/this-product-does-not-exist-xyz/ | 404 | same | - | none |
| sqs-shop-savvy | savvy-studio.net/shop?format=json | 200 | same | n/a (`qtyInStock`) | none |
| sqs-item-json-sold | savvy-studio.net/shop/p/stationery-cards?format=json | 200 | same | n/a (`qtyInStock: 0`) | none |
| sqs-page-in | savvy-studio.net/shop/p/stationery-set | 200 | same | InStock | none |
| sqs-page-sold | savvy-studio.net/shop/p/stationery-cards | 200 | same | OutOfStock | none |
| sqs-page-gone | savvy-studio.net/shop/p/this-product-does-not-exist-xyz | 404 | same | - | none |
| sqs-shop-json-washi | www.washiarts.com/shop?format=json | 200 | same | n/a (index, 0 items) | none |
| sqs-shop-json-grayson | graysonwhiteceramics.squarespace.com/shop?format=json | 404 | same | - | none |
| sqs-shop-badger | badgercustomgrips.com/shop?format=json | 200 | same | n/a (HTML, not JSON) | none |
| wix-page-1 | www.vivietmargot.com/product-page/le-sac-de-jeanne | 200 | same | InStock | none |
| wix-page-2 | www.blacksheepbikes.com/product-page/flatter-bar | 200 | same | InStock | none |
| wix-page-3 | www.blacksheepbikes.com/product-page/klunker-bar-with-moto-pad | 200 | same | InStock | none |
| wix-gone | www.vivietmargot.com/product-page/this-product-does-not-exist-xyz | 404 | same | - | none |
| bc-page-1 | saddlebackleather.com/deep-pocket-leather-duffle/ | 200 | same | - (BCData `instock: true`; og instock) | none |
| bc-page-2 | saddlebackleather.com/everyday-purse/ | 200 | same | - (og instock) | none |
| bc-gone | saddlebackleather.com/this-product-does-not-exist-xyz/ | 404 | same | - | none |
| bc-store-js-claycanoe | claycanoe.bigcartel.com/products.js | 200 | same | n/a (33 × `sold-out`) | none |
| bc-store-json-claycanoe-api | api.bigcartel.com/claycanoe/products.json | 200 | same | n/a | none |
| bcart-prod-js-sold | claycanoe.bigcartel.com/product/tiki.js | 200 | same | n/a (`status: sold-out`) | none |
| bcart-page-sold | claycanoe.bigcartel.com/product/tiki | 200 | same | OutOfStock | none |
| bcart-page-gone | claycanoe.bigcartel.com/product/this-product-does-not-exist-xyz | 200 | claycanoe.bigcartel.com/ | - | none |
| gumroad-in | nikoletadesign.gumroad.com/l/jade-biju-jewelry | 200 | same | LimitedAvailability | none |
| gumroad-json | nikoletadesign.gumroad.com/l/jade-biju-jewelry.json | 200 | same | n/a (`quantity_remaining: 10`) | none |
| gumroad-gone | nikoletadesign.gumroad.com/l/zzzz-does-not-exist-xyz | 404 | same | - | none |
| lemon-store | harlantest.lemonsqueezy.com/ | 404 | same | - | none |
| lemon-gone | harlantest.lemonsqueezy.com/checkout/buy/00000000-0000-0000-0000-000000000000 | 404 | same | - | none |
| payhip-in | payhip.com/b/JASlw | 403 | same | - | Cloudflare "Attention Required" |
| kofi-shop | ko-fi.com/gabmadrid | 403 | same | - | Cloudflare "Just a moment" |
| stan-home | stan.store/ | 200 | same | - (2.9 KB SPA shell) | none |
| etsy-home | www.etsy.com/ | 403 | same | - | DataDome |
| etsy-item | www.etsy.com/listing/1000000000/test | 403 | same | - | DataDome |
| ebay-home | www.ebay.com/ | 403 | same | - | 403 "Error Page" |
| ebay-item | www.ebay.com/itm/116000000000 | 403 | same | - | 403 "Error Page" |
| shopify-amazon-dp | www.amazon.com/dp/B0BSHF7WHW | 200 | same | - (text "Currently unavailable") | none |
| amazon-item | www.amazon.com/dp/B07984JN3L | 200 | same | - | none |
| amazon-bogus | www.amazon.com/dp/B000000000 | 200 | same | - (unrelated product page) | none |
| amazon-gone | www.amazon.com/dp/B0ZZZZZZZZ | 404 | same | - | none (plain 404 page) |
| walmart-home | www.walmart.com/ | 200 | same | - | none |
| walmart-item | www.walmart.com/ip/Apple-AirPods-4/11381374703 | 412 | same | - | PerimeterX |
| walmart-gone | www.walmart.com/ip/zzzz/1 | 412 | same | - | PerimeterX |
| depop-home | www.depop.com/ | 403 | same | - | 403 "Forbidden - Depop" |
| depop-item | www.depop.com/products/test-item-xyz/ | 403 | same | - | 403 |
| vinted-home | www.vinted.com/ | 200 | same | - | none |
| vinted-item | www.vinted.com/items/10568720620-aerie-sweatshirt | 200 | same | InStock | none |
| vinted-gone | www.vinted.com/items/1-zzzz | 404 | same | - | none |
| poshmark-home | poshmark.com/ | 200 | same | - | none |
| posh-item | poshmark.com/listing/Banana-souffl-moisture-cream-6082f7d5633cfca3602fde72 | 200 | same | InStock | none |
| posh-gone | poshmark.com/listing/zzzz-000000000000000000000000 | 404 | same | - | none |
| posh-soldlist | poshmark.com/brand/Glow_Recipe?availability=sold_out | 000 | — | - | timeout |
| redbubble-home | www.redbubble.com/ | 403 | same | - | Cloudflare "Just a moment" |
| spring-home | www.spri.ng/ | 200 | same | - ("moving to Amaze Commerce") | none |
| fourthwall-home | fourthwall.com/ | 200 | same | - | none |
| fw-gone | shop.fourthwall.com/products/zzzz-does-not-exist-xyz | 404 | same | - | none |
| fb-commerce | www.facebook.com/commerce/products/1234567890123456/ | 200 | same | - (generic shell, fake ID) | none |
| ig-shop | www.instagram.com/p/C0000000000/ | 200 | same | - (generic shell, fake ID) | none |
| robots | amazon, vinted, poshmark, gumroad, bigcartel, savvy-studio, tentree `/robots.txt` | 200 | same | n/a | none |

Platform-detection requests on homepages (soilboy, ocelot, vivietmargot, blacksheepbikes, shop.aclu.org [403 Cloudflare], beercartel, saddlebackleather, barrondesigns) aren't listed individually.

## Open questions

1. **Amazon policy.** Fetching Amazon product pages works technically, but the Conditions of Use bar robots. Is Amazon Can't check by policy (recommended), tier-3 404-only, or something else? This needs the owner's decision and maybe an ADR.
2. **Etsy key.** Apply today. Does Etsy approve a "check public listings for the promoter" use, and does `getListing` return `sold_out` and `expired` listings with only an API key? Approval time is unknown.
3. **robots.txt policy.** The spec's fetch etiquette (§11) says nothing about robots.txt. Should Lastcall honour it for user-supplied single URLs? It matters for Squarespace `?format=json` (avoid it either way) and Facebook.
4. **Microdata in tier 2.** Spec §7 says "schema.org structured data" but its evidence counts only JSON-LD. Confirm microdata `itemprop="availability"` is in scope, and fix the §16.1 WooCommerce JSON-LD claim.
5. **Undocumented JSON endpoints** (Shopify `/variants/<id>.js`, Big Cartel `/product/<p>.js`, Gumroad `/l/<p>.json`, BigCommerce `BCData`). Are they acceptable as tier 1? They're public and read-only, but can change without notice, so they need contract tests with recorded fixtures.
6. **Sold-out values not observed live:** Wix, BigCommerce, Gumroad, Vinted, Poshmark. Add one of each to the accuracy harness.
7. **Not probed:** Ecwid, Square Online, Fourthwall product pages, and redirects from short links (`amzn.to`, `etsy.me`, `ebay.us`).
8. **Marketplace terms not checked** for Vinted, Poshmark and Gumroad.
