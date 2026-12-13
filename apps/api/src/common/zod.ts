import { ApiBody, ApiQuery } from '@nestjs/swagger';
import { applyDecorators } from '@nestjs/common';
import { z } from 'zod';

/** Documents a Zod request body in OpenAPI, so Swagger stays in sync with validation. */
export const ApiZodBody = (schema: z.ZodType) =>
  ApiBody({ schema: z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as object });

/** Documents each key of a Zod query object as a query parameter. */
export const ApiZodQuery = (schema: z.ZodObject) =>
  applyDecorators(
    ...Object.keys(schema.shape).map((name) => ApiQuery({ name, required: false })),
  );

export const uuidParam = z.uuid();

/** Money as entered by a person ("1,150.50" or 1150.5) → integer minor units. */
export const moneyInput = z
  .union([z.number(), z.string()])
  .transform((v, ctx) => {
    const n = typeof v === 'number' ? v : Number(v.replaceAll(',', ''));
    if (!Number.isFinite(n) || n < 0) {
      ctx.addIssue({ code: 'custom', message: 'Must be a non-negative amount' });
      return z.NEVER;
    }
    return Math.round(n * 100);
  });

export const currency = z.enum(['SAR', 'USD', 'AED', 'EUR']);

export const pagination = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
};
