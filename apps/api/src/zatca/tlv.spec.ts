import { decodeTlv, encodeZatcaQr } from './tlv.js';

describe('encodeZatcaQr', () => {
  const input = {
    sellerName: 'قهوة وشركاه',
    vatNumber: '310122393500003',
    timestamp: new Date('2026-12-14T09:30:00.000Z'),
    total: '1150.00',
    vatTotal: '150.00',
  };

  it('round-trips all five fields, including Arabic seller names (UTF-8 byte lengths)', () => {
    const decoded = decodeTlv(encodeZatcaQr(input));
    expect(decoded).toEqual({
      1: 'قهوة وشركاه',
      2: '310122393500003',
      3: '2026-12-14T09:30:00Z',
      4: '1150.00',
      5: '150.00',
    });
  });

  it('writes the length as bytes, not characters', () => {
    const raw = Buffer.from(encodeZatcaQr(input), 'base64');
    expect(raw[0]).toBe(1);
    expect(raw[1]).toBe(Buffer.byteLength('قهوة وشركاه', 'utf8'));
  });

  it('rejects values longer than 255 bytes', () => {
    expect(() => encodeZatcaQr({ ...input, sellerName: 'x'.repeat(256) })).toThrow(/255 bytes/);
  });
});
