/**
 * QR payload for KSA simplified tax invoices (ZATCA e-invoicing, phase 1):
 * five TLV fields — seller name, VAT number, timestamp, invoice total (incl. VAT)
 * and VAT total — concatenated and Base64-encoded.
 *
 * Phase 2 (integration with the FATOORA platform, XML invoices, cryptographic
 * stamps) is out of scope for this project.
 */
export interface ZatcaQrInput {
  sellerName: string;
  vatNumber: string;
  timestamp: Date;
  total: string; // e.g. "1150.00"
  vatTotal: string; // e.g. "150.00"
}

function tlv(tag: number, value: string): Buffer {
  const bytes = Buffer.from(value, 'utf8');
  if (bytes.length > 255) throw new Error(`TLV value for tag ${tag} exceeds 255 bytes`);
  return Buffer.concat([Buffer.from([tag, bytes.length]), bytes]);
}

export function encodeZatcaQr(input: ZatcaQrInput): string {
  return Buffer.concat([
    tlv(1, input.sellerName),
    tlv(2, input.vatNumber),
    tlv(3, input.timestamp.toISOString().replace(/\.\d{3}Z$/, 'Z')),
    tlv(4, input.total),
    tlv(5, input.vatTotal),
  ]).toString('base64');
}

export function decodeTlv(base64: string): Record<number, string> {
  const buf = Buffer.from(base64, 'base64');
  const out: Record<number, string> = {};
  let i = 0;
  while (i < buf.length) {
    const tag = buf[i];
    const len = buf[i + 1];
    out[tag] = buf.subarray(i + 2, i + 2 + len).toString('utf8');
    i += 2 + len;
  }
  return out;
}
