// Bot walls (FR-D3): a blocked fetch is `none` / "blocked", so Can't check. Never solved or retried with another UA.
// Markers are ones only a challenge page carries: Cloudflare's `challenge-platform` script and reCAPTCHA forms
// also appear on ordinary pages.

const MARKERS =
  /_cf_chl_opt|cf-chl-|px-captcha|captcha-delivery\.com|_Incapsula_Resource|Incapsula incident ID|awswaf\.com|Sucuri WebSite Firewall/i;
const TITLES = /<title>\s*(Just a moment\.\.\.|Attention Required|Access Denied)/i;

export function isChallenge(status: number, contentType: string, body: string): boolean {
  if ((status === 401 || status === 403) && contentType.includes('text/html')) return true;
  return MARKERS.test(body) || TITLES.test(body);
}
