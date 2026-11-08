import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// The signed-out page's demo, built from src/demo-stage by `npm run build:demo` and committed, so the server needs no
// build step: one script, two stylesheets (the scene's and the Stageshow kit's), and the poster both designs show
// before (and without) the script.
const file = (name: string) => readFileSync(new URL(`./static/${name}`, import.meta.url));
const version = (body: Buffer) => createHash('sha256').update(body).digest('hex').slice(0, 10);

export const DEMO_JS = file('demo.js');
export const DEMO_CSS = file('demo.css');
export const DEMO_KIT_CSS = file('kit/stageshow.css');
export const DEMO_POSTER = file('demo-poster.html').toString('utf8');
/** Versioned by content, so they can be cached forever. */
export const DEMO_JS_URL = `/demo.js?v=${version(DEMO_JS)}`;
export const DEMO_CSS_URL = `/demo.css?v=${version(DEMO_CSS)}`;
export const DEMO_KIT_CSS_URL = `/kit/stageshow.css?v=${version(DEMO_KIT_CSS)}`;
