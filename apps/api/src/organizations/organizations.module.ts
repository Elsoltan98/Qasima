import { Body, Controller, ForbiddenException, Get, Injectable, Module, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { CurrentUser, type AuthUser } from '../common/auth.js';
import { ApiZodBody, currency } from '../common/zod.js';
import { InjectDb, type Database } from '../db/db.module.js';
import { organizations } from '../db/schema.js';

export const updateOrgSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    vatNumber: z
      .string()
      .trim()
      .regex(/^3\d{13}3$/, 'KSA VAT numbers are 15 digits, starting and ending with 3')
      .nullable(),
    address: z.string().trim().max(300).nullable(),
    currency,
    invoicePrefix: z
      .string()
      .trim()
      .regex(/^[A-Z0-9-]{1,10}$/, 'Use up to 10 capital letters, digits or dashes'),
  })
  .partial();
type UpdateOrgDto = z.infer<typeof updateOrgSchema>;

@Injectable()
export class OrganizationsService {
  constructor(@InjectDb() private readonly db: Database) {}

  get(orgId: string) {
    return this.db.query.organizations.findFirst({ where: eq(organizations.id, orgId) });
  }

  async update(user: AuthUser, dto: UpdateOrgDto) {
    if (user.role !== 'owner') throw new ForbiddenException('Only the account owner can change business settings');
    const [org] = await this.db.update(organizations).set(dto).where(eq(organizations.id, user.orgId)).returning();
    return org;
  }
}

@ApiTags('organization')
@ApiBearerAuth()
@Controller('organization')
export class OrganizationsController {
  constructor(private readonly orgs: OrganizationsService) {}

  @Get()
  get(@CurrentUser() user: AuthUser) {
    return this.orgs.get(user.orgId);
  }

  @Patch()
  @ApiZodBody(updateOrgSchema)
  update(@CurrentUser() user: AuthUser, @Body({ schema: updateOrgSchema }) dto: UpdateOrgDto) {
    return this.orgs.update(user, dto);
  }
}

@Module({ controllers: [OrganizationsController], providers: [OrganizationsService], exports: [OrganizationsService] })
export class OrganizationsModule {}
