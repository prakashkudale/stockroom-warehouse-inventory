import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture, password } from './fixture.ts';

test('password recovery keeps account existence private, expires links, revokes sessions, and works once', async context => {
  const app = await fixture();
  context.after(app.close);
  const owner = await app.register('reset-owner@example.test', 'Reset Business');
  const other = await app.register('other-owner@example.test', 'Other Business');
  const request = async (email: string) => app.client().call('/auth/password/forgot', 'POST', { email });
  const latest = () => {
    const mail = [...app.messages].reverse().find(item => item.to === 'reset-owner@example.test' && new URL(item.url).hash.startsWith('#reset='));
    assert.ok(mail);
    return new URLSearchParams(new URL(mail.url).hash.slice(1)).get('reset')!;
  };

  const known = await request('reset-owner@example.test');
  const unknown = await request('unknown-owner@example.test');
  assert.equal(known.status, 202);
  assert.equal(unknown.status, 202);
  assert.deepEqual(await known.json(), await unknown.json());
  assert.equal(app.messages.filter(item => item.to === 'unknown-owner@example.test').length, 0);
  const first = latest();
  assert.equal([...app.messages].reverse().find(item=>item.to==='reset-owner@example.test')?.kind,'reset');
  assert.equal((await app.client().call('/auth/password/preview', 'POST', { token: first })).status, 200);

  assert.equal((await request('reset-owner@example.test')).status, 202);
  const second = latest();
  assert.notEqual(second, first);
  assert.equal((await app.client().call('/auth/password/preview', 'POST', { token: first })).status, 410);
  assert.equal((await app.client().call('/auth/password/reset', 'POST', { token: second, password: 'short' })).status, 400);
  assert.equal((await app.client().call('/auth/password/preview', 'POST', { token: second })).status, 200);
  app.db.run('UPDATE password_resets SET expires_at=0 WHERE user_id=?', owner.id);
  assert.equal((await app.client().call('/auth/password/preview', 'POST', { token: second })).status, 410);

  assert.equal((await request('reset-owner@example.test')).status, 202);
  const valid = latest();
  const apiLogin = await app.client().call('/auth/login', 'POST', { email: 'reset-owner@example.test', password, client: 'api' });
  assert.equal(apiLogin.status, 200);
  const bearer = (await apiLogin.json() as { token: string }).token;
  assert.equal((await owner.account.call('/session')).status, 200);
  const changed = 'new example-only password with enough length';
  assert.equal((await app.client().call('/auth/password/reset', 'POST', { token: valid, password: changed })).status, 204);
  assert.equal((await app.client().call('/auth/password/preview', 'POST', { token: valid })).status, 410);
  assert.equal((await app.client().call('/auth/password/reset', 'POST', { token: valid, password: changed })).status, 410);
  assert.equal((await owner.account.call('/session')).status, 401);
  assert.equal((await app.client().call('/session', 'GET', undefined, { authorization: `Bearer ${bearer}` })).status, 401);
  assert.equal((await app.client().call('/auth/login', 'POST', { email: 'reset-owner@example.test', password })).status, 401);
  assert.equal((await app.client().call('/auth/login', 'POST', { email: 'reset-owner@example.test', password: changed })).status, 200);
  assert.equal((await other.account.call('/session')).status, 200);
});
