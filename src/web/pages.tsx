import type { Child } from 'hono/jsx';
import { raw } from 'hono/html';
import { EmptyArt, LeaveArt } from './art';
import { Icon, type IconName } from './icons';
import { LIVE_SCRIPT } from './live';
import { STYLE } from './style';

/** The signed-in pages, for the masthead's current marker. */
export type NavKey = 'timeline' | 'try' | 'insights' | 'activity' | 'settings' | 'operator' | 'docs' | 'info';
/**
 * How a public page (docs, privacy, terms) is framed: signed in, inside the app's rail (`docs` lights its Docs link,
 * `info` lights nothing), so leaving the app for a help page never swaps the whole frame; signed out, the masthead.
 */
export type Shell = { nav?: NavKey; email?: string };

/** The rail's places, each with the letter that follows `g` to reach it (UI_SCRIPT), if it has one. */
const NAV: [NavKey, string, string, IconName, string?][] = [
  ['timeline', '/', 'Timeline', 'calendar-dots', 'T'],
  ['try', '/try', 'Try it', 'flask', 'P'],
  ['insights', '/insights', 'Insights', 'chart-bar', 'I'],
  ['activity', '/activity', 'Activity', 'pulse', 'A'],
  ['settings', '/settings', 'Settings', 'gear-six', 'S'],
];

/** Keys drawn as keycaps: a sequence joined by "then", a pair by "/". */
function Caps({ keys, join }: { keys: string[]; join?: 'then' | '/' }) {
  return (
    <>
      {keys.map((key, i) => (
        <>
          {i > 0 && join && <span class="keys-join">{join}</span>}
          <kbd class="cap">{key}</kbd>
        </>
      ))}
    </>
  );
}

/** The logo mark (docs/brand): the stack in the text colour, the lifted square in pink. */
export function Mark() {
  return (
    <svg class="logo" viewBox="0 0 96 96" aria-hidden="true">
      <rect x="20" y="22" width="24" height="24" rx="6" fill="currentColor" />
      <rect x="20" y="50" width="24" height="24" rx="6" fill="currentColor" />
      <rect x="48" y="50" width="24" height="24" rx="6" fill="currentColor" />
      <rect class="gap" x="49.5" y="23.5" width="21" height="21" rx="5" fill="none" stroke-width="3" stroke-dasharray="5 4" />
      <g transform="rotate(12 68 22)">
        <rect class="lift" x="56" y="10" width="24" height="24" rx="6" />
      </g>
    </svg>
  );
}

/** The favicon (docs/brand/lastcall-favicon.svg): no dashed gap, the pink square nearer its slot, cropped tight, so
 * the mark fills the tab. It follows the system's light or dark mode. */
const FAVICON = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="18.6 13.4 61 61"><style>.s{fill:#0a0a0a}@media(prefers-color-scheme:dark){.s{fill:#fafafa}}</style><rect class="s" x="20" y="22" width="24" height="24" rx="6"/><rect class="s" x="20" y="50" width="24" height="24" rx="6"/><rect class="s" x="48" y="50" width="24" height="24" rx="6"/><rect x="52" y="16" width="24" height="24" rx="6" fill="#ff2e93" transform="rotate(12 64 28)"/></svg>',
)}`;

/** The rail's state, kept in a cookie and stamped on <html> as data-rail="collapsed" by app.tsx, so it never flashes. */
export const RAIL_COOKIE = 'lc_rail';
/** The Timeline's view (list or calendar), remembered once picked; app.tsx owns it. */
export const VIEW_COOKIE = 'lc_view';

/**
 * One tooltip for the whole app: any element with `data-tip` (and an optional second line, `data-tip-sub`) shows it on
 * hover or keyboard focus, above the element, kept inside the viewport. Decorative: what it says is also in the
 * element's own words or screen-reader text.
 */
export const UI_SCRIPT = `(() => {
  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.setAttribute('aria-hidden', 'true');
  document.body.append(tip);
  let on = null, timer = 0;
  const show = (el) => {
    on = el;
    const title = Object.assign(document.createElement('b'), { textContent: el.dataset.tip });
    // A control with a shortcut shows its keys beside its name, unless shortcuts are turned off
    if (el.dataset.tipKeys && !('keysOff' in document.documentElement.dataset)) {
      const keys = Object.assign(document.createElement('span'), { className: 'tip-keys' });
      el.dataset.tipKeys.split(' ').forEach((key) => keys.append(Object.assign(document.createElement('kbd'), { className: 'cap', textContent: key })));
      const head = Object.assign(document.createElement('span'), { className: 'tip-head' });
      head.append(title, keys);
      tip.replaceChildren(head);
    } else tip.replaceChildren(title);
    if (el.dataset.tipSub) tip.append(Object.assign(document.createElement('span'), { textContent: el.dataset.tipSub }));
    tip.dataset.show = '';
    const r = el.getBoundingClientRect(), t = tip.getBoundingClientRect();
    tip.dataset.side = el.dataset.tipSide || 'top';
    if (el.dataset.tipSide === 'right') {
      tip.style.left = r.right + 12 + 'px';
      tip.style.top = r.top + r.height / 2 - t.height / 2 + 'px';
      return;
    }
    const below = r.top - t.height - 10 < 4;
    if (below) tip.dataset.below = ''; else delete tip.dataset.below;
    tip.style.left = Math.max(8, Math.min(innerWidth - t.width - 8, r.left + r.width / 2 - t.width / 2)) + 'px';
    tip.style.top = (below ? r.bottom + 10 : r.top - t.height - 10) + 'px';
  };
  const hide = () => { clearTimeout(timer); on = null; delete tip.dataset.show; };
  // The rail's own places only need a tip while it is folded to icons
  const find = (e) => {
    const el = e.target.closest?.('[data-tip]');
    return el?.classList.contains('has-rail-tip') && document.documentElement.dataset.rail !== 'collapsed' ? null : el;
  };
  document.addEventListener('pointerover', (e) => { const el = find(e); if (el === on) return; hide(); if (el) timer = setTimeout(() => show(el), 280); });
  document.addEventListener('focusin', (e) => { const el = find(e); hide(); if (el && el.matches(':focus-visible')) show(el); });
  document.addEventListener('focusout', hide);
  addEventListener('scroll', hide, { passive: true, capture: true });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  // The rail folds to icons and back, at once, and remembers it for a year
  document.querySelector('.rail-toggle button')?.setAttribute('aria-expanded', String(document.documentElement.dataset.rail !== 'collapsed'));
  document.querySelector('.rail-toggle')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const html = document.documentElement, folded = html.dataset.rail !== 'collapsed';
    if (folded) html.dataset.rail = 'collapsed'; else delete html.dataset.rail;
    document.cookie = '${'lc_rail'}=' + (folded ? 'collapsed' : '') + '; path=/; SameSite=Lax; Secure; max-age=' + (folded ? 31536000 : 0);
    e.target.querySelector('button').setAttribute('aria-expanded', String(!folded));
  });
  // The theme switches in place and remembers it for a year. No reload, so the page keeps its view, its scroll, an
  // open drawer and a practice run half done. The masthead hides the button you pressed, so focus moves to its twin.
  document.querySelectorAll('form[action="/theme"]').forEach((form) => form.addEventListener('submit', (e) => {
    const value = e.submitter?.value;
    if (value !== 'light' && value !== 'dark') return;
    e.preventDefault();
    const html = document.documentElement;
    if (value === 'light') html.dataset.theme = 'light'; else delete html.dataset.theme;
    document.cookie = '${'lc_theme'}=' + (value === 'light' ? 'light' : '') + '; path=/; SameSite=Lax; Secure; max-age=' + (value === 'light' ? 31536000 : 0);
    if (form.classList.contains('theme-switch')) form.querySelector('button:not([value="' + value + '"])')?.focus();
  }));
  // A message that came from the URL (?notice=held, ?saved=…) shows once: the address drops it, so a reload, a theme
  // switch or a bookmark doesn't bring it back
  {
    const u = new URL(location.href);
    const once = ['notice', 'n', 'saved', 'alerts', 'to', 'signed_out'].filter((k) => u.searchParams.has(k));
    if (once.length) { once.forEach((k) => u.searchParams.delete(k)); history.replaceState(history.state, '', u.pathname + u.search + u.hash); }
  }
  // A toast closes in place, so the page keeps its scroll; without script its close link reloads the page
  document.querySelectorAll('.notice-toast .notice-close').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); a.closest('.notice').remove(); }));
  // Forms check themselves in Lastcall's words, under the field, instead of the browser's bubble: the field is marked
  // invalid (and described by the message) for screen readers, focused, and cleared as you fix it. It runs before a
  // form's busy state, so a refused submit never looks like it's sending. Without script, the browser's check stands.
  document.querySelectorAll('form').forEach((form) => { if (form.querySelector('[required], input[type=url], input[type=email]')) form.noValidate = true; });
  const problemOf = (field) => {
    const v = field.validity;
    if (v.valid) return '';
    if (field.dataset.error) return field.dataset.error;
    if (v.valueMissing) return field.type === 'radio' || field.type === 'checkbox' ? 'Choose one.' : 'Fill this in.';
    if (v.typeMismatch && field.type === 'url') return 'Paste a full link, starting with https://.';
    return 'Check this.';
  };
  const mark = (field, text) => {
    const id = 'err-' + (field.id || field.name);
    let msg = document.getElementById(id);
    if (!text) {
      msg?.remove();
      field.removeAttribute('aria-invalid');
      field.setAttribute('aria-describedby', (field.getAttribute('aria-describedby') || '').replace(id, '').trim());
      return;
    }
    if (!msg) {
      msg = Object.assign(document.createElement('p'), { id, className: 'field-error' });
      (field.closest('.alerts-input, .swap-row') || field).after(msg);
    }
    msg.textContent = text;
    field.setAttribute('aria-invalid', 'true');
    const described = (field.getAttribute('aria-describedby') || '').split(' ').filter(Boolean);
    if (!described.includes(id)) field.setAttribute('aria-describedby', [...described, id].join(' '));
  };
  document.addEventListener('submit', (e) => {
    const form = e.target;
    if (!form.noValidate) return;
    const bad = [...form.elements].filter((el) => el.willValidate && !el.checkValidity());
    if (!bad.length) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    bad.forEach((el) => mark(el, problemOf(el)));
    bad[0].focus();
  }, true);
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el.getAttribute?.('aria-invalid') === 'true' && el.checkValidity()) mark(el, '');
  });
  // On a phone a table's rows stack, so each cell carries its column's name (css/base.ts)
  document.querySelectorAll('table').forEach((table) => {
    const names = [...table.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    table.querySelectorAll('tbody tr').forEach((tr) => [...tr.children].forEach((td, i) => { if (names[i]) td.dataset.label = names[i]; }));
  });
  // A box that turns something off (data-disables) disables what it turns off as it is ticked, not only after a save
  document.addEventListener('change', (e) => {
    const target = e.target.dataset?.disables && document.getElementById(e.target.dataset.disables);
    if (target) target.disabled = e.target.checked;
  });
  // A switch for a whole group (data-all) ticks or clears every box in it (data-in); the boxes keep it in step, part-ticked when only some are on
  const allOf = (group) => document.querySelector('[data-all="' + group + '"]');
  const syncAll = (group) => {
    const all = allOf(group), boxes = [...document.querySelectorAll('[data-in="' + group + '"]')];
    if (!all || !boxes.length) return;
    all.checked = boxes.every((box) => box.checked);
    all.indeterminate = !all.checked && boxes.some((box) => box.checked);
  };
  document.addEventListener('change', (e) => {
    const { all, in: group } = e.target.dataset || {};
    if (all) document.querySelectorAll('[data-in="' + all + '"]').forEach((box) => { box.checked = e.target.checked; });
    if (group) syncAll(group);
  });
  document.querySelectorAll('[data-all]').forEach((all) => syncAll(all.dataset.all));
  // A switch that reloads the page (List / Calendar, a filter) keeps your place: the switch lands where it was on
  // screen, instead of the page jumping back to the top.
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('[data-keep-place] a[href^="/"]');
    if (!a) return;
    const top = a.closest('[data-keep-place]').getBoundingClientRect().top;
    try { sessionStorage.setItem('lc-place', JSON.stringify({ to: a.pathname + a.search, id: a.closest('[data-keep-place]').dataset.keepPlace, top })); } catch {}
  });
  try {
    const place = JSON.parse(sessionStorage.getItem('lc-place') || 'null');
    sessionStorage.removeItem('lc-place');
    const el = place && place.to === location.pathname + location.search && document.querySelector('[data-keep-place="' + place.id + '"]');
    if (el) scrollTo({ top: el.getBoundingClientRect().top + scrollY - place.top, behavior: 'instant' });
  } catch {}
  // A link marked data-swap replaces only that part of the page (the calendar's months): no reload, no jump, the
  // address bar follows, and the live updater is pointed at the new view. The next view is fetched as soon as the
  // link is hovered or focused, as a live reload (never a Buffer sync), so the press answers at once. Motion, as a
  // departures board: the old board steps away, the new one's rows flip in the way you went, and the title
  // ([data-swap-flip]) flips like a split-flap. Pressing again mid-way finishes the last change first. Reduced motion:
  // the same swap, still. Anything that fails falls back to following the link.
  /* 0ms old board drops out 100ms (fast first, so it never shares the screen) · 80ms new rows flip in, 20ms apart,
     240ms each · title: out 110ms, in 220ms */
  const SWAP = { leave: 100, start: 80, stagger: 20, cell: 240, flipOut: 110, flipIn: 220 };
  const OUT = 'cubic-bezier(0.32, 0.72, 0, 1)';
  const swapCache = new Map();
  const swapUrl = (href) => { const u = new URL(href, location.href); u.hash = ''; u.searchParams.set('live', '1'); return u.href; };
  const loadSwap = (href) => {
    const key = swapUrl(href);
    const hit = swapCache.get(key);
    if (hit && Date.now() - hit.at < 20000) return hit.text;
    const text = fetch(key).then((r) => { if (!r.ok) throw new Error(); return r.text(); });
    text.catch(() => swapCache.delete(key));
    swapCache.set(key, { at: Date.now(), text });
    return text;
  };
  const warm = (e) => { const a = e.target.closest?.('a[data-swap]'); if (a) loadSwap(a.href); };
  document.addEventListener('pointerover', warm);
  document.addEventListener('focusin', warm);
  let swapping = null;
  document.addEventListener('click', async (e) => {
    const a = e.target.closest?.('a[data-swap]');
    if (!a || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (!document.getElementById(a.dataset.swap)) return;
    e.preventDefault();
    try {
      const doc = new DOMParser().parseFromString(await loadSwap(a.href), 'text/html');
      const next = doc.getElementById(a.dataset.swap);
      if (!next) throw new Error();
      // The live updater compares what it fetches with what it drew: tell it this is drawn now
      document.dispatchEvent(new CustomEvent('lc-swapped', { detail: { id: a.dataset.swap, html: next.outerHTML } }));
      swapping?.finish();
      const current = document.getElementById(a.dataset.swap);
      const dir = a.dataset.dir === 'prev' ? -1 : 1;
      const focused = current.contains(document.activeElement);
      const oldTitleEl = current.querySelector('[data-swap-flip]');
      const titleBox = oldTitleEl?.getBoundingClientRect();
      const oldBoard = current.querySelector('[data-swap-cells]');
      const boardBox = oldBoard?.getBoundingClientRect();
      // A shorter month would pull the page up under you: the part keeps at least the height it had
      next.style.minHeight = Math.max(current.offsetHeight, parseFloat(current.style.minHeight) || 0) + 'px';
      next.classList.add('swap-quiet');
      current.replaceWith(next);
      history.pushState({ swapped: true }, '', a.href);
      const live = document.getElementById('live'), fresh = doc.getElementById('live');
      if (live && fresh) live.dataset.url = fresh.dataset.url;
      if (focused) (next.querySelector('a[data-dir="' + a.dataset.dir + '"]') || next.querySelector('[data-swap-flip]'))?.focus({ preventScroll: true });
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const anims = [];
      let ghost = null;
      if (oldBoard && boardBox) {
        // The old board leaves from where it was, over the new one, and never shares the screen for long
        const here = next.getBoundingClientRect();
        ghost = oldBoard;
        ghost.inert = true;
        ghost.setAttribute('aria-hidden', 'true');
        Object.assign(ghost.style, { position: 'absolute', left: boardBox.left - here.left + 'px', top: boardBox.top - here.top + 'px', width: boardBox.width + 'px', margin: '0', zIndex: '1', pointerEvents: 'none' });
        next.append(ghost);
        anims.push(ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: SWAP.leave, easing: 'cubic-bezier(0.2, 0, 0, 1)', fill: 'forwards' }));
      }
      const board = next.querySelector('[data-swap-cells]');
      if (board) {
        const cols = getComputedStyle(board).gridTemplateColumns.split(' ').length || 1;
        const cells = [...board.children].filter((c) => c.offsetParent !== null);
        const rows = Math.ceil(cells.length / cols);
        cells.forEach((cell, i) => {
          const row = Math.floor(i / cols);
          const order = Math.min(dir > 0 ? row : rows - 1 - row, 8);
          // What's in the day flips in; the day itself (its tile and grid lines) is there at once, so no gap shows through
          for (const part of cell.children) {
            if (part.hasAttribute('popover')) continue;
            anims.push(part.animate(
              [{ opacity: 0, transform: 'perspective(800px) rotateX(' + -28 * dir + 'deg) translateY(' + 6 * dir + 'px)' }, { opacity: 1, transform: 'none' }],
              { duration: SWAP.cell, delay: SWAP.start + order * SWAP.stagger, easing: OUT, fill: 'backwards' },
            ));
          }
        });
      }
      // The title flips like the board: the old name leaves as a copy over the new one, which flips in a beat later.
      // The new name's own text never changes, so nothing can leave it hidden.
      const title = next.querySelector('[data-swap-flip]');
      let titleGhost = null;
      if (title && oldTitleEl && titleBox && oldTitleEl.textContent !== title.textContent) {
        const here = next.getBoundingClientRect();
        titleGhost = oldTitleEl;
        titleGhost.removeAttribute('id');
        titleGhost.setAttribute('aria-hidden', 'true');
        Object.assign(titleGhost.style, { position: 'absolute', left: titleBox.left - here.left + 'px', top: titleBox.top - here.top + 'px', margin: '0', zIndex: '1', pointerEvents: 'none' });
        next.append(titleGhost);
        anims.push(titleGhost.animate([{ transform: 'none', opacity: 1 }, { transform: 'perspective(240px) rotateX(' + 80 * dir + 'deg)', opacity: 0 }], { duration: SWAP.flipOut, easing: 'ease-in', fill: 'forwards' }));
        anims.push(title.animate([{ transform: 'perspective(240px) rotateX(' + -80 * dir + 'deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: SWAP.flipIn, delay: SWAP.flipOut * 0.7, easing: OUT, fill: 'backwards' }));
      }
      // Done, or cut short by the next press: every animation is cancelled (never left holding its end) and the copies go.
      // The new board stays quiet: dropping the class would start the chips' own entrances, a second blink
      const done = () => { anims.forEach((x) => x.cancel()); ghost?.remove(); titleGhost?.remove(); };
      swapping = { finish: () => { done(); swapping = null; } };
      const mine = swapping;
      await Promise.allSettled(anims.map((x) => x.finished));
      if (swapping === mine) mine.finish();
    } catch {
      location.href = a.href;
    }
  });
  addEventListener('popstate', (e) => { if (e.state?.swapped || history.state === null) location.reload(); });
  // A page that takes a moment shows a thin pink line rather than nothing
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href^="/"]');
    if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || a.target || a.hash && a.pathname === location.pathname) return;
    document.documentElement.dataset.going = '';
  });
  addEventListener('pageshow', () => delete document.documentElement.dataset.going);
  // A form that waits for Buffer shows it is busy once it really submits (an invalid one stopped above never gets here)
  document.addEventListener('submit', (e) => { if (!e.defaultPrevented && e.target.matches('[data-wait]')) e.target.dataset.busy = 1; });
  // A Copy button copies its field and says so for two seconds. Without clipboard access it selects the text instead.
  document.addEventListener('click', async (e) => {
    const button = e.target.closest?.('[data-copy]');
    const field = button && document.getElementById(button.dataset.copy);
    if (!field) return;
    try { await navigator.clipboard.writeText(field.value); } catch { field.focus(); field.select(); return; }
    button.dataset.label ??= button.textContent;
    button.textContent = button.dataset.copied;
    setTimeout(() => { button.textContent = button.dataset.label; }, 2000);
  });
  // Keyboard shortcuts on signed-in pages (the #keys list). They only move around and open things: none sends a form.
  // Never while typing or with Ctrl, Cmd or Alt held. Off is remembered in this browser; the rail still opens the list.
  const keys = document.getElementById('keys');
  if (keys) {
    const keysOn = keys.querySelector('#keys-on');
    let off = false;
    try { off = localStorage.getItem('lc-keys') === 'off'; } catch {}
    keysOn.checked = !off;
    // Turned off, the hints go too (css/base.ts), so the page never shows a key that does nothing
    const showKeys = () => { if (keysOn.checked) delete document.documentElement.dataset.keysOff; else document.documentElement.dataset.keysOff = ''; };
    showKeys();
    keysOn.addEventListener('change', () => { showKeys(); try { if (keysOn.checked) localStorage.removeItem('lc-keys'); else localStorage.setItem('lc-keys', 'off'); } catch {} });
    const pages = { t: '/', p: '/try', a: '/activity', i: '/insights', s: '/settings', d: '/docs/getting-started' };
    const typing = (el) => el?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el?.tagName);
    const click = (selector) => document.querySelector(selector)?.click();
    // A post in the list, or a chip in the calendar; the list's post is reached through its evidence toggle. Only
    // what is shown: each chip has a hidden link twin for browsers without popovers, which focus can't land on.
    const shown = (el) => el.checkVisibility ? el.checkVisibility() : el.offsetParent !== null;
    const step = (by) => {
      const rows = [...document.querySelectorAll('li.post')].filter(shown);
      const items = rows.length ? rows : [...document.querySelectorAll('.cal-chip')].filter(shown);
      if (!items.length) return;
      const at = items.findIndex((el) => el.contains(document.activeElement));
      const item = items[at < 0 ? 0 : Math.max(0, Math.min(items.length - 1, at + by))];
      let target = item.matches('li') ? item.querySelector('summary') : item;
      if (!target) { item.tabIndex = -1; target = item; }
      target.focus();
      target.scrollIntoView({ block: 'nearest' });
    };
    let g = 0;
    document.addEventListener('keydown', (e) => {
      if (!keysOn.checked || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      const key = e.key;
      if (g && Date.now() - g < 1500 && pages[key]) { g = 0; e.preventDefault(); location.href = pages[key]; return; }
      g = key === 'g' ? Date.now() : 0;
      if (key === '?') { e.preventDefault(); keys.togglePopover(); }
      // Not while a post card is open: the calendar behind it stays put
      else if ((key === 'j' || key === 'k') && !document.querySelector('.post-card:popover-open, .day-card:popover-open')) { e.preventDefault(); step(key === 'j' ? 1 : -1); }
      else if (key === 'v') click('.view-switch a:not([aria-current])');
      else if (key === '[' || key === ']') click('[data-shortcut="' + key + '"]');
      else if (key === 'Escape') {
        const open = document.activeElement?.closest?.('details[open]');
        if (open) { open.open = false; open.querySelector('summary')?.focus(); }
      }
    });
  }
})();`;

/** How a notice reads: `done` (it worked), `info` (nothing went wrong, here's why nothing happened), `problem` (it didn't work). */
export type Tone = 'done' | 'info' | 'problem';
const TONE: Record<Tone, [string, IconName]> = { done: ['', 'check-circle'], info: [' notice-info', 'info'], problem: [' notice-bad', 'warning-circle'] };

/**
 * Every message one way: an icon and colour for its tone (never colour alone), a short bold headline that says what
 * happened, then what it means or what to do next. A problem is announced at once (role="alert"); the rest politely.
 * `dismiss` adds a close link to that address, for a notice that came from the URL.
 */
export function Notice({ tone, title, children, icon, dismiss, extra }: { tone: Tone; title: string; children?: Child; icon?: IconName; dismiss?: string; extra?: string }) {
  const [cls, glyph] = TONE[tone];
  return (
    <p class={`notice${cls}${extra ? ` ${extra}` : ''}`} role={tone === 'problem' ? 'alert' : 'status'}>
      <Icon name={icon ?? glyph} />
      <span>
        <b>{title}</b>
        {children && <> {children}</>}
      </span>
      {dismiss && (
        <a class="notice-close" href={dismiss} aria-label="Dismiss this message" data-tip="Dismiss">
          <Icon name="x" />
        </a>
      )}
    </p>
  );
}

/** A quiet link to the docs page that explains what's in front of you: "How holds work", "How Lastcall decides". */
export function DocLink({ to, children }: { to: string; children: Child }) {
  return (
    <a class="doc-link" href={`/docs/${to}`}>
      <Icon name="book-open-text" />
      {children}
    </a>
  );
}

/** The theme a visitor picked, kept in a cookie; app.tsx stamps it on <html> and owns POST /theme. */
export type Theme = 'light' | 'dark';
export const THEME_COOKIE = 'lc_theme';

/** The masthead's switch: one button, the one for the theme you're not in (CSS shows the right one). Works without script. */
function ThemeSwitch({ back }: { back: string }) {
  return (
    <form class="theme-switch" method="post" action="/theme">
      <input type="hidden" name="back" value={back} />
      <button type="submit" class="ghost to-dark" name="theme" value="dark" aria-label="Switch to dark theme" data-tip="Dark theme">
        <Icon name="moon" />
      </button>
      <button type="submit" class="ghost to-light" name="theme" value="light" aria-label="Switch to light theme" data-tip="Light theme">
        <Icon name="sun" />
      </button>
    </form>
  );
}

const THEMES: [Theme, string, IconName][] = [
  ['dark', 'Dark', 'moon'],
  ['light', 'Light', 'sun'],
];

/** The theme choice as three buttons. `compact` (the rail) shows icons only, with the words for screen readers. */
function ThemeChoice({ back, compact }: { back: string; compact?: boolean }) {
  return (
    <form class={compact ? 'seg seg-icons' : 'seg'} method="post" action="/theme" aria-label="Theme">
      <input type="hidden" name="back" value={back} />
      {THEMES.map(([value, label, icon]) => (
        <button type="submit" name="theme" value={value} data-theme-option={value} data-tip={`${label} theme`}>
          <Icon name={icon} />
          <span class={compact ? 'sr' : ''}>{label}</span>
        </button>
      ))}
    </form>
  );
}

/** The signed-in pages' shortcuts (UI_SCRIPT acts on them). Each only moves around or opens something. */
const SHORTCUTS: [string[], 'then' | '/' | undefined, string][] = [
  [['?'], undefined, 'This list'],
  [['G', 'T'], 'then', 'Timeline'],
  [['G', 'P'], 'then', 'Try it'],
  [['G', 'A'], 'then', 'Activity'],
  [['G', 'I'], 'then', 'Insights'],
  [['G', 'S'], 'then', 'Settings'],
  [['G', 'D'], 'then', 'Docs'],
  [['J', 'K'], '/', 'Next or previous post'],
  [['Enter'], undefined, 'Open the post’s evidence'],
  [['Esc'], undefined, 'Close it'],
  [['V'], undefined, 'List or calendar'],
  [['[', ']'], '/', 'Previous or next month'],
];

/** The list `?` and the rail's Shortcuts entry open. Single-key shortcuts can be turned off, and stay off in this browser (WCAG 2.1.4). */
function Shortcuts() {
  return (
    <div id="keys" popover="auto" class="dialog keys" aria-labelledby="keys-title" role="dialog">
      <h2 id="keys-title">Keyboard shortcuts</h2>
      <p>They move around and open things. None of them changes a post.</p>
      <dl class="keys-list">
        {SHORTCUTS.map(([keys, join, what]) => (
          <div>
            <dt>
              <Caps keys={keys} {...(join && { join })} />
            </dt>
            <dd>{what}</dd>
          </div>
        ))}
      </dl>
      <label class="keys-on">
        <input type="checkbox" id="keys-on" />
        Use single-key shortcuts
      </label>
      <div class="dialog-actions">
        <button type="button" class="ghost" popovertarget="keys" popovertargetaction="hide">
          Close
        </button>
      </div>
    </div>
  );
}

/** Signed in, the rail already holds the places and the theme, so the footer is one quiet line. */
function Footer({ signedIn, back }: { signedIn: boolean; back: string }) {
  if (signedIn)
    return (
      <footer class="site-foot slim">
        <div class="foot-in">
          <p>Built on the Buffer API. Made by Subash Pandey for Buffer Commit.</p>
          <ul>
            <li>
              <a href="/docs/getting-started">Docs</a>
            </li>
            <li>
              <a href="/about">About</a>
            </li>
            <li>
              <a href="/terms">Terms</a>
            </li>
            <li>
              <a href="/privacy">Privacy</a>
            </li>
            <li>
              <a href="/cookies">Cookies</a>
            </li>
            <li>
              <a href="/ai-transparency">AI transparency</a>
            </li>
            <li>
              <a href={`mailto:${CONTACT_EMAIL}`}>Contact</a>
            </li>
          </ul>
        </div>
      </footer>
    );
  return (
    <footer class="site-foot">
      <div class="foot-in">
        <div class="foot-brand">
          <a class="brand" href="/">
            <Mark />
            Lastcall
          </a>
          <p>Everything in your queue is still true when it publishes.</p>
        </div>
        <nav class="foot-col" aria-label="Product">
          <h2>Product</h2>
          <ul>
            <li>
              <a href="/#how">How it works</a>
            </li>
            <li>
              <a href="/docs/getting-started">Docs</a>
            </li>
            <li>
              <a href="/about">About</a>
            </li>
            <li>
              <a href="/auth/login">Sign in with Buffer</a>
            </li>
          </ul>
        </nav>
        <nav class="foot-col" aria-label="Trust">
          <h2>Trust</h2>
          <ul>
            <li>
              <a href="/privacy">Privacy</a>
            </li>
            <li>
              <a href="/about-checker">About the checker</a>
            </li>
            <li>
              <a href="/ai-transparency">AI transparency</a>
            </li>
            <li>
              <a href={`mailto:${CONTACT_EMAIL}`}>Contact</a>
            </li>
          </ul>
        </nav>
        <nav class="foot-col" aria-label="Policies">
          <h2>Policies</h2>
          <ul>
            <li>
              <a href="/terms">Terms</a>
            </li>
            <li>
              <a href="/cookies">Cookies</a>
            </li>
          </ul>
        </nav>
        <div class="foot-col">
          <h2>Promise</h2>
          <ul>
            <li>
              <span>Never publishes.</span>
            </li>
            <li>
              <span>Never edits your words on its own.</span>
            </li>
            <li>
              <span>Never acts on a guess.</span>
            </li>
          </ul>
        </div>
        <div class="foot-base">
          <p>Built on the Buffer API. Made by Subash Pandey for Buffer Commit.</p>
          <ThemeChoice back={back} />
        </div>
      </div>
    </footer>
  );
}

/** The marks a proofreader makes, drawn by hand. Rare moments only: everyday rows stay ruled and exact. */
const PENCIL = {
  tick: { box: '0 0 24 24', d: 'M4 13.5c2 1.4 3.9 3.8 5.4 6.3C12 13 16 7.6 21 3.6' },
  caret: { box: '0 0 40 24', d: 'M3 21.5C8 17 15 9 20.4 3c4.4 6 10.6 13.5 16.6 18.4' },
} as const;

export function Pencil({ mark }: { mark: keyof typeof PENCIL }) {
  const { box, d } = PENCIL[mark];
  return (
    <svg class={`pencil pencil-${mark}`} viewBox={box} preserveAspectRatio="none" aria-hidden="true">
      <path d={d} pathLength="1" />
    </svg>
  );
}

/**
 * On a form that waits for Buffer: shows the press at once, and that it is still going, because a second press would
 * spend the shared budget. UI_SCRIPT marks it on submit (no inline handler: the CSP allows none). Without script the
 * form still works.
 */
export const BUSY = { 'data-wait': '' };

/** Lastcall's own words with their apostrophes set. Never for a post's text: that is the user's, and stays as written. */
export const curly = (text: string): string => text.replaceAll("'", '’');

/** What a pasted Lastcall link says in a preview (Slack, X, iMessage) and in search results. */
const DESCRIPTION = 'Lastcall watches the links in your scheduled Buffer posts. When one stops being true, it holds the post, then puts it back on time when the link is fresh again.';
/** The app's own origin: a preview image must be an absolute URL. createApp sets it from config at start. */
let siteUrl = '';
export function setSiteUrl(url: string): void {
  siteUrl = url;
}

/**
 * Every page: a doctype, `lang`, and the page's own `<h1>` in its children. `refresh` (`<seconds>;url=<path>`) makes the page live, the only case
 * with a script (see live.ts). `nav` marks a signed-in page, which shows the links and the way to leave; `email` names
 * the account.
 */
/**
 * `refresh` reloads only without script (live pages swap their own parts); `reload` reloads every N seconds regardless,
 * for a page with nothing yet to keep, such as a skeleton waiting on the first sync.
 */
export function Layout({ title, children, refresh, reload, nav, email }: { title: string; children?: Child; refresh?: string; reload?: number; nav?: NavKey; email?: string }) {
  const [seconds, url] = refresh?.split(';url=') ?? [];
  const back = nav ? (NAV.find(([key]) => key === nav)?.[1] ?? '/') : '/';
  return (
    <>
      {raw('<!doctype html>')}
      <html lang="en">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>{title}</title>
          {refresh && (
            <noscript>
              <meta http-equiv="refresh" content={refresh} />
            </noscript>
          )}
          {reload !== undefined && <meta http-equiv="refresh" content={String(reload)} />}
          <meta name="description" content={DESCRIPTION} />
          <meta property="og:type" content="website" />
          <meta property="og:site_name" content="Lastcall" />
          <meta property="og:title" content={title} />
          <meta property="og:description" content={DESCRIPTION} />
          <meta property="og:image" content={`${siteUrl}/brand/lastcall-avatar-1024.png`} />
          <meta name="twitter:card" content="summary" />
          <link rel="icon" href={FAVICON} type="image/svg+xml" />
          <link rel="apple-touch-icon" href="/brand/apple-touch-icon.png" />
          <style>{raw(STYLE)}</style>
        </head>
        <body class={nav ? 'app' : undefined}>
          <a class="skip" href="#main">
            Skip to content
          </a>
          {nav ? (
            <aside class="rail" id="rail">
              <a class="brand" href="/">
                <Mark />
                <span class="rail-label">Lastcall</span>
              </a>
              <nav aria-label="Main">
                {NAV.map(([key, href, label, icon, letter]) => (
                  <a href={href} data-tip={label} data-tip-side="right" class="has-rail-tip" {...(letter && { 'data-tip-keys': `G ${letter}` })} {...(key === nav && { 'aria-current': 'page' })}>
                    <Icon name={icon} />
                    <span class="rail-label">{label}</span>
                    {letter && (
                      <span class="nav-keys" aria-hidden="true">
                        <Caps keys={['G', letter]} />
                      </span>
                    )}
                  </a>
                ))}
              </nav>
              <div class="rail-foot">
                {email && (
                  <p class="who" data-tip={`Signed in as ${email}`}>
                    {email}
                  </p>
                )}
                <a class="button ghost small rail-docs has-rail-tip" href="/docs/getting-started" aria-label="Docs" data-tip="Docs" data-tip-side="right" {...(nav === 'docs' && { 'aria-current': 'page' })}>
                  <Icon name="book-open-text" />
                  <span class="rail-label">Docs</span>
                </a>
                <button type="button" class="ghost small rail-docs rail-keys has-rail-tip" popovertarget="keys" aria-label="Keyboard shortcuts" data-tip="Keyboard shortcuts" data-tip-keys="?" data-tip-side="right">
                  <Icon name="keyboard" />
                  <span class="rail-label">Shortcuts</span>
                  <kbd class="cap">?</kbd>
                </button>
                <ThemeChoice back={back} compact />
                <ThemeSwitch back={back} />
                <form class="sign-out" method="post" action="/auth/logout">
                  <button type="submit" class="ghost small has-rail-tip" aria-label="Sign out" data-tip="Sign out" data-tip-side="right">
                    <Icon name="sign-out" />
                    <span class="rail-label">Sign out</span>
                  </button>
                </form>
                <form class="rail-toggle" method="post" action="/rail">
                  <input type="hidden" name="back" value={back} />
                  <button type="submit" class="ghost small" aria-controls="rail" aria-expanded="true" data-tip="Fold or unfold the sidebar" data-tip-side="right">
                    <Icon name="sidebar-simple" />
                    <span class="rail-label">Collapse</span>
                  </button>
                </form>
              </div>
            </aside>
          ) : (
            <header class="masthead">
              <div class="masthead-in">
                <a class="brand" href="/">
                  <Mark />
                  Lastcall
                </a>
                <div class="head-end">
                  <ThemeSwitch back={back} />
                  <a class="button solid small" href="/auth/login">
                    Sign in
                  </a>
                </div>
              </div>
            </header>
          )}
          <div class="shell">
            <main id="main">{children}</main>
            <Footer signedIn={nav !== undefined} back={back} />
          </div>
          {nav && <Shortcuts />}
          <span class="going" aria-hidden="true" />
          <script>{raw(UI_SCRIPT)}</script>
          {refresh && (
            <>
              <p id="said" class="sr" role="status" />
              <script id="live" data-url={url} data-seconds={seconds}>
                {raw(LIVE_SCRIPT)}
              </script>
            </>
          )}
        </body>
      </html>
    </>
  );
}

/**
 * The page an email action link opens (FR-F4, W3.6): it changes nothing itself. The user confirms with a POST that
 * carries the session's CSRF token.
 */
export function ConfirmPage(props: {
  question: string;
  excerpt: string;
  channelName: string;
  /** What pressing the button does, in one plain statement. */
  consequence: string;
  action: string;
  fields: Record<string, string>;
  csrf: string;
  button: string;
}) {
  return (
    <Layout title="Confirm · Lastcall">
      <div class="narrow ask">
        <div class="page-head">
          <div>
            <p class="eyebrow">
              <Icon name="envelope-simple" />
              From your email
            </p>
            <h1>{props.question}</h1>
          </div>
        </div>
        <dl class="summary-list">
          <div>
            <dt>Channel</dt>
            <dd>{props.channelName}</dd>
          </div>
          <div>
            <dt>Post</dt>
            <dd class="words">{props.excerpt}</dd>
          </div>
        </dl>
        <p class="ask-then">{props.consequence}</p>
        <div class="ask-act">
          <a class="button ghost big" href="/">
            Back to the timeline
          </a>
          <form method="post" action={props.action} {...BUSY}>
            <input type="hidden" name="csrf" value={props.csrf} />
            {Object.entries(props.fields).map(([name, value]) => (
              <input type="hidden" name={name} value={value} />
            ))}
            <button type="submit" class="primary big">
              {props.button}
            </button>
          </form>
        </div>
      </div>
    </Layout>
  );
}

/** A held post as the delete pages list it. */
export type HeldLine = { excerpt: string; channelName: string };

function HeldList({ posts }: { posts: HeldLine[] }) {
  return (
    <ul class="ask-list">
      {posts.map((h) => (
        <li>
          <span class="channel">{h.channelName}</span>
          <span class="words">{h.excerpt}</span>
        </li>
      ))}
    </ul>
  );
}

/** FR-A5: offers to restore held posts first, then deletes. Both buttons call Buffer, so both say they're busy. */
export function DeleteAccountPage({ held, csrf }: { held: HeldLine[]; csrf: string }) {
  const form = (restoreFirst: '0' | '1', label: string, kind: string, icon: IconName) => (
    <form method="post" action="/account/delete" {...BUSY}>
      <input type="hidden" name="csrf" value={csrf} />
      <input type="hidden" name="restoreFirst" value={restoreFirst} />
      <button type="submit" class={kind}>
        <Icon name={icon} />
        {label}
      </button>
    </form>
  );
  return (
    <Layout title="Delete my data · Lastcall" nav="settings">
      <div class="narrow ask">
        <LeaveArt />
        <div class="page-head">
          <div>
            <h1>Disconnect and delete my data</h1>
            <p>Removes your tokens, cached posts, checks, holds, settings and activity log from Lastcall.</p>
          </div>
        </div>
        {held.length > 0 && (
          <section class="card ask-card" aria-labelledby="held-title">
            <header class="set-head">
              <h2 id="held-title">
                <span class="tile">
                  <Icon name="pause-circle" />
                </span>
                Held posts
              </h2>
              <p>These are in your Buffer drafts. Put them back first, or leave them there.</p>
            </header>
            <HeldList posts={held} />
            <div class="set-foot">{form('1', 'Restore held posts, then delete', 'primary', 'arrow-counter-clockwise')}</div>
          </section>
        )}
        <section class="card ask-card set-danger" aria-labelledby="delete-title">
          <header class="set-head">
            <h2 id="delete-title">
              <span class="tile">
                <Icon name="trash" />
              </span>
              {held.length > 0 ? 'Delete without restoring' : 'Delete my data'}
            </h2>
            <p>{held.length > 0 ? 'Held posts stay in your Buffer drafts.' : 'This can’t be undone.'}</p>
          </header>
          <div class="set-foot">
            <a class="button ghost" href="/settings#account">
              Keep my data
            </a>
            {form('0', held.length > 0 ? 'Delete my data without restoring' : 'Delete my data', 'danger', 'trash')}
          </div>
        </section>
      </div>
    </Layout>
  );
}

export function DeletedPage({ leftInDrafts, samplesLeft = 0 }: { leftInDrafts: HeldLine[]; samplesLeft?: number }) {
  return (
    <Layout title="Deleted · Lastcall">
      <div class="narrow ask">
        <EmptyArt />
        <div class="page-head">
          <div>
            <h1>Your Lastcall data is deleted</h1>
            <p>
              To remove Lastcall’s access too, open{' '}
              <a href="https://publish.buffer.com" target="_blank" rel="noopener noreferrer">
                Buffer
              </a>
              , then Settings, then Apps.
            </p>
          </div>
        </div>
        {samplesLeft > 0 && (
          <p class="notice">
            <Icon name="info" />
            <span>
              {samplesLeft === 1 ? '1 Lastcall sample post is' : `${samplesLeft} Lastcall sample posts are`} still scheduled in Buffer, about 6 months ahead.
              Delete {samplesLeft === 1 ? 'it' : 'them'} in Buffer: the text starts “Lastcall test post”.
            </span>
          </p>
        )}
        {leftInDrafts.length > 0 && (
          <section class="card ask-card" aria-labelledby="left-title">
            <header class="set-head">
              <h2 id="left-title">
                <span class="tile">
                  <Icon name="pause-circle" />
                </span>
                Still in your drafts
              </h2>
              <p>Schedule them again in Buffer if you want them.</p>
            </header>
            <HeldList posts={leftInDrafts} />
          </section>
        )}
      </div>
    </Layout>
  );
}

/** A page with one thing to say: the mark, what happened, and the way on. */
function Message({ heading, children, mood }: { heading: string; children?: Child; mood?: 'lost' }) {
  return (
    <Layout title={`${heading} · Lastcall`}>
      <div class={`message${mood ? ` message-${mood}` : ''}`}>
        <Mark />
        <h1>{heading}</h1>
        {children}
      </div>
    </Layout>
  );
}

export function SignInAgainPage() {
  return (
    <Message heading="Sign in again">
      <p>Lastcall lost its access to Buffer, so it’s paused until you sign in again. Your settings and held posts are kept.</p>
      <p>
        <a class="button primary" href="/auth/login">
          Sign in again
        </a>
      </p>
    </Message>
  );
}

/** Sign-in didn't finish (cancelled at Buffer, the 10-minute link ran out, Buffer didn't answer): say so, and start again. */
export function SignInProblemPage({ heading, detail }: { heading: string; detail: string }) {
  return (
    <Message heading={heading}>
      <p>{detail} Nothing in your Buffer account changed.</p>
      <p>
        <a class="button primary" href="/auth/login">
          Try again
        </a>
      </p>
      <p>
        <a href="/">Back to the home page</a>
      </p>
    </Message>
  );
}

export function BufferUnavailablePage() {
  return (
    <Message heading="Buffer isn’t answering">
      <p>Lastcall couldn’t reach Buffer. Try again in a minute.</p>
      <p>
        <a href="/">Back to the timeline</a>
      </p>
    </Message>
  );
}

export function NotFoundPage() {
  return (
    <Message heading="Nothing here" mood="lost">
      <p>This page doesn’t exist, or it isn’t yours to see.</p>
      <p>
        <a href="/">Back to the timeline</a>
      </p>
    </Message>
  );
}

export function ServerErrorPage() {
  return (
    <Message heading="Something went wrong">
      <p>Lastcall hit an unexpected error. Nothing was published. Check the timeline before you try again.</p>
      <p>
        <a href="/">Back to the timeline</a>
      </p>
    </Message>
  );
}

/** Whole minutes, at least 1, for a Retry-After wait in seconds. */
export const waitMinutes = (seconds: number): number => Math.max(1, Math.ceil(seconds / 60));

/** Buffer answered 429 to an action: the wait, and the way back (P4-05). */
export function RateLimitedPage({ retryAfterSec }: { retryAfterSec: number }) {
  const minutes = waitMinutes(retryAfterSec);
  return (
    <Message heading="Buffer is busy">
      <p>
        Buffer asked Lastcall to slow down. Try again in about {minutes} {minutes === 1 ? 'minute' : 'minutes'}. The timeline shows what Lastcall has done so far.
      </p>
      <p>
        <a href="/">Back to the timeline</a>
      </p>
    </Message>
  );
}

/** When the policies (Terms, Privacy, Cookies, AI transparency) last changed. */
export const UPDATED = '24 November 2026';

/** Where a user or a site owner reaches a person: the footer, the checker page and the policies. */
export const CONTACT_EMAIL = 'contact@lastcall.subash-pandey.com';

/** `2026-10-30 12:00 UTC`. */
export function utcTime(at: Date): string {
  return `${at.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

/** One formatter per zone: Activity formats every check of the last 30 days. */
const ZONED = new Map<string, Intl.DateTimeFormat>();

/** An instant's day, time and zone name in `zone` (an unknown zone is UTC): `{ day: '2026-10-30', time: '17:45', name: 'GMT+5:45' }`. */
export function zoned(at: Date, zone: string): { day: string; time: string; name: string } {
  let format = ZONED.get(zone);
  if (!format) {
    const options: Intl.DateTimeFormatOptions = { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short' };
    try {
      format = new Intl.DateTimeFormat('en-GB', { ...options, timeZone: zone });
    } catch {
      format = new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' });
    }
    ZONED.set(zone, format);
  }
  const parts = format.formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return { day: `${part('year')}-${part('month')}-${part('day')}`, time: `${part('hour')}:${part('minute')}`, name: part('timeZoneName') };
}

/** `2026-10-30 17:45 GMT+5:45`: utcTime in the user's zone. */
export function zonedTime(at: Date, zone: string): string {
  const { day, time, name } = zoned(at, zone);
  return `${day} ${time} ${name}`;
}

export function PrivacyPage({ shell }: { shell?: Shell }) {
  return (
    <Layout title="Lastcall privacy" {...shell}>
      <div class="prose">
      <p class="eyebrow">
        <Icon name="lock-simple" />
        Privacy
      </p>
      <h1>What Lastcall keeps, and why</h1>
      <h2>What Lastcall stores</h2>
      <ul>
        <li>Your Buffer account ID and email.</li>
        <li>Your Buffer access and refresh tokens, encrypted.</li>
        <li>A log of the requests Lastcall makes to Buffer for you: time, purpose and status, kept for 31 days.</li>
        <li>
          For each post in your queue: its first 80 characters, a text fingerprint (a hash, not the text) and its links. The
          full text is never stored. A post is forgotten 30 days after it leaves your queue (published, deleted or moved).
        </li>
        <li>The addresses of the images and videos on those posts.</li>
        <li>
          The results of checking those links and addresses. After five weeks only the changes are kept (Fresh to Stale and
          back), and a link’s results go once no post links to it.
        </li>
        <li>
          A record of each hold and restore, of each change Lastcall sent to Buffer (post IDs and times, never your text),
          and of the emails and alerts it sent you.
        </li>
        <li>An activity log of what Lastcall did for you, kept for 30 days.</li>
        <li>When you last opened Lastcall, to the hour.</li>
        <li>
          Your settings: which reasons hold a post automatically, how you get emails (as things happen, once a day, or
          Discord or Slack only) and the time zone Lastcall shows your times in.
        </li>
        <li>
          If you set one, your Discord or Slack webhook, encrypted. Each change is posted there with the post’s first 80
          characters, its channel and time, and what Lastcall read.
        </li>
      </ul>
      <h2>Why</h2>
      <p>To show your queue, check the links in your scheduled posts, and hold or restore posts when you ask.</p>
      <h2>Who handles it</h2>
      <ul>
        <li>Buffer, to read your queue and hold or restore posts, with the access you grant.</li>
        <li>Hetzner, whose server runs Lastcall and stores the data above.</li>
        <li>Resend, which delivers Lastcall’s emails to you: a welcome email when you first sign in, then the changes to your posts.</li>
        <li>Discord or Slack, only if you connect team alerts: each change is posted to the channel you chose.</li>
      </ul>
      <p>
        Lastcall’s cookies are listed on <a href="/cookies">Cookies</a>. No AI service sees your data: see <a href="/ai-transparency">AI transparency</a>.
      </p>
      <h2>What Lastcall doesn’t do</h2>
      <p>
        Nothing is sold. No trackers, and no analytics service. Lastcall counts how many times each public page (the home
        page, a docs page, the demo shop) is opened each day by people who aren’t signed in. A count is only a number: no
        address, browser, cookie or person goes with it.
      </p>
      <h2>Deleting your data</h2>
      <p>
        “Delete my data”, in Settings under Account, deletes everything above. It offers to restore your held posts
        first. The results of checking a link go with your data, unless another Lastcall user schedules the same link: then
        they stay for that user, without the address you wrote. Lastcall keeps a count of the requests it made to Buffer
        for 31 days, without your account, because Buffer’s rate limit is shared by every Lastcall user.
      </p>
      <h2>Contact</h2>
      <p>
        Questions about your data: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>
      <p class="policy-updated">Last updated {UPDATED}.</p>
      </div>
    </Layout>
  );
}

export function AboutCheckerPage({ userAgent, shell }: { userAgent: string; shell?: Shell }) {
  return (
    <Layout title="About the Lastcall checker" {...shell}>
      <div class="prose">
      <p class="eyebrow">
        <Icon name="magnifying-glass" />
        About the checker
      </p>
      <h1>A polite reader of public pages</h1>
      <p>
        Lastcall checks the public pages linked from its users’ scheduled social posts, so it can tell them when what a post points at stops being true: a product sold out, a job
        closed, an event cancelled. It only opens links someone scheduled. It doesn’t crawl.
      </p>
      <h2>How it identifies itself</h2>
      <p>Every request sends this User-Agent:</p>
      <pre>
        <code>{userAgent}</code>
      </pre>
      <h2>How it behaves</h2>
      <ul>
        <li>At most one request per site every 5 seconds.</li>
        <li>It waits at most 10 seconds and reads at most 2 MB.</li>
        <li>It respects Retry-After.</li>
        <li>It never logs in, solves a challenge or gets past access controls. A blocked page is simply marked Can’t check.</li>
      </ul>
      <h2>Run a site?</h2>
      <p>
        <a href="/docs/site-owners">Make your site checkable</a> lists what Lastcall reads, so the links people share to your products, events and jobs stay accurate. It
        includes a prompt you can hand to an AI coding assistant.
      </p>
      <h2>Reach a person</h2>
      <p>
        Questions, or want Lastcall to stop checking your site? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>
      </div>
    </Layout>
  );
}
