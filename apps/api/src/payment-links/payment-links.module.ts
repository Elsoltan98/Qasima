import { Body, Controller, Get, Injectable, Module, NotFoundException, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { and, desc, eq, sql } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { CurrentUser, type AuthUser } from '../common/auth.js';
import { ApiZodBody, moneyInput, uuidParam } from '../common/zod.js';
import { InjectDb, type Database } from '../db/db.module.js';
import { organizations, paymentLinks } from '../db/schema.js';

const createSchema = z.object({
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).nullable().optional(),
  amount: moneyInput.refine((v) => v >= 100, 'Minimum amount is 1.00'),
});
const updateSchema = z.object({
  title: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  active: z.boolean().optional(),
});

@Injectable()
export class PaymentLinksService {
  constructor(@InjectDb() private readonly db: Database) {}

  list(orgId: string) {
    return this.db
      .select({
        id: paymentLinks.id,
        title: paymentLinks.title,
        description: paymentLinks.description,
        amount: paymentLinks.amount,
        currency: paymentLinks.currency,
        slug: paymentLinks.slug,
        active: paymentLinks.active,
        createdAt: paymentLinks.createdAt,
        // Raw, table-qualified names: inside a correlated subquery an unqualified "id" would bind to the inner table.
        paidCount: sql<number>`(select count(*)::int from payments p where p.payment_link_id = "payment_links"."id" and p.status in ('succeeded','partially_refunded','refunded'))`,
        collected: sql<number>`(select coalesce(sum(p.amount - p.amount_refunded),0)::int from payments p where p.payment_link_id = "payment_links"."id" and p.status in ('succeeded','partially_refunded','refunded'))`,
      })
      .from(paymentLinks)
      .where(eq(paymentLinks.orgId, orgId))
      .orderBy(desc(paymentLinks.createdAt));
  }

  async create(orgId: string, dto: z.infer<typeof createSchema>) {
    const org = await this.db.query.organizations.findFirst({ where: eq(organizations.id, orgId) });
    const [link] = await this.db
      .insert(paymentLinks)
      .values({ ...dto, orgId, currency: org!.currency, slug: randomBytes(9).toString('base64url') })
      .returning();
    return link;
  }

  async update(orgId: string, id: string, dto: z.infer<typeof updateSchema>) {
    const [link] = await this.db
      .update(paymentLinks)
      .set(dto)
      .where(and(eq(paymentLinks.orgId, orgId), eq(paymentLinks.id, id)))
      .returning();
    if (!link) throw new NotFoundException('Payment link not found');
    return link;
  }
}

@ApiTags('payment links')
@ApiBearerAuth()
@Controller('payment-links')
export class PaymentLinksController {
  constructor(private readonly svc: PaymentLinksService) {}

  @Get()
  list(@CurrentUser() u: AuthUser) {
    return this.svc.list(u.orgId);
  }

  @Post()
  @ApiZodBody(createSchema)
  create(@CurrentUser() u: AuthUser, @Body({ schema: createSchema }) dto: z.infer<typeof createSchema>) {
    return this.svc.create(u.orgId, dto);
  }

  @Patch(':id')
  @ApiZodBody(updateSchema)
  update(
    @CurrentUser() u: AuthUser,
    @Param('id', { schema: uuidParam }) id: string,
    @Body({ schema: updateSchema }) dto: z.infer<typeof updateSchema>,
  ) {
    return this.svc.update(u.orgId, id, dto);
  }
}

@Module({ controllers: [PaymentLinksController], providers: [PaymentLinksService] })
export class PaymentLinksModule {}
