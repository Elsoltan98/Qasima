import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp, resetDatabase, signUp } from './helpers.js';

const refreshCookie = (setCookie: string[] | string | undefined) =>
  ([] as string[]).concat(setCookie ?? []).find((c) => c.startsWith('qasima_rt='))!.split(';')[0];

describe('auth', () => {
  let app: INestApplication;
  beforeAll(async () => {
    await resetDatabase();
    app = await createApp();
  });
  afterAll(() => app.close());

  it('registers, logs in case-insensitively and rejects a wrong password with the same message', async () => {
    const owner = await signUp(app, { email: 'Mixed.Case@Example.test' });
    const http = request(app.getHttpServer());
    await http.post('/auth/login').send({ email: 'mixed.case@example.test', password: 'a-long-password-1' }).expect(200);
    const wrong = await http.post('/auth/login').send({ email: owner.email, password: 'nope' }).expect(401);
    const unknown = await http.post('/auth/login').send({ email: 'ghost@example.test', password: 'nope' }).expect(401);
    expect(wrong.body.message).toBe(unknown.body.message);
  });

  it('refuses a duplicate email', async () => {
    await signUp(app, { email: 'dupe@example.test' });
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({ name: 'Other', businessName: 'Other', email: 'DUPE@example.test', password: 'a-long-password-1' })
      .expect(409);
  });

  it('protects routes and returns the current user', async () => {
    await request(app.getHttpServer()).get('/auth/me').expect(401);
    const owner = await signUp(app, { businessName: 'Me Co' });
    const me = await owner.get('/auth/me').expect(200);
    expect(me.body.organization.name).toBe('Me Co');
    expect(me.body.user).not.toHaveProperty('passwordHash');
  });

  it('rotates refresh tokens and revokes the family when an old token is replayed', async () => {
    const owner = await signUp(app);
    const http = request(app.getHttpServer());
    const first = refreshCookie(owner.cookie);

    const r1 = await http.post('/auth/refresh').set('Cookie', first).expect(200);
    const second = refreshCookie(r1.headers['set-cookie']);
    expect(second).not.toBe(first);

    // Replaying the rotated token is treated as theft…
    await http.post('/auth/refresh').set('Cookie', first).expect(401);
    // …and the legitimate newer token dies with it.
    await http.post('/auth/refresh').set('Cookie', second).expect(401);
  });

  it('logout revokes the refresh token', async () => {
    const owner = await signUp(app);
    const http = request(app.getHttpServer());
    const rt = refreshCookie(owner.cookie);
    await http.post('/auth/logout').set('Cookie', rt).expect(204);
    await http.post('/auth/refresh').set('Cookie', rt).expect(401);
  });
});
