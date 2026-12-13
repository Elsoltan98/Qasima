import { Body, Controller, Delete, Get, HttpCode, Module, Param, Post, Put, Query, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiProduces, ApiTags } from '@nestjs/swagger';
import { eq } from 'drizzle-orm';
import { CurrentUser, type AuthUser } from '../common/auth.js';
import { ApiZodBody, ApiZodQuery, uuidParam } from '../common/zod.js';
import { InjectDb, type Database } from '../db/db.module.js';
import { organizations } from '../db/schema.js';
import { renderInvoicePdf } from './invoice-pdf.js';
import { invoiceSchema, listInvoicesSchema, type InvoiceDto, type ListInvoicesQuery } from './invoices.schemas.js';
import { InvoicesService } from './invoices.service.js';

@ApiTags('invoices')
@ApiBearerAuth()
@Controller('invoices')
export class InvoicesController {
  constructor(
    private readonly svc: InvoicesService,
    @InjectDb() private readonly db: Database,
  ) {}

  @Get()
  @ApiZodQuery(listInvoicesSchema)
  list(@CurrentUser() u: AuthUser, @Query({ schema: listInvoicesSchema }) q: ListInvoicesQuery) {
    return this.svc.list(u.orgId, q);
  }

  @Get(':id')
  get(@CurrentUser() u: AuthUser, @Param('id', { schema: uuidParam }) id: string) {
    return this.svc.get(u.orgId, id);
  }

  @Post()
  @ApiZodBody(invoiceSchema)
  create(@CurrentUser() u: AuthUser, @Body({ schema: invoiceSchema }) dto: InvoiceDto) {
    return this.svc.create(u.orgId, u.userId, dto);
  }

  @Put(':id')
  @ApiZodBody(invoiceSchema)
  update(
    @CurrentUser() u: AuthUser,
    @Param('id', { schema: uuidParam }) id: string,
    @Body({ schema: invoiceSchema }) dto: InvoiceDto,
  ) {
    return this.svc.update(u.orgId, u.userId, id, dto);
  }

  @Post(':id/send')
  @HttpCode(200)
  send(@CurrentUser() u: AuthUser, @Param('id', { schema: uuidParam }) id: string) {
    return this.svc.send(u.orgId, u.userId, id);
  }

  @Post(':id/void')
  @HttpCode(200)
  void(@CurrentUser() u: AuthUser, @Param('id', { schema: uuidParam }) id: string) {
    return this.svc.void(u.orgId, u.userId, id);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() u: AuthUser, @Param('id', { schema: uuidParam }) id: string) {
    return this.svc.remove(u.orgId, id);
  }

  @Get(':id/pdf')
  @ApiProduces('application/pdf')
  async pdf(@CurrentUser() u: AuthUser, @Param('id', { schema: uuidParam }) id: string) {
    const inv = await this.svc.get(u.orgId, id);
    const org = await this.db.query.organizations.findFirst({ where: eq(organizations.id, u.orgId) });
    const buf = await renderInvoicePdf(inv, { name: org!.name, vatNumber: org!.vatNumber, address: org!.address });
    return new StreamableFile(buf, { type: 'application/pdf', disposition: `inline; filename="${inv.number}.pdf"` });
  }
}

@Module({ controllers: [InvoicesController], providers: [InvoicesService], exports: [InvoicesService] })
export class InvoicesModule {}
