/** What a checker found. Checkers return evidence; only the verdict engine decides (ADR-0004). */
type Says = 'available' | 'unavailable' | 'gone' | 'moved' | 'none';

export type Evidence = {
  tier: 1 | 2 | 3 | 4;
  source: string;
  says: Says;
  reason?: string;
  detail: string;
  rawExcerpt: string;
  fetchedAt: Date;
};
