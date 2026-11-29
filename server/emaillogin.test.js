// @vitest-environment node
// Email sign-up and login; accounts made with an 아이디 keep working; GitHub code login in the app.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import request from 'supertest';
import { createApp } from './app.js';
import { openDb } from './db.js';

let db;
let app;
const uploadDir = mkdtempSync(join(tmpdir(), 'fr-email-'));
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  db = openDb(':memory:');
  app = createApp({ db, env: { NODE_ENV: 'test' }, ai: null, uploadDir });
});

const signUp = (agent, body) => agent.post('/api/auth/register').send({ email: 'Lifter@Example.com', password: 'password123', displayName: '리프터', ...body });

describe('email accounts', () => {
  test('sign up, log out, log in with the email (any letter case)', async () => {
    const agent = request.agent(app);
    const r = await signUp(agent);
    expect(r.status).toBe(201);
    expect(r.body.user).toMatchObject({ loginEmail: 'lifter@example.com', displayName: '리프터', username: null, hasPassword: true });
    await agent.post('/api/auth/logout');
    const bad = await request(app).post('/api/auth/login').send({ email: 'lifter@example.com', password: 'wrong-pass' });
    expect(bad.status).toBe(401);
    expect(bad.body.error).toMatch(/이메일 또는 비밀번호/);
    const ok = await agent.post('/api/auth/login').send({ email: ' LIFTER@example.COM ', password: 'password123' });
    expect(ok.status).toBe(200);
    expect((await agent.get('/api/auth/me')).body.user.loginEmail).toBe('lifter@example.com');
  });

  test('validation and duplicates', async () => {
    expect((await signUp(request(app), { email: 'not-an-email' })).body.error).toMatch(/이메일 주소/);
    expect((await signUp(request(app), { email: ['a@b.co'] })).status).toBe(400);
    expect((await signUp(request(app), { password: 'short' })).body.error).toMatch(/8~72자/);
    expect((await signUp(request(app), { displayName: 'x'.repeat(31) })).status).toBe(400);
    expect((await signUp(request(app))).status).toBe(201);
    expect((await signUp(request(app), { email: 'lifter@EXAMPLE.com' })).status).toBe(409);
    // a name is required
    expect((await signUp(request(app), { email: 'kim@x.io', displayName: '  ' })).body.error).toBe('사용자명을 입력하세요');
    expect((await signUp(request(app), { email: 'kim@x.io', displayName: undefined })).status).toBe(400);
  });

  test('accounts made with an 아이디 still log in, and can add a login email', async () => {
    const agent = request.agent(app);
    await agent.post('/api/auth/register').send({ username: 'old_user', password: 'password123' });
    expect((await request(app).post('/api/auth/login').send({ email: 'old_user', password: 'password123' })).status).toBe(200);
    expect((await agent.put('/api/me/login-email').send({ email: 'old@x.io', password: 'nope-nope' })).status).toBe(401);
    const set = await agent.put('/api/me/login-email').send({ email: 'Old@X.io', password: 'password123' });
    expect(set.body.user.loginEmail).toBe('old@x.io');
    expect((await request(app).post('/api/auth/login').send({ email: 'old@x.io', password: 'password123' })).status).toBe(200);
    // someone else's address is taken
    await signUp(request(app), { email: 'taken@x.io' });
    expect((await agent.put('/api/me/login-email').send({ email: 'taken@x.io', password: 'password123' })).status).toBe(409);
  });

  test('an email-only account can change its password', async () => {
    const agent = request.agent(app);
    await signUp(agent);
    const r = await agent.put('/api/me/password').send({ current: 'password123', next: 'newpassword1' });
    expect(r.status).toBe(200);
    expect((await request(app).post('/api/auth/login').send({ email: 'lifter@example.com', password: 'newpassword1' })).status).toBe(200);
  });

  test('repeated wrong passwords are limited for email logins too', async () => {
    await signUp(request(app));
    for (let i = 0; i < 10; i++) await request(app).post('/api/auth/login').send({ email: 'lifter@example.com', password: 'wrong-pass' });
    expect((await request(app).post('/api/auth/login').send({ email: 'lifter@example.com', password: 'password123' })).status).toBe(429);
  });

  test('migration 8 adds the unique login email', () => {
    expect(db.prepare('PRAGMA user_version').get().user_version).toBe(8);
    db.prepare("INSERT INTO users (display_name, login_email) VALUES ('a', 'same@x.io')").run();
    expect(() => db.prepare("INSERT INTO users (display_name, login_email) VALUES ('b', 'same@x.io')").run()).toThrow();
    db.prepare("INSERT INTO users (display_name) VALUES ('c'), ('d')").run(); // many without one are fine
  });
});
