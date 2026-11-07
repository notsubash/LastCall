import { Hono, type Context } from 'hono';
import { REFRESH_ALERT_OVER } from '../auth/tokenOwner';
import { budgetState, type Window } from '../core/budget/budget';
import { checkerRates, recentErrors, userRequests } from '../db/operator';
import { checkDueLinks } from '../scheduler/checkJob';
import { budgetInputs } from '../scheduler/tick';
import type { AppDeps } from './app';
import { Layout, utcTime } from './pages';
import { csrfToken, readSession, verifyCsrf } from './session';

// The operator page (spec §11 Operability, W5.9): the request budget, refresh counts (TS-9), checker success, errors,
// per-user use, and "Check now". The demo toggles are public (FR-I1). Anyone but the operator gets a 404.

/** Non-negotiable 8: the target per user per day. */
const USER_DAILY_TARGET = 12;
const WINDOW_LABEL: [Window, string][] = [
  ['m15', '15 minutes'],
  ['h24', '24 hours'],
  ['d30', '30 days'],
];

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
    const inputs = budgetInputs(deps.db, deps.now());
    const ledger = budgetState({ ...inputs, header: {} });
    const rates = checkerRates(deps.db, deps.now());
    const errors = recentErrors(deps.db);
    const users = userRequests(deps.db, deps.now());
    return c.html(
      <Layout title="Operator · Lastcall" nav="operator">
        <h1>Operator</h1>
        <h2>Requests</h2>
        <table>
          <thead>
            <tr>
              {['Window', 'Ledger', 'Buffer says used', 'Limit'].map((column) => (
                <th scope="col">{column}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {WINDOW_LABEL.map(([w, label]) => {
              const header = inputs.header[w];
              return (
                <tr>
                  <td>{label}</td>
                  <td>{ledger[w].used}</td>
                  <td>{header ? header.quota - header.remaining : 'not reported'}</td>
                  <td>{header?.quota ?? ledger[w].limit}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <h2>Requests per user, 24 hours</h2>
        {users.length === 0 ? (
          <p>No requests in the last 24 hours.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th scope="col">User</th>
                <th scope="col">Requests</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr>
                  <td>{u.userId === null ? 'No user' : `User ${u.userId}`}</td>
                  <td>{u.requests > USER_DAILY_TARGET ? `${u.requests}, over target` : u.requests}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <h2>Checker success by host, 24 hours</h2>
        {rates.length === 0 ? (
          <p>No checks in the last 24 hours.</p>
        ) : (
          <table>
            <thead>
              <tr>
                {['Host', 'Checks', 'Read'].map((column) => (
                  <th scope="col">{column}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rates.map((r) => (
                <tr>
                  <td>{r.host}</td>
                  <td>{r.checks}</td>
                  <td>{Math.round(r.success * 100)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <h2>Errors</h2>
        {errors.length === 0 ? (
          <p>No errors.</p>
        ) : (
          <ul class="log">
            {errors.map((e) => (
              <li>
                <span>{utcTime(new Date(e.at))}</span> {e.userId === null ? '' : `user ${e.userId}, `}
                {e.message}
              </li>
            ))}
          </ul>
        )}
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
          <button type="submit" class="primary">
            Check now
          </button>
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
