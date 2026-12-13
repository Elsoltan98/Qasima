import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { AccessTokenClaims } from '../common/auth.js';
import { InjectDb, type Database } from '../db/db.module.js';
import { organizations, refreshTokens, users } from '../db/schema.js';
import type { LoginDto, RegisterDto } from './auth.schemas.js';

// Used when the email is unknown so a failed login takes as long as a wrong password.
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser', 12);
const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

export interface Session {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
  user: { id: string; name: string; email: string; role: 'owner' | 'member'; orgId: string };
}

@Injectable()
export class AuthService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  /** Creates the merchant (organization) and its owner in one transaction. */
  async register(dto: RegisterDto): Promise<Session> {
    const passwordHash = await bcrypt.hash(dto.password, 12);
    const user = await this.db.transaction(async (tx) => {
      const existing = await tx.query.users.findFirst({ where: sql`lower(${users.email}) = lower(${dto.email})` });
      if (existing) throw new ConflictException('An account with this email already exists');
      const [org] = await tx
        .insert(organizations)
        .values({ name: dto.businessName, currency: dto.currency })
        .returning();
      const [u] = await tx
        .insert(users)
        .values({ orgId: org.id, email: dto.email, name: dto.name, passwordHash, role: 'owner' })
        .returning();
      return u;
    });
    return this.issueSession(user, randomUUID());
  }

  async login(dto: LoginDto): Promise<Session> {
    const user = await this.db.query.users.findFirst({ where: sql`lower(${users.email}) = lower(${dto.email})` });
    const ok = await bcrypt.compare(dto.password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) throw new UnauthorizedException('Email or password is incorrect');
    return this.issueSession(user, randomUUID());
  }

  /**
   * Rotates a refresh token. Presenting a token that was already rotated means it
   * leaked, so the whole family (that login on every device) is revoked.
   */
  async refresh(rawToken: string | undefined): Promise<Session> {
    if (!rawToken) throw new UnauthorizedException('Missing refresh token');
    const record = await this.db.query.refreshTokens.findFirst({ where: eq(refreshTokens.tokenHash, sha256(rawToken)) });
    if (!record) throw new UnauthorizedException('Refresh token is invalid');

    if (record.revokedAt) {
      await this.revokeFamily(record.familyId);
      throw new UnauthorizedException('Refresh token was reused; please sign in again');
    }
    if (record.expiresAt < new Date()) throw new UnauthorizedException('Refresh token expired');

    const user = await this.db.query.users.findFirst({ where: eq(users.id, record.userId) });
    if (!user) throw new UnauthorizedException();

    const session = await this.issueSession(user, record.familyId);
    const next = await this.db.query.refreshTokens.findFirst({
      where: eq(refreshTokens.tokenHash, sha256(session.refreshToken)),
    });
    // Only one concurrent rotation may win; the loser sees revokedAt already set.
    const updated = await this.db
      .update(refreshTokens)
      .set({ revokedAt: new Date(), replacedById: next!.id })
      .where(and(eq(refreshTokens.id, record.id), isNull(refreshTokens.revokedAt)))
      .returning({ id: refreshTokens.id });
    if (updated.length === 0) {
      await this.revokeFamily(record.familyId);
      throw new UnauthorizedException('Refresh token was reused; please sign in again');
    }
    return session;
  }

  async logout(rawToken: string | undefined) {
    if (!rawToken) return;
    const record = await this.db.query.refreshTokens.findFirst({ where: eq(refreshTokens.tokenHash, sha256(rawToken)) });
    if (record) await this.revokeFamily(record.familyId);
  }

  async me(userId: string) {
    const user = await this.db.query.users.findFirst({
      where: eq(users.id, userId),
      columns: { id: true, name: true, email: true, role: true, orgId: true },
    });
    if (!user) throw new UnauthorizedException();
    const org = await this.db.query.organizations.findFirst({ where: eq(organizations.id, user.orgId) });
    return { user, organization: org };
  }

  private async revokeFamily(familyId: string) {
    await this.db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshTokens.familyId, familyId), isNull(refreshTokens.revokedAt)));
  }

  private async issueSession(user: typeof users.$inferSelect, familyId: string): Promise<Session> {
    const claims: AccessTokenClaims = { sub: user.id, org: user.orgId, role: user.role };
    const accessToken = await this.jwt.signAsync(claims);
    const refreshToken = randomBytes(48).toString('base64url');
    const days = this.config.getOrThrow<number>('REFRESH_TOKEN_TTL_DAYS');
    const refreshExpiresAt = new Date(Date.now() + days * 86_400_000);
    await this.db.insert(refreshTokens).values({
      userId: user.id,
      familyId,
      tokenHash: sha256(refreshToken),
      expiresAt: refreshExpiresAt,
    });
    return {
      accessToken,
      refreshToken,
      refreshExpiresAt,
      user: { id: user.id, name: user.name, email: user.email, role: user.role, orgId: user.orgId },
    };
  }
}
