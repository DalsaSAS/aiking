import { describe, expect, it } from '@jest/globals';
import {
  formatSetterNames,
  mergeUniqueSetterNames,
  parseSetterNames,
  routeHasSetter,
  routeMatchesAnySetter,
} from './setters';

describe('setters helpers', () => {
  it('parses comma-separated setter names and deduplicates case-insensitively', () => {
    expect(parseSetterNames('Lorenzo, Marco , lorenzo , , Anna')).toEqual([
      'Lorenzo',
      'Marco',
      'Anna',
    ]);
    expect(parseSetterNames('')).toEqual([]);
    expect(parseSetterNames(undefined)).toEqual([]);
  });

  it('formats multiple setter names cleanly', () => {
    expect(formatSetterNames(['Lorenzo', ' Marco ', 'lorenzo'])).toBe(
      'Lorenzo, Marco'
    );
    expect(formatSetterNames([])).toBe('');
  });

  it('merges unique setter names across groups preserving first casing', () => {
    expect(
      mergeUniqueSetterNames(['Lorenzo', 'Marco'], ['marco', 'Anna, Giulia'])
    ).toEqual(['Lorenzo', 'Marco', 'Anna', 'Giulia']);
  });

  it('matches individual setters inside multi-setter routes', () => {
    expect(routeHasSetter('Lorenzo, Marco', 'marco')).toBe(true);
    expect(routeHasSetter('Lorenzo, Marco', '  LORENZO ')).toBe(true);
    expect(routeHasSetter('Lorenzo, Marco', 'Anna')).toBe(false);
    expect(routeHasSetter('Lorenzo, Marco', '')).toBe(false);

    const targets = new Set(['anna', 'marco']);
    expect(routeMatchesAnySetter('Lorenzo, Marco', targets)).toBe(true);
    expect(routeMatchesAnySetter('Lorenzo', targets)).toBe(false);
  });
});
