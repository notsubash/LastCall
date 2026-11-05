import type { Evidence } from '../evidence';

// The job-board feeds (W5.3, W5.4, tier 1): each platform's public open-jobs list. Pure, like every parser.

export type JobSource = 'greenhouse' | 'lever' | 'ashby';
export type JobLink = { source: JobSource; listUrl: string; jobId: string };

const NOT_LISTED = 'not on the open jobs list';
const EXCERPT_LIMIT = 200;
const GREENHOUSE_HOSTS = ['boards.greenhouse.io', 'job-boards.greenhouse.io'];
const LEVER_API: Record<string, string> = { 'jobs.lever.co': 'api.lever.co', 'jobs.eu.lever.co': 'api.eu.lever.co' };
const ASHBY_HOST = 'jobs.ashbyhq.com';
const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

/** The feed behind a job URL, or undefined. `?gh_jid=` on a company's own domain names no board, so it isn't one. */
export function jobLink(url: URL): JobLink | undefined {
  const [board, second, third] = url.pathname.split('/').filter(Boolean);
  if (!board) return undefined;
  if (GREENHOUSE_HOSTS.includes(url.hostname)) {
    const jobId = second === 'jobs' ? third : second === undefined ? url.searchParams.get('gh_jid') : undefined;
    if (!jobId || !/^\d+$/.test(jobId)) return undefined;
    return { source: 'greenhouse', listUrl: `https://boards-api.greenhouse.io/v1/boards/${board}/jobs`, jobId };
  }
  if (!second || !UUID.test(second)) return undefined;
  const leverApi = LEVER_API[url.hostname];
  if (leverApi) return { source: 'lever', listUrl: `https://${leverApi}/v0/postings/${board}?mode=json`, jobId: second };
  if (url.hostname === ASHBY_HOST) return { source: 'ashby', listUrl: `https://api.ashbyhq.com/posting-api/job-board/${board}`, jobId: second };
  return undefined;
}

/**
 * Reads an open-jobs list. A listed job is open. One that isn't says nothing yet: Lever and Ashby jobs can be unlisted
 * and still open by link, so only the adapter, after reading the job's own page, can call it closed (`jobClosed`).
 */
export function parseJobList(source: JobSource, res: { status: number; body: string }, jobId: string, fetchedAt: Date): Evidence {
  const base = { tier: 1 as const, source, fetchedAt };
  if (res.status !== 200) return { ...base, says: 'none', detail: `HTTP ${res.status}`, rawExcerpt: res.body.slice(0, EXCERPT_LIMIT) };
  const jobs = readJobs(source, res.body);
  if (!jobs) return { ...base, says: 'none', detail: 'unreadable list', rawExcerpt: res.body.slice(0, EXCERPT_LIMIT) };
  if (jobs.some((job) => String(job.id) === jobId)) {
    return { ...base, says: 'available', detail: 'job open', rawExcerpt: `listed among ${jobs.length} open jobs: ${jobId}` };
  }
  return { ...base, says: 'none', detail: NOT_LISTED, rawExcerpt: `not among ${jobs.length} open jobs` };
}

/** Whether `parseJobList` found a readable list without the job on it. */
export const isUnlisted = (evidence: Evidence): boolean => evidence.detail === NOT_LISTED;

/**
 * The job isn't listed and its own page is gone or moved: closed, if rule 6 confirms it. It stays the tier-3 sighting it
 * is, because absence from a list proves nothing for an unlisted job, so one transient 404 must not hold a post.
 */
export function jobClosed(page: Evidence, unlisted: Evidence): Evidence {
  return { ...page, reason: 'job closed', detail: 'job closed', rawExcerpt: `${unlisted.rawExcerpt}; its page: ${page.detail}`.slice(0, EXCERPT_LIMIT) };
}

function readJobs(source: JobSource, body: string): { id?: unknown }[] | undefined {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return undefined;
  }
  const jobs = source === 'lever' ? json : (json as { jobs?: unknown } | null)?.jobs;
  return Array.isArray(jobs) ? (jobs as { id?: unknown }[]) : undefined;
}
