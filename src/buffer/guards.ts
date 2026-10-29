/** Non-negotiable 1: Lastcall never publishes. */
const PUBLISH_MODES = /shareNow|shareNext/;

export class UnsafeRequestError extends Error {
  override name = 'UnsafeRequestError';
}

/** Throws if a publish mode appears in the document or in any string value nested in variables (keys aren't scanned). */
export function assertSafe(document: string, variables: unknown): void {
  if (PUBLISH_MODES.test(document) || containsPublishMode(variables)) {
    throw new UnsafeRequestError('Refused: request contains a publish mode');
  }
}

function containsPublishMode(value: unknown): boolean {
  if (typeof value === 'string') return PUBLISH_MODES.test(value);
  if (Array.isArray(value)) return value.some(containsPublishMode);
  if (value !== null && typeof value === 'object') return Object.values(value).some(containsPublishMode);
  return false;
}
