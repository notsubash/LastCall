import type { Reason } from '../evidence';

/** One auto-hold rule. `scopeHost` '' applies to every host. */
export type Rule = { reason: Reason; scopeHost: string; action: 'notify' | 'hold' };

/**
 * FR-F5 and §8.3: what a Stale link with this reason on this host should trigger. Hold only when a hold rule names
 * the reason for every host or for this host; anything else, including no rule at all, is Notify.
 */
export function ruleFor(rules: Rule[], reason: Reason, host: string): 'notify' | 'hold' {
  const bare = host.toLowerCase().replace(/:\d+$/, '');
  const hold = rules.some((r) => r.action === 'hold' && r.reason === reason && (r.scopeHost === '' || r.scopeHost === bare));
  return hold ? 'hold' : 'notify';
}
