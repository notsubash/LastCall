/** What a checker found. Checkers return evidence; only the verdict engine decides (ADR-0004). */
type Says = 'available' | 'unavailable' | 'gone' | 'moved' | 'none';
export type Reason =
  | 'sold out'
  | 'job closed'
  | 'event cancelled'
  | 'event sold out'
  | 'page gone'
  | 'page moved'
  | 'video removed';
/** Informational only: shown and notified, never a reason to hold. */
export type Notice = 'event postponed' | 'event rescheduled' | 'event moved online' | 'event date passed';

/** A failed fetch's error (fetcher.ts), as stored in an evidence detail and a Can't check reason, in words. */
const FETCH_FAILURES: Record<string, string> = {
  rate_limited: 'the site asked Lastcall to slow down, so it waits before checking again',
  timeout: 'the site took more than 10 seconds to answer',
  network: 'the site couldn’t be reached',
  blocked: 'the site blocks automated checks',
  oversized: 'the page is larger than 2 MB',
  too_many_redirects: 'the link redirects more than 5 times',
  private_address: 'the link points to a private network address',
};

/** A verdict reason or evidence detail as a person reads it: a fetch error code in words, anything else as it is. */
export const reasonWords = (reason: string): string => FETCH_FAILURES[reason] ?? reason;

export type Evidence = {
  tier: 1 | 2 | 3 | 4;
  source: string;
  says: Says;
  reason?: Reason;
  notice?: Notice;
  detail: string;
  rawExcerpt: string;
  fetchedAt: Date;
};
