import { useEffect, useLayoutEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Theme } from './kit/looks';
import { Practice } from './Practice';
import { Story } from './Story';

// Mounts the signed-out page's demo into <div id="stage">, over the server-rendered poster, and wires its Pause
// button; and the Try page's practice run into <div id="practice">. Both follow the page's theme: dark unless
// the visitor picked light (html[data-theme="light"]).

const html = document.documentElement;
const pageTheme = (): Theme => (html.dataset.theme === 'light' ? 'light' : 'dark');

function useTheme(): Theme {
  const [theme, setTheme] = useState(pageTheme);
  useEffect(() => {
    const follow = () => setTheme(pageTheme());
    const watch = new MutationObserver(follow);
    watch.observe(html, { attributes: true, attributeFilter: ['data-theme'] });
    return () => {
      watch.disconnect();
    };
  }, []);
  return theme;
}

function Demo({ frame, button }: { frame: HTMLElement; button: HTMLButtonElement | null }) {
  const theme = useTheme();
  const [paused, setPaused] = useState(false);
  useLayoutEffect(() => {
    frame.dataset.live = '';
  }, [frame]);
  useEffect(() => {
    if (!button || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const toggle = () => setPaused((p) => !p);
    button.hidden = false;
    button.addEventListener('click', toggle);
    return () => button.removeEventListener('click', toggle);
  }, [button]);
  useEffect(() => {
    if (!button) return;
    button.setAttribute('aria-pressed', String(paused));
    const label = button.querySelector('.demo-pause-label');
    if (label) label.textContent = paused ? 'Play demo' : 'Pause demo';
  }, [button, paused]);
  return <Story theme={theme} still={paused} />;
}

function PracticeRun({ frame }: { frame: HTMLElement }) {
  const theme = useTheme();
  useLayoutEffect(() => {
    frame.dataset.live = '';
  }, [frame]);
  return <Practice theme={theme} />;
}

const stage = document.getElementById('stage');
if (stage?.parentElement) createRoot(stage).render(<Demo frame={stage.parentElement} button={document.getElementById('demo-pause') as HTMLButtonElement | null} />);
const practice = document.getElementById('practice');
if (practice?.parentElement) createRoot(practice).render(<PracticeRun frame={practice.parentElement} />);
