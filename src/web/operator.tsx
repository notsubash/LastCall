import { Hono, type Context } from 'hono';
import { checkDueLinks } from '../scheduler/checkJob';
import type { AppDeps } from './app';
import { Layout } from './pages';
import { csrfToken, readSession, verifyCsrf } from './session';

// Hidden operator controls (W1.7): "Check now" and refresh counts (TS-9). The demo toggles are public (FR-I1).
// Anyone but the operator gets a 404.

/** TS-9: more than this many refreshes in a UTC day is flagged (expected about 24). */
const REFRESH_ALERT_OVER = 30;

export function createOperatorApp(deps: AppDeps): Hono {
  const operator = new Hono();

  /** The operator's session, or undefined: unset OPERATOR_BUFFER_ACCOUNT_ID means nobody is the operator. */
  const operatorSession = async (c: Context) => {
    const { operatorAccountId } = deps.config;
    const session = operatorAccountId ? await readSession(c, deps) : undefined;
    return session?.user.bufferAccountId === operatorAccountId ? session : undefined;
  };

  /** The operator check (404), then the form's CSRF token (403). Returns the form, or the response to send. */
  const operatorForm = async (c: Context): Promise<Record<string, unknown> | Response> => {
    const session = await operatorSession(c);
    if (!session) return c.notFound();
    const form = await c.req.parseBody();
    const csrf = typeof form.csrf === 'string' ? form.csrf : undefined;
    const { id, sessionEpoch } = session.user;
    if (!verifyCsrf(deps.config.sessionSecret, id, sessionEpoch, csrf)) return c.text('Forbidden', 403);
    return form;
  };

  operator.get('/', async (c) => {
    const session = await operatorSession(c);
    if (!session) return c.notFound();
    const csrf = csrfToken(deps.config.sessionSecret, session.user.id, session.user.sessionEpoch);
    // TS-9: a count from an earlier UTC day is not today's.
    const refreshes = deps.db
      .prepare("SELECT id, CASE WHEN refreshes_day = ? THEN refreshes_today ELSE 0 END AS today FROM grants WHERE user_id IS NOT NULL ORDER BY id")
      .all(deps.now().toISOString().slice(0, 10)) as { id: number; today: number }[];
    return c.html(
      <Layout title="Operator · Lastcall">
        <h2>Refreshes today</h2>
        <ul>
          {refreshes.map((g) => (
            <li>
              Grant {g.id}: {g.today} refreshes today{g.today > REFRESH_ALERT_OVER ? ', Alert' : ''}
            </li>
          ))}
        </ul>
        <h2>Links</h2>
        <form method="post" action="/operator/check-now">
          <input type="hidden" name="csrf" value={csrf} />
          <button type="submit">Check now</button>
        </form>
      </Layout>,
    );
  });

  operator.post('/check-now', async (c) => {
    const form = await operatorForm(c);
    if (form instanceof Response) return form;
    const { db, fetchPage, now } = deps;
    db.prepare('UPDATE links SET next_check_at = ?').run(now().toISOString());
    await checkDueLinks({ db, fetchPage, now });
    return c.redirect('/operator', 303);
  });

  return operator;
}
