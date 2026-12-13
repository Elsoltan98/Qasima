import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { and, count, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { CurrentUser, type AuthUser } from '../common/auth.js';
import { escapeLike } from '../common/sql.js';
import { ApiZodBody, ApiZodQuery, pagination, uuidParam } from '../common/zod.js';
import { InjectDb, type Database } from '../db/db.module.js';
import { customers, invoices } from '../db/schema.js';

export const customerSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.email().trim().toLowerCase().nullable().optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  vatNumber: z.string().trim().max(20).nullable().optional(),
});
type CustomerDto = z.infer<typeof customerSchema>;
const listSchema = z.object({ search: z.string().trim().max(100).optional(), ...pagination });
type ListQuery = z.infer<typeof listSchema>;

@Injectable()
export class CustomersService {
  constructor(@InjectDb() private readonly db: Database) {}

  async list(orgId: string, q: ListQuery) {
    const where = and(
      eq(customers.orgId, orgId),
      q.search
        ? or(ilike(customers.name, `%${escapeLike(q.search)}%`), ilike(customers.email, `%${escapeLike(q.search)}%`))
        : undefined,
    );
    const [items, [{ total }]] = await Promise.all([
      this.db
        .select({
          id: customers.id,
          name: customers.name,
          email: customers.email,
          phone: customers.phone,
          vatNumber: customers.vatNumber,
          createdAt: customers.createdAt,
          invoiceCount: sql<number>`(select count(*)::int from invoices i where i.customer_id = "customers"."id")`,
          totalBilled: sql<number>`(select coalesce(sum(i.total),0)::int from invoices i where i.customer_id = "customers"."id" and i.status <> 'void')`,
        })
        .from(customers)
        .where(where)
        .orderBy(desc(customers.createdAt))
        .limit(q.pageSize)
        .offset((q.page - 1) * q.pageSize),
      this.db.select({ total: count() }).from(customers).where(where),
    ]);
    return { items, total, page: q.page, pageSize: q.pageSize };
  }

  async get(orgId: string, id: string) {
    const c = await this.db.query.customers.findFirst({ where: and(eq(customers.orgId, orgId), eq(customers.id, id)) });
    if (!c) throw new NotFoundException('Customer not found');
    return c;
  }

  async create(orgId: string, dto: CustomerDto) {
    const [c] = await this.db.insert(customers).values({ ...dto, orgId }).returning();
    return c;
  }

  async update(orgId: string, id: string, dto: Partial<CustomerDto>) {
    const [c] = await this.db
      .update(customers)
      .set(dto)
      .where(and(eq(customers.orgId, orgId), eq(customers.id, id)))
      .returning();
    if (!c) throw new NotFoundException('Customer not found');
    return c;
  }

  async remove(orgId: string, id: string) {
    await this.get(orgId, id);
    const [{ n }] = await this.db.select({ n: count() }).from(invoices).where(eq(invoices.customerId, id));
    if (n > 0) throw new ConflictException('This customer has invoices and can’t be deleted');
    await this.db.delete(customers).where(and(eq(customers.orgId, orgId), eq(customers.id, id)));
  }
}

@ApiTags('customers')
@ApiBearerAuth()
@Controller('customers')
export class CustomersController {
  constructor(private readonly svc: CustomersService) {}

  @Get()
  @ApiZodQuery(listSchema)
  list(@CurrentUser() u: AuthUser, @Query({ schema: listSchema }) q: ListQuery) {
    return this.svc.list(u.orgId, q);
  }

  @Get(':id')
  get(@CurrentUser() u: AuthUser, @Param('id', { schema: uuidParam }) id: string) {
    return this.svc.get(u.orgId, id);
  }

  @Post()
  @ApiZodBody(customerSchema)
  create(@CurrentUser() u: AuthUser, @Body({ schema: customerSchema }) dto: CustomerDto) {
    return this.svc.create(u.orgId, dto);
  }

  @Patch(':id')
  @ApiZodBody(customerSchema.partial())
  update(
    @CurrentUser() u: AuthUser,
    @Param('id', { schema: uuidParam }) id: string,
    @Body({ schema: customerSchema.partial() }) dto: Partial<CustomerDto>,
  ) {
    return this.svc.update(u.orgId, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() u: AuthUser, @Param('id', { schema: uuidParam }) id: string) {
    return this.svc.remove(u.orgId, id);
  }
}

@Module({ controllers: [CustomersController], providers: [CustomersService], exports: [CustomersService] })
export class CustomersModule {}
