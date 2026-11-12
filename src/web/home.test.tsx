import { describe, expect, it } from 'vitest';
import { SignedOutPage } from './home';

describe('SignedOutPage platforms', () => {
  const html = String(<SignedOutPage />);
  const platforms = html.slice(html.indexOf('class="platforms"'), html.indexOf('class="platforms-note"'));

  it('names every platform it reads in words, grouped, with no marks', () => {
    for (const name of ['Shopify', 'Greenhouse', 'Lever', 'Ashby', 'SmartRecruiters', 'Recruitee', 'Luma', 'Dice', 'Tito', 'YouTube']) {
      expect(platforms).toContain(`<li>${name}</li>`);
    }
    expect(platforms).toContain('<dt>Jobs</dt>');
    expect(platforms).not.toContain('<svg');
  });

  it('still says it reads any page that describes itself', () => {
    expect(html).toContain('any page that describes its own product, event or job');
  });
});
