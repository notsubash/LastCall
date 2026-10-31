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
