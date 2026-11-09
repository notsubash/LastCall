import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { jobClosed, jobLink, parseJobList, type JobSource } from './jobs';

const FETCHED_AT = new Date('2026-11-05T08:30:00Z');
const GREENHOUSE_JOB = '8917177002';
const LEVER_JOB = '2a55d6c9-c564-443a-be3e-a3851db5a93b';
const ASHBY_JOB = '1fc309c8-da20-4ff2-84c7-8b863ece2b0a';
const SR_JOB = '744000158320111';
const RECRUITEE_JOB = 'technical-writer-customer-education';

/** Real captures (test/fixtures/checkers/jobs), trimmed to the fields that matter, read as the fetcher hands them over. */
function fixture(name: string): { status: number; body: string } {
  const file = JSON.parse(readFileSync(new URL(`../../../test/fixtures/checkers/jobs/${name}.json`, import.meta.url), 'utf8'));
  return { status: file.status, body: file.body };
}

describe('jobLink', () => {
  it.each([
    ['https://boards.greenhouse.io/acme/jobs/123', 'greenhouse', 'https://boards-api.greenhouse.io/v1/boards/acme/jobs', '123'],
    ['https://job-boards.greenhouse.io/acme/jobs/123', 'greenhouse', 'https://boards-api.greenhouse.io/v1/boards/acme/jobs', '123'],
    ['https://boards.greenhouse.io/acme?gh_jid=123', 'greenhouse', 'https://boards-api.greenhouse.io/v1/boards/acme/jobs', '123'],
    [`https://jobs.lever.co/acme/${LEVER_JOB}`, 'lever', 'https://api.lever.co/v0/postings/acme?mode=json', LEVER_JOB],
    [`https://jobs.lever.co/acme/${LEVER_JOB}/apply`, 'lever', 'https://api.lever.co/v0/postings/acme?mode=json', LEVER_JOB],
    [`https://jobs.eu.lever.co/acme/${LEVER_JOB}`, 'lever', 'https://api.eu.lever.co/v0/postings/acme?mode=json', LEVER_JOB],
    [`https://jobs.ashbyhq.com/acme/${ASHBY_JOB}`, 'ashby', 'https://api.ashbyhq.com/posting-api/job-board/acme', ASHBY_JOB],
    [`https://jobs.ashbyhq.com/acme/${ASHBY_JOB}/application`, 'ashby', 'https://api.ashbyhq.com/posting-api/job-board/acme', ASHBY_JOB],
    [`https://jobs.smartrecruiters.com/Acme/${SR_JOB}-senior-engineer`, 'smartrecruiters', `https://api.smartrecruiters.com/v1/companies/Acme/postings/${SR_JOB}`, SR_JOB],
    [`https://jobs.smartrecruiters.com/Acme/${SR_JOB}`, 'smartrecruiters', `https://api.smartrecruiters.com/v1/companies/Acme/postings/${SR_JOB}`, SR_JOB],
    [`https://acme.recruitee.com/o/${RECRUITEE_JOB}`, 'recruitee', 'https://acme.recruitee.com/api/offers/', RECRUITEE_JOB],
    [`https://acme.recruitee.com/o/${RECRUITEE_JOB}/c/new`, 'recruitee', 'https://acme.recruitee.com/api/offers/', RECRUITEE_JOB],
  ])('%s', (url, source, listUrl, jobId) => {
    expect(jobLink(new URL(url))).toEqual({ source, listUrl, jobId });
  });

  it.each([
    ['a board page, no job', 'https://boards.greenhouse.io/acme'],
    ['a Lever board page', 'https://jobs.lever.co/acme'],
    ['an Ashby board page', 'https://jobs.ashbyhq.com/acme'],
    ['a Lever path that is not a job ID', 'https://jobs.lever.co/acme/teams'],
    ['gh_jid on a company domain: the URL names no board', 'https://careers.acme.com/positions/1?gh_jid=123'],
    ['a look-alike host', 'https://jobs.lever.co.evil.test/acme/2a55d6c9-c564-443a-be3e-a3851db5a93b'],
    ['a SmartRecruiters company page', 'https://jobs.smartrecruiters.com/Acme'],
    ['a SmartRecruiters path that is not a posting ID', 'https://jobs.smartrecruiters.com/Acme/about-us'],
    ['a Recruitee board page', 'https://acme.recruitee.com/'],
    ["Recruitee's own site", 'https://recruitee.com/o/something'],
    ['a Recruitee look-alike', 'https://acme.recruitee.com.evil.test/o/x'],
  ])('%s is not a job link', (_, url) => {
    expect(jobLink(new URL(url))).toBeUndefined();
  });
});

describe('parseJobList', () => {
  const cases: [JobSource, string, string][] = [
    ['greenhouse', 'greenhouse-list', GREENHOUSE_JOB],
    ['lever', 'lever-list', LEVER_JOB],
    ['ashby', 'ashby-list', ASHBY_JOB],
  ];

  it.each(cases)('%s: a listed job is open', (source, name, jobId) => {
    expect(parseJobList(source, fixture(name), jobId, FETCHED_AT)).toEqual({
      tier: 1,
      source,
      says: 'available',
      detail: 'job open',
      rawExcerpt: `listed among 5 open jobs: ${jobId}`,
      fetchedAt: FETCHED_AT,
    });
  });

  it.each(cases)('%s: a job not on the list says nothing yet (it may be unlisted)', (source, name) => {
    expect(parseJobList(source, fixture(name), 'not-a-listed-job', FETCHED_AT)).toMatchObject({
      tier: 1,
      source,
      says: 'none',
      detail: 'not on the open jobs list',
    });
  });

  it.each([
    ['greenhouse', 'greenhouse-no-board'],
    ['lever', 'lever-no-board'],
    ['ashby', 'ashby-no-board'],
  ] as [JobSource, string][])('%s: an unknown board is an API error, never closed', (source, name) => {
    expect(parseJobList(source, fixture(name), '1', FETCHED_AT)).toMatchObject({ says: 'none', detail: 'HTTP 404' });
  });

  it.each([
    ['greenhouse', 'not json'],
    ['greenhouse', '{"jobs":"nope"}'],
    ['greenhouse', '[]'],
    ['lever', '{"ok":false}'],
    ['ashby', '{}'],
  ] as [JobSource, string][])('%s: an unreadable body %s is none', (source, body) => {
    expect(parseJobList(source, { status: 200, body }, '1', FETCHED_AT)).toMatchObject({ says: 'none', detail: 'unreadable list' });
  });

  it('an ID is matched as text, so a numeric Greenhouse ID still matches', () => {
    const body = JSON.stringify({ jobs: [{ id: 123 }] });
    expect(parseJobList('greenhouse', { status: 200, body }, '123', FETCHED_AT).says).toBe('available');
  });
});

describe('SmartRecruiters: one posting, read by its ID', () => {
  it('an active posting is open', () => {
    expect(parseJobList('smartrecruiters', fixture('smartrecruiters-open'), SR_JOB, FETCHED_AT)).toEqual({
      tier: 1,
      source: 'smartrecruiters',
      says: 'available',
      detail: 'job open',
      rawExcerpt: `active posting: ${SR_JOB}`,
      fetchedAt: FETCHED_AT,
    });
  });

  it.each(['smartrecruiters-closed', 'smartrecruiters-404'])('%s is unlisted: closed only if its page is gone too', (name) => {
    expect(parseJobList('smartrecruiters', fixture(name), SR_JOB, FETCHED_AT)).toMatchObject({ says: 'none', detail: 'not on the open jobs list' });
  });

  it("another company's posting (HTTP 400) is an API error, never closed", () => {
    expect(parseJobList('smartrecruiters', fixture('smartrecruiters-400'), SR_JOB, FETCHED_AT)).toMatchObject({ says: 'none', detail: 'HTTP 400' });
  });

  it('an answer about a different posting is unreadable', () => {
    expect(parseJobList('smartrecruiters', fixture('smartrecruiters-open'), '744000000000002', FETCHED_AT)).toMatchObject({ says: 'none', detail: 'unreadable list' });
  });
});

describe('Recruitee: the published offers, matched by slug', () => {
  it('a listed slug is open', () => {
    expect(parseJobList('recruitee', fixture('recruitee-list'), RECRUITEE_JOB, FETCHED_AT)).toMatchObject({ says: 'available', rawExcerpt: `listed among 3 open jobs: ${RECRUITEE_JOB}` });
  });

  it.each(['recruitee-list', 'recruitee-empty'])('%s: a slug not listed says nothing yet', (name) => {
    expect(parseJobList('recruitee', fixture(name), 'not-listed', FETCHED_AT)).toMatchObject({ says: 'none', detail: 'not on the open jobs list' });
  });
});

describe('jobClosed', () => {
  it("keeps the page's tier-3 sighting, so rule 6 still confirms it, and names the job as closed", () => {
    const listed = parseJobList('lever', fixture('lever-list'), 'gone', FETCHED_AT);
    const page = { tier: 3 as const, source: 'http', says: 'gone' as const, reason: 'page gone' as const, detail: 'HTTP 404', rawExcerpt: '', fetchedAt: FETCHED_AT };
    expect(jobClosed(page, listed)).toEqual({
      tier: 3,
      source: 'http',
      says: 'gone',
      reason: 'job closed',
      detail: 'job closed',
      rawExcerpt: 'not among 5 open jobs; its page: HTTP 404',
      fetchedAt: FETCHED_AT,
    });
  });
});
