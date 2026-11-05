import type { FreezeRun } from '../actions/freeze';
import { Layout } from './pages';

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
  const form = (action: string, org: string, label: string) => (
    <form method="post" action={action}>
      <input type="hidden" name="csrf" value={csrf} />
      <input type="hidden" name="org" value={org} />
      <button type="submit" disabled={running}>
        {label}
      </button>
    </form>
  );
  return (
    <Layout title="Freeze · Lastcall" {...(running && { refresh: LIVE_REFRESH })}>
      <nav>
        <a href="/">Timeline</a>
        <a href="/activity">Activity</a>
      </nav>
      <h2>Freeze</h2>
      <p>
        Freeze moves every upcoming post in an organization to your Buffer drafts with a <code>held: frozen</code> tag, so those posts don't publish. Unfreeze
        puts them back at their times. Posts you changed in Buffer stay as you left them, and posts held for another reason stay held.
      </p>
      {run && (
        <p class="notice" role="status">
          {runLine(run)}
        </p>
      )}
      {running && (
        <form method="post" action="/freeze/cancel">
          <input type="hidden" name="csrf" value={csrf} />
          <button type="submit" disabled={run.cancelled}>
            {run.cancelled ? 'Cancelling after this batch' : 'Cancel'}
          </button>
        </form>
      )}
      {orgs.length === 0 && <p>No organizations yet. Reload the timeline to sync.</p>}
      {orgs.map((org) => (
        <section>
          <h3>{org.name}</h3>
          <p>
            {posts(org.upcoming)} upcoming, {posts(org.frozen)} frozen.
          </p>
          {org.upcoming > 0 && form('/freeze', org.id, `Freeze ${org.name}`)}
          {org.frozen > 0 && form('/unfreeze', org.id, `Unfreeze ${org.name}`)}
        </section>
      ))}
    </Layout>
  );
}
