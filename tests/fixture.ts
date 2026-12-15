import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/server/app.ts';
import express from 'express';
import type { Mail } from '../src/server/modules/accounts/auth.ts';
import { openDatabase } from '../src/server/db.ts';
import type { Session } from '../src/shared/types.ts';

const source = 'http://localhost:3000';
export const password = 'example-only long password';

export async function fixture(assets?: string) {
  const messages: Mail[] = [];
  const db = openDatabase(':memory:');
  const settings = { origin: source, secure: false, async sendMail(mail: Mail) { messages.push(mail); } };
  const app = express();
  const workspace = createApp(db, settings, assets);
  app.use((req,res,next)=>req.path.startsWith('/check')?next():workspace(req,res,next));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  if (assets) settings.origin = base.slice(0, -4);

  function client() {
    let cookie = '';
    const call = (path: string, method = 'GET', body?: unknown, extra?: Record<string, string>) => fetch(`${base}${path}`, {
      method, headers: { origin: settings.origin, ...(cookie ? { cookie } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...extra },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).then((response) => {
      const next = response.headers.get('set-cookie');
      if (next) cookie = next.split(';')[0];
      return response;
    });
    return { call, cookie: () => cookie };
  }

  function latest(to: string, name: 'verify' | 'invite') {
    const latest = [...messages].reverse().find((message) => message.to === to && new URLSearchParams(new URL(message.url).hash.slice(1)).has(name));
    assert.ok(latest, `No ${name} link for ${to}`);
    return new URLSearchParams(new URL(latest.url).hash.slice(1)).get(name)!;
  }

  async function register(email: string, organization: string) {
    const account = client();
    assert.equal((await account.call('/auth/signup', 'POST', { email, name: organization, organization })).status, 202);
    const token = latest(email, 'verify');
    assert.equal((await account.call('/auth/signup/preview', 'POST', { token })).status, 200);
    const verified = await account.call('/auth/signup/verify', 'POST', { token, password });
    assert.equal(verified.status, 201, await verified.clone().text());
    assert.match(verified.headers.get('set-cookie') ?? '', /HttpOnly; SameSite=Lax/i);
    assert.equal((await account.call('/auth/signup/verify', 'POST', { token, password })).status, 410);
    const session: Session = await (await account.call('/session')).json();
    return { account, organization: session.organizations[0], id: session.user.id };
  }

  function close() {
    return new Promise<void>((resolve) => server.close(() => { db.close(); resolve(); }));
  }

  return { client, latest, register, messages, close, db, app, base };
}
