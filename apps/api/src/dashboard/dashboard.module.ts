import { Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { and, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { CurrentUser, type AuthUser } from '../common/auth.js';
import { ApiZodQuery } from '../common/zod.js';
import { InjectDb, type Database } from '../db/db.module.js';
import { customers, invoices, payments } from '../db/schema.js';

const querySchema = z.object({ days: z.coerce.number().int().refine((d) => [7, 30, 90].includes(d)).default(30) });
const SETTLED = ['succeeded', 'partially_refunded', 'refunded'] as const;

@Injectable()
export class DashboardService {
  constructor(@InjectDb() private readonly db: Database) {}

  async summary(orgId: string, days: number) {
    const since = new Date(Date.now() - days * 86_400_000);
    const prevSince = new Date(Date.now() - 2 * days * 86_400_000);
    const today = new Date().toISOString().slice(0, 10);

    const collectedBetween = (from: Date, to?: Date) =>
      this.db
        .select({
          gross: sql<number>`coalesce(sum(${payments.amount}),0)::int`,
          refunded: sql<number>`coalesce(sum(${payments.amountRefunded}),0)::int`,
          count: sql<number>`count(*)::int`,
        })
        .from(payments)
        .where(
          and(
            eq(payments.orgId, orgId),
            inArray(payments.status, [...SETTLED]),
            gte(payments.succeededAt, from),
            to ? lt(payments.succeededAt, to) : undefined,
          ),
        );

    const sixMonthsAgo = new Date();
    sixMonthsAgo.setUTCDate(1);
    sixMonthsAgo.setUTCHours(0, 0, 0, 0);
    sixMonthsAgo.setUTCMonth(sixMonthsAgo.getUTCMonth() - 5);

    const [[cur], [prev], [outstanding], [overdue], daily, recent, top, statuses, monthly] = await Promise.all([
      collectedBetween(since),
      collectedBetween(prevSince, since),
      this.db
        .select({ amount: sql<number>`coalesce(sum(${invoices.total} - ${invoices.amountPaid}),0)::int`, count: sql<number>`count(*)::int` })
        .from(invoices)
        .where(and(eq(invoices.orgId, orgId), eq(invoices.status, 'open'))),
      this.db
        .select({ amount: sql<number>`coalesce(sum(${invoices.total} - ${invoices.amountPaid}),0)::int`, count: sql<number>`count(*)::int` })
        .from(invoices)
        .where(and(eq(invoices.orgId, orgId), eq(invoices.status, 'open'), lt(invoices.dueDate, today))),
      this.db
        .select({
          day: sql<string>`to_char(date_trunc('day', ${payments.succeededAt}), 'YYYY-MM-DD')`,
          amount: sql<number>`sum(${payments.amount} - ${payments.amountRefunded})::int`,
          invoices: sql<number>`coalesce(sum(${payments.amount} - ${payments.amountRefunded}) filter (where ${payments.invoiceId} is not null), 0)::int`,
          links: sql<number>`coalesce(sum(${payments.amount} - ${payments.amountRefunded}) filter (where ${payments.invoiceId} is null), 0)::int`,
        })
        .from(payments)
        .where(and(eq(payments.orgId, orgId), inArray(payments.status, [...SETTLED]), gte(payments.succeededAt, since)))
        .groupBy(sql`1`)
        .orderBy(sql`1`),
      this.db.query.payments.findMany({
        where: and(eq(payments.orgId, orgId), inArray(payments.status, [...SETTLED])),
        orderBy: desc(payments.succeededAt),
        limit: 6,
        with: { invoice: { columns: { id: true, number: true } }, paymentLink: { columns: { title: true } } },
      }),
      this.db
        .select({
          id: customers.id,
          name: customers.name,
          paid: sql<number>`sum(${invoices.amountPaid} - ${invoices.amountRefunded})::int`,
        })
        .from(invoices)
        .innerJoin(customers, eq(customers.id, invoices.customerId))
        .where(and(eq(invoices.orgId, orgId), gte(invoices.paidAt, since)))
        .groupBy(customers.id, customers.name)
        .orderBy(desc(sql`3`))
        .limit(5),
      // Where every invoice stands right now; open ones past their due date count as overdue.
      this.db
        .select({
          status: sql<string>`case when ${invoices.status} = 'open' and ${invoices.dueDate} < ${today} then 'overdue' else ${invoices.status}::text end`,
          count: sql<number>`count(*)::int`,
          amount: sql<number>`coalesce(sum(${invoices.total}), 0)::int`,
        })
        .from(invoices)
        .where(eq(invoices.orgId, orgId))
        .groupBy(sql`1`),
      this.db
        .select({
          month: sql<string>`to_char(date_trunc('month', ${payments.succeededAt}), 'YYYY-MM')`,
          amount: sql<number>`sum(${payments.amount} - ${payments.amountRefunded})::int`,
        })
        .from(payments)
        .where(and(eq(payments.orgId, orgId), inArray(payments.status, [...SETTLED]), gte(payments.succeededAt, sixMonthsAgo)))
        .groupBy(sql`1`)
        .orderBy(sql`1`),
    ]);

    // Fill days without payments so the chart has a continuous x-axis.
    const byDay = new Map(daily.map((d) => [d.day, d]));
    const series = Array.from({ length: days }, (_, i) => {
      const day = new Date(Date.now() - (days - 1 - i) * 86_400_000).toISOString().slice(0, 10);
      const d = byDay.get(day);
      return { day, amount: d?.amount ?? 0, invoices: d?.invoices ?? 0, links: d?.links ?? 0 };
    });
    const byMonth = new Map(monthly.map((m) => [m.month, m.amount]));
    const months = Array.from({ length: 6 }, (_, i) => {
      const d = new Date(sixMonthsAgo);
      d.setUTCMonth(d.getUTCMonth() + i);
      const month = d.toISOString().slice(0, 7);
      return { month, amount: byMonth.get(month) ?? 0 };
    });

    return {
      days,
      collected: cur.gross - cur.refunded,
      previousCollected: prev.gross - prev.refunded,
      paymentsCount: cur.count,
      previousPaymentsCount: prev.count,
      refunded: cur.refunded,
      outstanding,
      overdue,
      series,
      recentPayments: recent,
      topCustomers: top,
      statusBreakdown: statuses,
      months,
    };
  }
}

@ApiTags('dashboard')
@ApiBearerAuth()
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly svc: DashboardService) {}

  @Get()
  @ApiZodQuery(querySchema)
  get(@CurrentUser() u: AuthUser, @Query({ schema: querySchema }) q: z.infer<typeof querySchema>) {
    return this.svc.summary(u.orgId, q.days);
  }
}

@Module({ controllers: [DashboardController], providers: [DashboardService] })
export class DashboardModule {}
