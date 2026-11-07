import type { FreezeRun } from '../actions/freeze';
import { BUSY, Layout } from './pages';

// Freeze (FR-F6): hold everything in an organization at once, for the moments a whole queue should stop.

export type FreezeOrg = { id: string; name: string; upcoming: number; frozen: number };

const LIVE_REFRESH = '2;url=/freeze';
const posts = (n: number) => (n === 1 ? '1 post' : `${n} posts`);

function runLine(run: FreezeRun): string {
  const verb = run.kind === 'freeze' ? 'held' : 'restored';
  if (!run.finished) return `${run.kind === 'freeze' ? 'Freezing' : 'Unfreezing'}: ${run.done} of ${run.total} ${verb}.`;
  const parts = [`${run.done} of ${posts(run.total)} ${verb}.`];
  if (run.cancelled) parts.push('Cancelled.');
  if (run.skipped > 0) parts.push(`${posts(run.skipped)} left as ${run.skipped === 1 ? 'it was' : 'they were'}: see Activity.`);
  if (run.error) parts.push(run.error);
  return parts.join(' ');
}

export function FreezePage({ orgs, run, csrf }: { orgs: FreezeOrg[]; run?: FreezeRun; csrf: string }) {
  const running = run?.finished === false;
  const form = (action: string, org: string, label: string, kind: string) => (
    <form method="post" action={action} {...BUSY}>
      <input type="hidden" name="csrf" value={csrf} />
      <input type="hidden" name="org" value={org} />
      <button type="submit" class={kind} disabled={running}>
        {label}
      </button>
    </form>
  );
  return (
    <Layout title="Freeze · Lastcall" nav="freeze" {...(running && { refresh: LIVE_REFRESH })}>
      <h1>Freeze</h1>
      <p>
        Freeze moves every post an organization has scheduled in the next 30 days to your Buffer drafts with a <code>held: frozen</code> tag, so those posts don’t
        publish. Unfreeze puts them back at their times. Posts you change in Buffer while they’re frozen stay as you left them, and posts held for another reason
        stay held.
      </p>
      {run && (
        <div id="live-run" class="notice run">
          <p role="status" data-say>
            {runLine(run)}
          </p>
          {running && <progress value={run.done} max={run.total} aria-label="Posts done so far" />}
        </div>
      )}
      {running && (
        <form id="live-cancel" method="post" action="/freeze/cancel">
          <input type="hidden" name="csrf" value={csrf} />
          <button type="submit" disabled={run.cancelled}>
            {run.cancelled ? 'Cancelling after this batch' : 'Cancel'}
          </button>
        </form>
      )}
      {orgs.length === 0 && (
        <p class="empty">
          No organizations yet. <a href="/">Reload the timeline</a> to sync.
        </p>
      )}
      <div class="wide orgs">
        {orgs.map((org) => (
          <section id={`live-org-${org.id}`} class="line">
            <span />
            <div class="org">
              <h2>{org.name}</h2>
              <p>
                {posts(org.upcoming)} upcoming, {posts(org.frozen)} frozen.
              </p>
            </div>
            <div class="aside">
              {org.upcoming > 0 && form('/freeze', org.id, `Freeze ${org.name}`, 'danger')}
              {org.frozen > 0 && form('/unfreeze', org.id, `Unfreeze ${org.name}`, 'primary')}
            </div>
          </section>
        ))}
      </div>
    </Layout>
  );
}
