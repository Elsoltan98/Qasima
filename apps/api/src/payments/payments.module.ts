import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Module,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  type RawBodyRequest,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiExcludeEndpoint, ApiHeader, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import Stripe from 'stripe';
import { z } from 'zod';
import { CurrentUser, Public, type AuthUser } from '../common/auth.js';
import { ApiZodBody, ApiZodQuery, moneyInput, pagination, uuidParam } from '../common/zod.js';
import { DemoProvider } from './demo.provider.js';
import { PaymentsService } from './payments.service.js';
import { PAYMENT_PROVIDER, type PaymentProvider } from './provider.js';
import { StripeProvider } from './stripe.provider.js';

const refundSchema = z.object({
  amount: moneyInput,
  reason: z.string().trim().max(300).nullable().optional(),
});
const listSchema = z.object({
  status: z.enum(['pending', 'succeeded', 'failed', 'partially_refunded', 'refunded']).optional(),
  ...pagination,
});

@ApiTags('payments')
@ApiBearerAuth()
@Controller('payments')
export class PaymentsController {
  constructor(private readonly svc: PaymentsService) {}

  @Get()
  @ApiZodQuery(listSchema)
  list(@CurrentUser() u: AuthUser, @Query({ schema: listSchema }) q: z.infer<typeof listSchema>) {
    return this.svc.list(u.orgId, q);
  }

  @Post(':id/refunds')
  @ApiZodBody(refundSchema)
  @ApiHeader({ name: 'Idempotency-Key', required: false, description: 'Retries with the same key return the original refund' })
  refund(
    @CurrentUser() u: AuthUser,
    @Param('id', { schema: uuidParam }) id: string,
    @Body({ schema: refundSchema }) dto: z.infer<typeof refundSchema>,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.svc.refund(u.orgId, u.userId, id, { ...dto, idempotencyKey: idempotencyKey?.slice(0, 100) });
  }
}

@ApiTags('webhooks')
@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly svc: PaymentsService) {}

  /** Stripe retries anything but a 2xx, so a duplicate or ignored event still answers 200. */
  @Public()
  @SkipThrottle()
  @HttpCode(200)
  @Post('stripe')
  @ApiExcludeEndpoint()
  stripe(@Req() req: RawBodyRequest<Request>, @Headers('stripe-signature') signature?: string) {
    if (this.svc.providerName !== 'stripe') throw new NotFoundException();
    return this.svc.handleWebhook(req.rawBody!, signature);
  }
}

const demoCompleteSchema = z.object({
  cardNumber: z.string().trim().min(12).max(23),
  email: z.email().nullable().optional(),
});

/** Endpoints behind the demo checkout page; they only exist when PAYMENT_PROVIDER=demo. */
@ApiTags('demo checkout')
@Controller('public/demo-checkout')
export class DemoCheckoutController {
  constructor(
    private readonly svc: PaymentsService,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider,
  ) {}

  private demo(): DemoProvider {
    if (!(this.provider instanceof DemoProvider)) throw new NotFoundException();
    return this.provider;
  }

  @Public()
  @Get(':sessionId')
  get(@Param('sessionId') sessionId: string) {
    this.demo();
    return this.svc.demoSession(sessionId);
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(200)
  @Post(':sessionId/complete')
  @ApiZodBody(demoCompleteSchema)
  async complete(@Param('sessionId') sessionId: string, @Body({ schema: demoCompleteSchema }) dto: z.infer<typeof demoCompleteSchema>) {
    const demo = this.demo();
    const session = await this.svc.demoSession(sessionId);
    if (session.status !== 'pending') return { outcome: session.status, redirectUrl: session.successUrl };
    const event = demo.completionEvent(sessionId, dto.cardNumber, dto.email ?? null);
    await this.svc.handleEvent('demo', event);
    const ok = event.type === 'checkout.completed';
    return { outcome: ok ? 'succeeded' : 'declined', redirectUrl: ok ? session.successUrl : null };
  }
}

@Module({
  controllers: [PaymentsController, WebhooksController, DemoCheckoutController],
  providers: [
    PaymentsService,
    {
      provide: PAYMENT_PROVIDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService): PaymentProvider => {
        if (config.get('PAYMENT_PROVIDER') === 'stripe') {
          return new StripeProvider(new Stripe(config.getOrThrow('STRIPE_SECRET_KEY')), config.getOrThrow('STRIPE_WEBHOOK_SECRET'));
        }
        return new DemoProvider(config.getOrThrow('APP_URL'));
      },
    },
  ],
  exports: [PaymentsService],
})
export class PaymentsModule {}
