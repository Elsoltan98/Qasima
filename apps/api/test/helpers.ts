import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { runMigrations } from '../src/db/migrate.js';
import { configureApp } from '../src/setup.js';

export async function resetDatabase() {
  const url = process.env.DATABASE_URL!;
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  await client.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
  await client.end();
  await runMigrations(url);
}

export async function createApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication({ rawBody: true });
  configureApp(app);
  await app.init();
  return app;
}

let n = 0;
/** Registers a fresh merchant and returns an authenticated request helper. */
export async function signUp(app: INestApplication, overrides: Partial<{ businessName: string; email: string }> = {}) {
  n += 1;
  const email = overrides.email ?? `owner${n}-${Date.now()}@example.test`;
  const res = await request(app.getHttpServer())
    .post('/auth/register')
    .send({ name: 'Owner', businessName: overrides.businessName ?? `Shop ${n}`, email, password: 'a-long-password-1' })
    .expect(201);
  const token = res.body.accessToken as string;
  const cookie = res.headers['set-cookie'] as unknown as string[];
  const auth = (r: request.Test) => r.set('Authorization', `Bearer ${token}`);
  const http = request(app.getHttpServer());
  return {
    email,
    token,
    cookie,
    get: (url: string) => auth(http.get(url)),
    post: (url: string, body?: object) => auth(http.post(url)).send(body ?? {}),
    put: (url: string, body?: object) => auth(http.put(url)).send(body ?? {}),
    patch: (url: string, body?: object) => auth(http.patch(url)).send(body ?? {}),
    del: (url: string) => auth(http.delete(url)),
  };
}

export const invoiceBody = (customerId: string) => ({
  customerId,
  issueDate: '2026-12-01',
  dueDate: '2026-12-31',
  items: [
    { description: 'Espresso beans 1kg', quantity: 2, unitPrice: '125.00', taxRatePercent: 15 },
    { description: 'Grinder service', quantity: 1, unitPrice: 99.99 },
  ],
});
