import { ACTIVITY } from './css/activity';
import { BASE } from './css/base';
import { COVERAGE } from './css/coverage';
import { HOME } from './css/home';
import { SETTINGS } from './css/settings';
import { TIMELINE } from './css/timeline';

/** One stylesheet for every page: the shared system (css/base.ts), then each page's own rules. */
export const STYLE = BASE + TIMELINE + SETTINGS + COVERAGE + HOME + ACTIVITY;
