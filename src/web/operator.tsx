import { Hono, type Context } from 'hono';
import { checkDueLinks } from '../scheduler/checkJob';
import type { AppDeps } from './app';
import { Layout } from './pages';
import { csrfToken, readSession, verifyCsrf } from './session';

// Hidden operator controls (W1.7): the demo item toggle and "Check now", plus refresh counts (TS-9). Anyone but the
// operator gets a 404.

/** TS-9: more than this many refreshes in a UTC day is flagged (expected about 24). */
const REFRESH_ALERT_OVER = 30;

type DemoState = 'in_stock' | 'sold_out';
type DemoItem = { id: string; kind: string; state: DemoState };
const STATE_LABEL: Record<DemoState, string> = { in_stock: 'In stock', sold_out: 'Sold out' };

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
    const items = deps.db.prepare("SELECT id, kind, state FROM demo_items WHERE kind = 'product' ORDER BY id").all() as DemoItem[];
    // TS-9: a count from an earlier UTC day is not today's.
    const refreshes = deps.db
      .prepare("SELECT id, CASE WHEN refreshes_day = ? THEN refreshes_today ELSE 0 END AS today FROM grants WHERE user_id IS NOT NULL ORDER BY id")
      .all(deps.now().toISOString().slice(0, 10)) as { id: number; today: number }[];
    return c.html(
      <Layout title="Operator · Lastcall">
        <h2>Demo shop</h2>
        {items.map((item) => {
          const next: DemoState = item.state === 'in_stock' ? 'sold_out' : 'in_stock';
          return (
            <form method="post" action={`/operator/demo/${item.id}`}>
              <p>
                {item.id} ({item.kind}): <strong>{STATE_LABEL[item.state]}</strong>
              </p>
              <input type="hidden" name="csrf" value={csrf} />
              <input type="hidden" name="state" value={next} />
              <button type="submit">Mark {STATE_LABEL[next].toLowerCase()}</button>
            </form>
          );
        })}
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

  operator.post('/demo/:id', async (c) => {
    const form = await operatorForm(c);
    if (form instanceof Response) return form;
    const state = form.state;
    if (state !== 'in_stock' && state !== 'sold_out') return c.text('Bad state', 400);

    const { db, config } = deps;
    const now = deps.now().toISOString();
    const updated = db.transaction(() => {
      const result = db
        .prepare("UPDATE demo_items SET state = ?, updated_at = ? WHERE id = ? AND kind = 'product'")
        .run(state, now, c.req.param('id'));
      if (result.changes === 0) return false;
      // Links to the demo shop are due at once, so the next tick sees the change.
      const due = db.prepare('UPDATE links SET next_check_at = ? WHERE match_key = ?');
      const links = db.prepare('SELECT match_key, display_url FROM links').all() as {
        match_key: string;
        display_url: string;
      }[];
      for (const link of links) {
        if (hostOf(link.display_url) === config.shopHost) due.run(now, link.match_key);
      }
      return true;
    })();
    return updated ? c.redirect('/operator', 303) : c.notFound();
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

function hostOf(url: string): string | undefined {
  try {
    return new URL(url).host; // URL lowercases the host
  } catch {
    return undefined;
  }
}
