import { computeTotals, formatMinor, roundHalfUp } from './money.js';

describe('computeTotals', () => {
  it('computes line tax per line and sums totals', () => {
    const t = computeTotals([
      { description: 'Espresso beans 1kg', quantity: 2, unitPrice: 12_500, taxRateBps: 1500 },
      { description: 'Grinder service', quantity: 1, unitPrice: 9_999, taxRateBps: 1500 },
    ]);
    expect(t.lines[0]).toMatchObject({ position: 0, lineSubtotal: 25_000, lineTax: 3_750 });
    // 9,999 * 15% = 1,499.85 → 1,500
    expect(t.lines[1].lineTax).toBe(1_500);
    expect(t.subtotal).toBe(34_999);
    expect(t.taxTotal).toBe(5_250);
    expect(t.total).toBe(40_249);
  });

  it('handles zero-rated lines', () => {
    const t = computeTotals([{ description: 'Export', quantity: 3, unitPrice: 1_000, taxRateBps: 0 }]);
    expect(t).toMatchObject({ subtotal: 3_000, taxTotal: 0, total: 3_000 });
  });

  it('rounds half up, symmetric for negatives', () => {
    expect(roundHalfUp(2.5)).toBe(3);
    expect(roundHalfUp(-2.5)).toBe(-3);
    expect(roundHalfUp(2.49)).toBe(2);
  });

  it('formats minor units', () => {
    expect(formatMinor(115_000)).toBe('1,150.00');
    expect(formatMinor(5)).toBe('0.05');
  });
});
