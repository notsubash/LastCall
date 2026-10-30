/** Non-negotiable 1: Lastcall never publishes. */
const PUBLISH_MODES = /shareNow|shareNext/;
/** Non-negotiable 1: never restore to a time within 10 minutes of now. */
const MIN_DUE_LEAD_MS = 10 * 60_000;

export class UnsafeRequestError extends Error {
  override name = 'UnsafeRequestError';
}

export type GuardContext = {
  now: Date;
  /** Post IDs this user's sign-in created. Only these may be deleted. */
  deletableIds: ReadonlySet<string>;
};

/** Throws before anything is sent if the request could publish, move a post into the past, or delete a post Lastcall did not create. */
export function assertSafe(document: string, variables: unknown, ctx: GuardContext): void {
  if (PUBLISH_MODES.test(document) || leaves(variables).some((v) => typeof v === 'string' && PUBLISH_MODES.test(v))) {
    throw new UnsafeRequestError('Refused: request contains a publish mode');
  }

  if (/^\s*mutation\b/.test(document)) {
    const earliest = ctx.now.getTime() + MIN_DUE_LEAD_MS;
    for (const dueAt of valuesUnder('dueAt', variables)) {
      const time = typeof dueAt === 'string' ? Date.parse(dueAt) : Number.NaN;
      if (Number.isNaN(time) || time < earliest) {
        throw new UnsafeRequestError('Refused: dueAt is not a date at least 10 minutes ahead');
      }
    }
  }

  if (document.includes('deletePost')) {
    // Fails closed: with no values, or any value that is not a string in the set, nothing is sent.
    // A number would be coerced to a string ID by GraphQL, so it is refused too.
    const ids = leaves(variables);
    if (ids.length === 0 || !ids.every((id) => typeof id === 'string' && ctx.deletableIds.has(id))) {
      throw new UnsafeRequestError('Refused: deletePost for a post Lastcall did not create');
    }
  }
}

/** Every scalar in a JSON-shaped value, at any depth. Object keys are not included. */
function leaves(value: unknown): unknown[] {
  if (Array.isArray(value)) return value.flatMap(leaves);
  if (value !== null && typeof value === 'object') return Object.values(value).flatMap(leaves);
  return [value];
}

/** Every value stored under `key`, at any depth. */
function valuesUnder(key: string, value: unknown): unknown[] {
  if (Array.isArray(value)) return value.flatMap((v) => valuesUnder(key, v));
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).flatMap(([k, v]) => [...(k === key ? [v] : []), ...valuesUnder(key, v)]);
  }
  return [];
}
