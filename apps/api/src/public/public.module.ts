import { Body, Controller, Get, HttpCode, Module, NotFoundException, Param, Post, StreamableFile } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { Public } from '../common/auth.js';
import { ApiZodBody } from '../common/zod.js';
import { InjectDb, type Database } from '../db/db.module.js';
import { invoiceItems, invoices, organizations, paymentLinks } from '../db/schema.js';
import { renderInvoicePdf } from '../invoices/invoice-pdf.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { PaymentsService } from '../payments/payments.service.js';

/**
 * What a payer sees. Invoices are addressed by an unguessable token rather than their id,
 * and responses expose only what belongs on the printed invoice.
 */
@ApiTags('public')
@Controller('public')
export class PublicController {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly payments: PaymentsService,
  ) {}

  @Public()
  @Get('invoices/:token')
  async invoice(@Param('token') token: string) {
    const inv = await this.findInvoice(token);
    const org = await this.db.query.organizations.findFirst({ where: eq(organizations.id, inv.orgId) });
    return {
      number: inv.number,
      status: inv.status,
      currency: inv.currency,
      issueDate: inv.issueDate,
      dueDate: inv.dueDate,
      notes: inv.notes,
      subtotal: inv.subtotal,
      taxTotal: inv.taxTotal,
      total: inv.total,
      amountPaid: inv.amountPaid,
      amountDue: Math.max(inv.total - inv.amountPaid, 0),
      paidAt: inv.paidAt,
      items: inv.items.map(({ description, quantity, unitPrice, taxRateBps, lineSubtotal }) => ({
        description,
        quantity,
        unitPrice,
        taxRateBps,
        lineSubtotal,
      })),
      customer: { name: inv.customer.name },
      merchant: { name: org!.name, vatNumber: org!.vatNumber, address: org!.address },
    };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post('invoices/:token/checkout')
  checkoutInvoice(@Param('token') token: string) {
    return this.payments.checkoutInvoice(token);
  }

  @Public()
  @Get('invoices/:token/pdf')
  async pdf(@Param('token') token: string) {
    const inv = await this.findInvoice(token);
    if (inv.status === 'draft') throw new NotFoundException('Invoice not found');
    const org = await this.db.query.organizations.findFirst({ where: eq(organizations.id, inv.orgId) });
    const buf = await renderInvoicePdf(inv, { name: org!.name, vatNumber: org!.vatNumber, address: org!.address });
    return new StreamableFile(buf, { type: 'application/pdf', disposition: `inline; filename="${inv.number}.pdf"` });
  }

  @Public()
  @Get('links/:slug')
  async link(@Param('slug') slug: string) {
    const link = await this.db.query.paymentLinks.findFirst({ where: eq(paymentLinks.slug, slug) });
    if (!link) throw new NotFoundException('Payment link not found');
    const org = await this.db.query.organizations.findFirst({ where: eq(organizations.id, link.orgId) });
    return {
      title: link.title,
      description: link.description,
      amount: link.amount,
      currency: link.currency,
      active: link.active,
      merchant: { name: org!.name },
    };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post('links/:slug/checkout')
  @ApiZodBody(z.object({ email: z.email().nullable().optional() }))
  checkoutLink(@Param('slug') slug: string, @Body({ schema: z.object({ email: z.email().nullable().optional() }) }) body: { email?: string | null }) {
    return this.payments.checkoutLink(slug, body.email);
  }

  private async findInvoice(token: string) {
    const inv = await this.db.query.invoices.findFirst({
      where: eq(invoices.publicToken, token),
      with: { customer: true, items: { orderBy: asc(invoiceItems.position) } },
    });
    // Drafts are private until the merchant sends them.
    if (!inv || inv.status === 'draft') throw new NotFoundException('Invoice not found');
    return inv;
  }
}

@Module({ imports: [PaymentsModule], controllers: [PublicController] })
export class PublicModule {}
