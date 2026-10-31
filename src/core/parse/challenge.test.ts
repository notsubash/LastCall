import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isChallenge } from './challenge';

const fixture = (path: string): { status: number; contentType: string; body: string } =>
  JSON.parse(readFileSync(new URL(`../../../test/fixtures/checkers/${path}.json`, import.meta.url), 'utf8'));

describe('isChallenge', () => {
  it('Etsy 403 HTML → blocked', () => {
    const f = fixture('http/etsy-403');
    expect(isChallenge(f.status, f.contentType, f.body)).toBe(true);
  });

  it('a 403 JSON body is not a challenge page', () => {
    expect(isChallenge(403, 'application/json', '{"error":"forbidden"}')).toBe(false);
  });

  it.each([
    ['cf-chl marker', '<html><script>window._cf_chl_opt={}</script><div id="cf-chl-widget"></div></html>'],
    ['Cloudflare title', '<html><head><title>Just a moment...</title></head></html>'],
    ['PerimeterX', '<div id="px-captcha"></div>'],
    ['DataDome', '<script src="https://ct.captcha-delivery.com/c.js"></script>'],
    ['Akamai title', '<html><head><title>Access Denied</title></head></html>'],
    ['Incapsula resource', '<script src="/_Incapsula_Resource?SWJIYLWA=719d"></script>'],
    ['Incapsula incident', '<p>Request unsuccessful. Incapsula incident ID: 123</p>'],
    ['AWS WAF', '<script src="https://x.token.awswaf.com/challenge.js"></script>'],
    ['Sucuri', '<title>Sucuri WebSite Firewall - Access Denied</title>'],
  ])('a 200 with the %s → blocked', (_name, body) => {
    expect(isChallenge(200, 'text/html', body)).toBe(true);
  });

  it.each(['jsonld/productgroup-mixed', 'jsonld/eventbrite', 'jsonld/lever-open', 'hints/meta-oos-feed-instock'])(
    'a normal real page (%s) is not blocked',
    (path) => {
      const f = fixture(path);
      expect(isChallenge(f.status, f.contentType, f.body)).toBe(false);
    },
  );

  it("Cloudflare's script on a normal page and a reCAPTCHA form are not a challenge", () => {
    const body = '<script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script><div class="g-recaptcha"></div>';
    expect(isChallenge(200, 'text/html', body)).toBe(false);
  });
});
