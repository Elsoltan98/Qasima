import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { formatMinor } from '../common/money.js';
import { encodeZatcaQr } from '../zatca/tlv.js';

export interface PdfInvoice {
  number: string;
  status: string;
  currency: string;
  issueDate: string;
  dueDate: string;
  notes: string | null;
  subtotal: number;
  taxTotal: number;
  total: number;
  amountPaid: number;
  createdAt: Date;
  items: { description: string; quantity: number; unitPrice: number; taxRateBps: number; lineSubtotal: number }[];
  customer: { name: string; email: string | null; vatNumber: string | null };
}
export interface PdfSeller {
  name: string;
  vatNumber: string | null;
  address: string | null;
}

const INK = '#1b2420';
const MUTED = '#6b7570';
const RULE = '#dfe3e0';
const ACCENT = '#0e4d45';

/** Renders an A4 tax invoice. The QR carries the KSA simplified-invoice TLV fields when the seller has a VAT number. */
export async function renderInvoicePdf(inv: PdfInvoice, seller: PdfSeller): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: `Invoice ${inv.number}`, Author: seller.name } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const left = 50;
  const right = doc.page.width - 50;
  const width = right - left;

  // Header
  doc.fillColor(ACCENT).font('Helvetica-Bold').fontSize(22).text(seller.vatNumber ? 'Tax invoice' : 'Invoice', left, 50);
  doc.fillColor(INK).font('Helvetica').fontSize(10).text(inv.number, left, 80);
  doc.font('Helvetica-Bold').fontSize(11).text(seller.name, left, 50, { width, align: 'right' });
  doc.font('Helvetica').fillColor(MUTED).fontSize(9);
  if (seller.address) doc.text(seller.address, { width, align: 'right' });
  if (seller.vatNumber) doc.text(`VAT no. ${seller.vatNumber}`, { width, align: 'right' });

  // Parties and dates
  const y0 = 130;
  doc.fillColor(MUTED).fontSize(9).text('Billed to', left, y0);
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(11).text(inv.customer.name, left, y0 + 14);
  doc.font('Helvetica').fontSize(9).fillColor(MUTED);
  if (inv.customer.email) doc.text(inv.customer.email);
  if (inv.customer.vatNumber) doc.text(`VAT no. ${inv.customer.vatNumber}`);

  const meta: [string, string][] = [
    ['Issue date', inv.issueDate],
    ['Due date', inv.dueDate],
    ['Currency', inv.currency],
  ];
  meta.forEach(([k, v], i) => {
    doc.fillColor(MUTED).fontSize(9).text(k, right - 200, y0 + i * 16, { width: 90 });
    doc.fillColor(INK).text(v, right - 110, y0 + i * 16, { width: 110, align: 'right' });
  });

  // Line items
  let y = 220;
  const cols = { desc: left, qty: left + 270, price: left + 320, tax: left + 400, amount: left + 440 };
  doc.moveTo(left, y).lineTo(right, y).strokeColor(RULE).stroke();
  y += 8;
  doc.fillColor(MUTED).fontSize(9);
  doc.text('Description', cols.desc, y);
  doc.text('Qty', cols.qty, y, { width: 40, align: 'right' });
  doc.text('Unit price', cols.price, y, { width: 70, align: 'right' });
  doc.text('VAT', cols.tax, y, { width: 36, align: 'right' });
  doc.text('Amount', cols.amount, y, { width: right - cols.amount, align: 'right' });
  y += 18;
  doc.moveTo(left, y).lineTo(right, y).strokeColor(RULE).stroke();
  y += 8;

  doc.fillColor(INK).fontSize(10);
  for (const item of inv.items) {
    const h = doc.heightOfString(item.description, { width: 260 });
    if (y + h > doc.page.height - 200) {
      doc.addPage();
      y = 50;
    }
    doc.text(item.description, cols.desc, y, { width: 260 });
    doc.text(String(item.quantity), cols.qty, y, { width: 40, align: 'right' });
    doc.text(formatMinor(item.unitPrice), cols.price, y, { width: 70, align: 'right' });
    doc.text(`${item.taxRateBps / 100}%`, cols.tax, y, { width: 36, align: 'right' });
    doc.text(formatMinor(item.lineSubtotal), cols.amount, y, { width: right - cols.amount, align: 'right' });
    y += Math.max(h, 14) + 8;
  }
  doc.moveTo(left, y).lineTo(right, y).strokeColor(RULE).stroke();
  y += 12;

  // Totals
  const totals: [string, string, boolean][] = [
    ['Subtotal', formatMinor(inv.subtotal), false],
    ['VAT', formatMinor(inv.taxTotal), false],
    [`Total (${inv.currency})`, formatMinor(inv.total), true],
  ];
  if (inv.amountPaid > 0) totals.push(['Paid', formatMinor(inv.amountPaid), false]);
  for (const [label, value, strong] of totals) {
    doc.font(strong ? 'Helvetica-Bold' : 'Helvetica').fontSize(strong ? 12 : 10);
    doc.fillColor(strong ? INK : MUTED).text(label, right - 220, y, { width: 120 });
    doc.fillColor(INK).text(value, right - 100, y, { width: 100, align: 'right' });
    y += strong ? 22 : 16;
  }

  // QR + notes
  if (seller.vatNumber) {
    const payload = encodeZatcaQr({
      sellerName: seller.name,
      vatNumber: seller.vatNumber,
      timestamp: inv.createdAt,
      total: (inv.total / 100).toFixed(2),
      vatTotal: (inv.taxTotal / 100).toFixed(2),
    });
    const png = await QRCode.toBuffer(payload, { margin: 0, width: 220, errorCorrectionLevel: 'M' });
    doc.image(png, left, y - 60, { width: 96 });
  }
  if (inv.notes) {
    doc.font('Helvetica').fontSize(9).fillColor(MUTED).text('Notes', left, y + 50);
    doc.fillColor(INK).text(inv.notes, left, y + 64, { width: width / 2 });
  }

  doc.fontSize(8).fillColor(MUTED).text(`${seller.name} — ${inv.number}`, left, doc.page.height - 60, { width, align: 'center' });
  doc.end();
  return done;
}
