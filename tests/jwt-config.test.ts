import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { fixture, password } from './fixture.ts';

test('API JWT uses JWT_SECRET and rejects tokens after key rotation', async (context) => {
  const previous = process.env.JWT_SECRET;
  const first = randomBytes(32).toString('base64url');
  process.env.JWT_SECRET = first;
  context.after(() => { if (previous === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previous; });
  const app = await fixture();
  context.after(app.close);
  await app.register('jwt@example.test', 'JWT');
  const client = app.client();
  const login = await client.call('/auth/login', 'POST', { email: 'jwt@example.test', password, client: 'api' });
  assert.equal(login.status, 200);
  const { token } = await login.json() as { token: string };
  const headers = { authorization: `Bearer ${token}` };
  assert.equal((await client.call('/session', 'GET', undefined, headers)).status, 200);
  process.env.JWT_SECRET = randomBytes(32).toString('base64url');
  assert.equal((await client.call('/session', 'GET', undefined, headers)).status, 401);
  process.env.JWT_SECRET = first;
  assert.equal((await client.call('/session', 'GET', undefined, headers)).status, 200);
});
