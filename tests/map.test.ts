import { describe, expect, it } from 'vitest';
import { lineOfSight, mapValidationErrors, MARKET_MAP } from '../src/shared/map';

describe('Çarşı map', () => {
  it('contains exactly 21 rows and 31 columns per row', () => {
    expect(mapValidationErrors()).toEqual([]);
    expect(MARKET_MAP).toHaveLength(21);
    expect(MARKET_MAP.every(row => row.length === 31)).toBe(true);
  });

  it('blocks sight through walls and allows clear lanes', () => {
    expect(lineOfSight({ x: 1.5, y: 1.5 }, { x: 1.5, y: 2.5 })).toBe(true);
    expect(lineOfSight({ x: 1.5, y: 1.5 }, { x: 1.5, y: 20.5 })).toBe(false);
  });
});
