import { describe, expect, it } from 'vitest';
import { ruleFor, type Rule } from './rules';

describe('ruleFor (FR-F5)', () => {
  const soldOut = (scopeHost = '', action: Rule['action'] = 'hold'): Rule => ({ reason: 'sold out', scopeHost, action });

  it.each<[string, Rule[], string, 'notify' | 'hold']>([
    ['no rules → notify', [], 'shop.example', 'notify'],
    ['an every-host hold rule → hold', [soldOut()], 'shop.example', 'hold'],
    ['a scoped rule on its host → hold', [soldOut('shop.example')], 'shop.example', 'hold'],
    ['a scoped rule on another host → notify', [soldOut('shop.example')], 'other.example', 'notify'],
    ['the host is compared without case or port', [soldOut('shop.example')], 'Shop.Example:443', 'hold'],
    ['an explicit notify rule → notify', [soldOut('', 'notify')], 'shop.example', 'notify'],
  ])('%s', (_name, rules, host, expected) => {
    expect(ruleFor(rules, 'sold out', host)).toBe(expected);
  });

  it('a rule for job closed does not apply to sold out', () => {
    expect(ruleFor([{ reason: 'job closed', scopeHost: '', action: 'hold' }], 'sold out', 'shop.example')).toBe('notify');
  });
});
