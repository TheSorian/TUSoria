import { describe, expect, it } from 'vitest';
import { matchesAnyExactLineFilter, matchesExactLineFilter } from '../src/utils/lineFilters.js';

describe('line map filters', () => {
  it('matches L4 and L4E as separate vehicle lines', () => {
    expect(matchesExactLineFilter('L4', 'L4')).toBe(true);
    expect(matchesExactLineFilter('L4E', 'L4')).toBe(false);
    expect(matchesExactLineFilter('L4', 'L4E')).toBe(false);
    expect(matchesExactLineFilter('L4E', 'L4E')).toBe(true);
  });

  it('matches C and LC as separate vehicle lines', () => {
    expect(matchesExactLineFilter('C', 'C')).toBe(true);
    expect(matchesExactLineFilter('LC', 'C')).toBe(false);
    expect(matchesExactLineFilter('C', 'LC')).toBe(false);
    expect(matchesExactLineFilter('LC', 'LC')).toBe(true);
  });

  it('uses exact membership for stop line lists and permits all lines when cleared', () => {
    expect(matchesAnyExactLineFilter(['L4E'], 'L4')).toBe(false);
    expect(matchesAnyExactLineFilter(['LC'], 'C')).toBe(false);
    expect(matchesAnyExactLineFilter(['L4', 'L4E'], 'L4E')).toBe(true);
    expect(matchesAnyExactLineFilter(['C', 'LC'], null)).toBe(true);
    expect(matchesAnyExactLineFilter(null, 'C')).toBe(false);
  });
});
