import type { Request, Response, Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Organization } from '../../../shared/types.ts';
import type { Database } from '../../db.ts';
import { email, HttpError, input, password, text, token } from '../../http.ts';
import { createToken, endSession, hashToken, makeLimiter, passwordHash, passwordMatches, requestToken, startSession } from '../../security.ts';
import type { AccountMail } from './mail-template.ts';

export type Mail = AccountMail;
export type Settings = {
  origin: string;
  secure: boolean;
  sendMail: (mail: Mail) => Promise<void>;
};

export type User = { id: string; email: string; name: string };

export function currentUser(db: Database, request: Request, secure: boolean) {
  const hash = requestToken(db, request, secure);
  if (!hash) return undefined;
  return db.one<User>(`SELECT u.id, u.name, u.email FROM users u JOIN sessions s ON s.user_id = u.id
    WHERE s.token_hash = ? AND s.expires_at > ?`, hash, Date.now());
}

export function requireUser(db: Database, request: Request, secure: boolean) {
  const user = currentUser(db, request, secure);
  if (!user) throw new HttpError(401, 'Please sign in to continue.');
  return user;
}

export function sessionDetails(db: Database, user: User) {
  const organizations = db.all<Organization>(`SELECT o.id, o.name, m.role FROM organizations o
    JOIN members m ON o.id = m.organization_id WHERE m.user_id = ? ORDER BY o.name, o.id`, user.id);
  return { user, organizations };
}

export async function deliver(settings: Settings, to: string, subject: string, use: Mail['kind'], value: string, context: Pick<Mail,'name'|'organization'|'role'> = {}) {
  try {
    await settings.sendMail({ to, subject, url: `${settings.origin}/#${use}=${value}`, kind: use, ...context });
    return true;
  } catch {
    console.error('Account email delivery failed. Check mail settings.');
    return false;
  }
}

const signup = z.object({ email, name: text('Name', 80), organization: text('Business name', 100) });
const login = z.object({ email, password: z.string().min(1).max(128), client: z.enum(['api', 'browser']).default('browser') });
const registrationToken = z.object({ token });
const verification = registrationToken.extend({ password });
const resetLife = 30 * 60 * 1000;

export function addAuthRoutes(api: Router, db: Database, settings: Settings) {
  const limit = makeLimiter();

  api.post('/auth/signup', async (request, response) => {
    const body = input(signup, request.body);
    limit(`signup:${request.ip}`, 20);
    limit(`signup-email:${body.email}`, 4);
    const exists = db.one('SELECT 1 FROM users WHERE email = ?', body.email);
    if (exists) throw new HttpError(409, 'An account already uses this email. Sign in or reset your password.');
    {
      const value = createToken();
      db.transaction(() => {
        db.run('DELETE FROM registrations WHERE expires_at <= ?', Date.now());
        db.run(`INSERT INTO registrations (token_hash, email, name, organization_name, expires_at) VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(email) DO UPDATE SET token_hash = excluded.token_hash, name = excluded.name,
          organization_name = excluded.organization_name, expires_at = excluded.expires_at`,
        hashToken(value), body.email, body.name, body.organization, Date.now() + 60 * 60 * 1000);
      });
      if (!await deliver(settings, body.email, 'Finish setting up your Stockroom account', 'verify', value, {name:body.name,organization:body.organization})) {
        throw new HttpError(503, 'We could not send the sign-up email. Please try again.');
      }
    }
    response.status(202).json({ message: 'We sent a setup link to your email. Open it to create your password and finish your account.' });
  });

  function pendingRegistration(value: string) {
    const registration = db.one<{ name: string; email: string; organization_name: string }>(`SELECT name, email, organization_name
      FROM registrations WHERE token_hash = ? AND expires_at > ?`, hashToken(value), Date.now());
    if (!registration) throw new HttpError(410, 'This setup link has expired or was already used. Start sign-up again.');
    return registration;
  }

  api.post('/auth/signup/preview', (request, response) => {
    const registration = pendingRegistration(input(registrationToken, request.body).token);
    response.json({ email: registration.email, organization: registration.organization_name });
  });

  api.post('/auth/signup/verify', async (request, response) => {
    const body = input(verification, request.body);
    limit(`verify:${request.ip}`, 12);
    pendingRegistration(body.token);
    const savedPassword = await passwordHash(body.password);
    const created = db.transaction(() => {
      const registration = pendingRegistration(body.token);
      if (db.one('SELECT 1 FROM users WHERE email = ?', registration.email)) {
        throw new HttpError(409, 'An account already uses this email. Sign in to continue.');
      }
      const user = randomUUID();
      const organization = randomUUID();
      db.run('INSERT INTO users VALUES (?, ?, ?, ?)', user, registration.email, registration.name, savedPassword);
      db.run('INSERT INTO organizations VALUES (?, ?)', organization, registration.organization_name);
      db.run("INSERT INTO members VALUES (?, ?, 'ADMIN')", organization, user);
      db.run('DELETE FROM registrations WHERE token_hash = ?', hashToken(body.token));
      return { user, organization };
    });
    signIn(db, settings, request, response, created.user, false, 201, created.organization);
  });

  api.post('/auth/password/forgot', async (request, response) => {
    const address = input(z.object({ email }), request.body).email;
    limit(`reset:${request.ip}`, 20);
    limit(`reset-email:${address}`, 4);
    const user = db.one<{ id: string }>('SELECT id FROM users WHERE email=?', address);
    if (user) {
      const value = createToken();
      db.transaction(() => {
        db.run('DELETE FROM password_resets WHERE expires_at<=?', Date.now());
        db.run(`INSERT INTO password_resets(user_id,token_hash,expires_at) VALUES(?,?,?)
          ON CONFLICT(user_id) DO UPDATE SET token_hash=excluded.token_hash,expires_at=excluded.expires_at`,
          user.id, hashToken(value), Date.now() + resetLife);
      });
      await deliver(settings, address, 'Reset your Stockroom password', 'reset', value);
    }
    response.status(202).json({ message: 'If this account exists, we will send a password reset link. Check your email.' });
  });

  function pendingReset(value: string) {
    const record = db.one<{ user_id: string; email: string }>(`SELECT r.user_id,u.email FROM password_resets r
      JOIN users u ON u.id=r.user_id WHERE r.token_hash=? AND r.expires_at>?`, hashToken(value), Date.now());
    if (!record) throw new HttpError(410, 'This reset link has expired or was already used. Request a new link.');
    return record;
  }

  api.post('/auth/password/preview', (request, response) => {
    const record = pendingReset(input(registrationToken, request.body).token);
    response.json({ email: record.email, reset: true });
  });

  api.post('/auth/password/reset', async (request, response) => {
    const body = input(verification, request.body);
    limit(`reset-confirm:${request.ip}`, 12);
    pendingReset(body.token);
    const savedPassword = await passwordHash(body.password);
    db.transaction(() => {
      const record = pendingReset(body.token);
      db.run('UPDATE users SET password_hash=? WHERE id=?', savedPassword, record.user_id);
      db.run('DELETE FROM password_resets WHERE user_id=?', record.user_id);
      db.run('DELETE FROM sessions WHERE user_id=?', record.user_id);
    });
    response.status(204).end();
  });

  api.post('/auth/login', async (request, response) => {
    const body = input(login, request.body);
    limit(`login:${request.ip}`, 35);
    limit(`login-email:${body.email}`, 10);
    const user = db.one<{ id: string; password_hash: string }>('SELECT id, password_hash FROM users WHERE email = ?', body.email);
    if (!await passwordMatches(body.password, user?.password_hash) || !user) throw new HttpError(401, 'Email or password is incorrect.');
    signIn(db, settings, request, response, user.id, body.client === 'api');
  });

  api.post('/auth/logout', (request, response) => {
    endSession(db, request, response, settings.secure);
    response.status(204).end();
  });

  api.get('/session', (request, response) => {
    response.json(sessionDetails(db, requireUser(db, request, settings.secure)));
  });
}

export function signIn(db: Database, settings: Settings, request: Request, response: Response, userId: string, apiClient: boolean, status = 200, organizationId?: string) {
  const previous = requestToken(db, request, settings.secure);
  if (previous) db.run('DELETE FROM sessions WHERE token_hash = ?', previous);
  response.status(status).json({ ...startSession(db, userId, response, settings.secure, apiClient), organizationId });
}
