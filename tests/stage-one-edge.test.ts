import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { fixture } from './fixture.ts';

test('Stage 1 rejects invalid fields and expired setup links without changing saved data', async context => {
  const app = await fixture();
  context.after(app.close);
  const owner = await app.register('edge@example.test', 'Edge business');
  const before=app.messages.length;
  const duplicate=await app.client().call('/auth/signup','POST',{name:'Another name',email:'EDGE@example.test',organization:'Another business'});
  assert.equal(duplicate.status,409);
  assert.match((await duplicate.json()).error,/already uses this email/i);
  assert.equal(app.messages.length,before);
  const base = '/organizations/' + owner.organization.id;
  for (const name of ['', ' '.repeat(3), 'x'.repeat(101)]) {
    assert.equal((await owner.account.call(base + '/warehouses', 'POST', { name, code: 'MAIN', city: 'Surat', requestId: randomUUID() })).status, 400);
  }
  assert.equal((await app.client().call(base + '/warehouses')).status, 401);
  assert.deepEqual(await (await owner.account.call(base + '/warehouses')).json(), []);
  assert.equal((await owner.account.call(base + '/invitations', 'POST', { email: 'bad', role: 'ADMIN' })).status, 400);
  const fresh = app.client();
  await fresh.call('/auth/signup', 'POST', { name: 'Expired', email: 'expired@example.test', organization: 'Expired' });
  const token = app.latest('expired@example.test', 'verify');
  assert.equal((await fresh.call('/auth/signup/verify', 'POST', { token, password: 'short' })).status, 400);
  app.db.run('UPDATE registrations SET expires_at = 0');
  assert.equal((await fresh.call('/auth/signup/verify', 'POST', { token, password: 'long example password here' })).status, 410);
  assert.equal(app.db.one('SELECT 1 FROM users WHERE email = ?', 'expired@example.test'), undefined);
});
