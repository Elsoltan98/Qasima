/**
 * Invoice arithmetic in integer minor units.
 *
 * Tax is computed per line and rounded half-up to the nearest minor unit, then
 * summed. This matches how most VAT regimes (including KSA) expect line-level
 * tax to appear on a tax invoice, and keeps totals reproducible.
 */
export interface LineInput {
  description: string;
  quantity: number;
  unitPrice: number; // minor units
  taxRateBps: number; // basis points, 1500 = 15%
}

export interface ComputedLine extends LineInput {
  position: number;
  lineSubtotal: number;
  lineTax: number;
}

export interface Totals {
  lines: ComputedLine[];
  subtotal: number;
  taxTotal: number;
  total: number;
}

export function roundHalfUp(value: number): number {
  return Math.sign(value) * Math.round(Math.abs(value));
}

export function computeTotals(items: LineInput[]): Totals {
  const lines = items.map((item, position) => {
    const lineSubtotal = item.quantity * item.unitPrice;
    const lineTax = roundHalfUp((lineSubtotal * item.taxRateBps) / 10_000);
    return { ...item, position, lineSubtotal, lineTax };
  });
  const subtotal = lines.reduce((s, l) => s + l.lineSubtotal, 0);
  const taxTotal = lines.reduce((s, l) => s + l.lineTax, 0);
  return { lines, subtotal, taxTotal, total: subtotal + taxTotal };
}

/** Formats minor units for documents, e.g. 115000 → "1,150.00". */
export function formatMinor(amount: number): string {
  return (amount / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
