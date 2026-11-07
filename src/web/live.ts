// A live page swaps in only what changed. A reload would drop keyboard focus and shut an open evidence drawer every few
// seconds (WCAG 2.2.1), so the meta refresh is only the fallback, inside <noscript>. Elements with a `live-` id are the
// parts; a different set of parts replaces the whole of <main>. `data-say` is the line a screen reader hears.
export const LIVE_SCRIPT = `(() => {
  const { url, seconds } = document.getElementById('live').dataset;
  const said = document.getElementById('said');
  const parts = (doc) => [...doc.querySelectorAll('main [id^="live-"]')];
  const line = (doc) => doc.querySelector('[data-say]')?.textContent;
  let seen = new Map(parts(document).map((el) => [el.id, el.outerHTML]));
  let spoken = line(document);
  const replace = (old, el) => {
    const focused = old.contains(document.activeElement);
    old.replaceWith(el);
    if (focused) el.querySelector('summary, button, a')?.focus();
  };
  const swap = (next) => {
    const fresh = parts(next).map((el) => [el, el.outerHTML]);
    const sameParts = fresh.map(([el]) => el.id).join() === [...seen.keys()].join();
    if (sameParts) for (const [el, html] of fresh) if (seen.get(el.id) !== html) replace(document.getElementById(el.id), el);
    if (!sameParts) document.querySelector('main').replaceWith(next.querySelector('main'));
    seen = new Map(fresh.map(([el, html]) => [el.id, html]));
  };
  const tick = async () => {
    try {
      const res = await fetch(url);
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
