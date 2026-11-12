// A live page swaps in only what changed. A reload would drop keyboard focus and shut an open evidence drawer every few
// seconds (WCAG 2.2.1), so the meta refresh is only the fallback, inside <noscript>. Elements with a `live-` id are the
// parts; a different set of parts replaces the whole of <main>. `data-say` is the line a screen reader hears.
// A swap never undoes what the reader is doing: a drawer they opened or shut stays that way, and a part with an open
// post card or a link half typed (Quick Swap) waits for a later tick.
export const LIVE_SCRIPT = `(() => {
  // The URL is read on every tick: a calendar month swapped in place (UI_SCRIPT) points it at that month
  const live = document.getElementById('live');
  const { seconds } = live.dataset;
  const said = document.getElementById('said');
  const parts = (doc) => [...doc.querySelectorAll('main [id^="live-"]')];
  const line = (doc) => doc.querySelector('[data-say]')?.textContent;
  let seen = new Map(parts(document).map((el) => [el.id, el.outerHTML]));
  // A part swapped in by the page itself (the calendar's months) is what this view now shows: not a change to redraw
  document.addEventListener('lc-swapped', (e) => seen.set(e.detail.id, e.detail.html));
  let spoken = line(document);
  const open = (el) => { try { return el.querySelector('[popover]:popover-open'); } catch { return null; } };
  const busy = (el) => !!el && (!!open(el) || [...el.querySelectorAll('input:not([type=hidden]), textarea')].some((i) => i.value !== i.defaultValue));
  const replace = (old, el) => {
    const focused = old.contains(document.activeElement);
    const was = [...old.querySelectorAll('details')].map((d) => d.open);
    const now = el.querySelectorAll('details');
    if (now.length === was.length) now.forEach((d, i) => { d.open = was[i]; });
    // Its entrances already played when the page opened: a redraw shouldn't replay them (css/timeline.ts)
    el.classList.add('swap-quiet');
    old.replaceWith(el);
    if (focused) el.querySelector('summary, button, a')?.focus();
  };
  // A change moves rather than jumps: the page glides between the old and new layout where the browser can.
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const glide = (change) => (document.startViewTransition && !still.matches ? document.startViewTransition(change) : change());
  const swap = (next) => {
    const fresh = parts(next).map((el) => [el, el.outerHTML]);
    const sameParts = fresh.map(([el]) => el.id).join() === [...seen.keys()].join();
    if (!sameParts) {
      if (busy(document.querySelector('main'))) return;
      const main = next.querySelector('main');
      if (document.getElementById('live-loading')) main.classList.add('arrive');
      document.querySelector('main').replaceWith(main);
      seen = new Map(fresh.map(([el, html]) => [el.id, html]));
      return;
    }
    // A busy part keeps the HTML it was drawn from, so the next tick tries it again
    const changed = fresh.filter(([el, html]) => seen.get(el.id) !== html && !busy(document.getElementById(el.id)));
    if (changed.length > 0) glide(() => changed.forEach(([el]) => replace(document.getElementById(el.id), el)));
    changed.forEach(([el, html]) => seen.set(el.id, html));
  };
  const tick = async () => {
    try {
      const res = await fetch(live.dataset.url);
      if (res.ok) {
        const next = new DOMParser().parseFromString(await res.text(), 'text/html');
        if (next.title !== document.title) return location.reload();
        const say = line(next);
        swap(next);
        if (say && say !== spoken) said.textContent = spoken = say;
        if (!next.getElementById('live')) return;
      }
    } catch {}
    setTimeout(tick, seconds * 1000);
  };
  setTimeout(tick, seconds * 1000);
})();`;
