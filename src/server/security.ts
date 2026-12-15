import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Request, Response } from 'express';
import type { Database } from './db.ts';
import { HttpError } from './http.ts';

const derive = promisify((password: string, salt: Buffer, callback: (error: Error | null, key: Buffer) => void) => {
  scrypt(password, salt, 64, { N: 2 ** 17, r: 8, p: 1, maxmem: 192 * 1024 ** 2 }, callback);
});
const dummySalt = randomBytes(16);
const dummyKey = randomBytes(64);
const sessionDuration = 24 * 60 * 60 * 1000;
export const createToken = () => randomBytes(32).toString('base64url');
export const hashToken = (value: string) => createHash('sha256').update(value).digest('hex');
const jwtHeader = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
type JwtClaims = { sub: string; jti: string; iat: number; exp: number; iss: string; aud: string };

function jwtKey(db: Database) {
  const configured = process.env.JWT_SECRET;
  if (configured) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(configured) || Buffer.from(configured, 'base64url').length !== 32) {
      throw new Error('JWT_SECRET must be a base64url-encoded 32-byte secret.');
    }
    return Buffer.from(configured, 'base64url');
  }
  let saved = db.one<{ value: string }>('SELECT value FROM app_secrets WHERE name=?', 'api_jwt_hs256');
  if (!saved) {
    db.run('INSERT OR IGNORE INTO app_secrets(name,value) VALUES (?,?)', 'api_jwt_hs256', randomBytes(32).toString('base64url'));
    saved = db.one<{ value: string }>('SELECT value FROM app_secrets WHERE name=?', 'api_jwt_hs256');
  }
  return Buffer.from(saved!.value, 'base64url');
}

function signJwt(db: Database, claims: JwtClaims) {
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const message = `${jwtHeader}.${payload}`;
  return `${message}.${createHmac('sha256', jwtKey(db)).update(message).digest('base64url')}`;
}

function validJwt(db: Database, value: string) {
  const parts = value.split('.');
  if (parts.length !== 3 || parts.some(part => !/^[A-Za-z0-9_-]+$/.test(part))) return false;
  const [header, payload, signature] = parts;
  if (header !== jwtHeader || payload.length > 2048 || signature.length !== 43) return false;
  const expected = createHmac('sha256', jwtKey(db)).update(`${header}.${payload}`).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, 'base64url'))) return false;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as JwtClaims;
    const now = Math.floor(Date.now() / 1000);
    return claims.iss === 'stockroom' && claims.aud === 'stockroom-api'
      && typeof claims.sub === 'string' && /^[0-9a-f-]{36}$/i.test(claims.sub)
      && typeof claims.jti === 'string' && /^[A-Za-z0-9_-]{43}$/.test(claims.jti)
      && Number.isInteger(claims.iat) && Number.isInteger(claims.exp)
      && claims.iat <= now && claims.exp > now && claims.exp - claims.iat <= sessionDuration / 1000;
  } catch { return false; }
}

// Bound concurrent password work so a burst cannot allocate unbounded memory.
let passwordJobs = 0;
async function passwordKey(value: string, salt: Buffer) {
  if (passwordJobs >= 3) throw new HttpError(429, 'Please wait a moment and try again.');
  passwordJobs += 1;
  try { return await derive(value, salt); }
  finally { passwordJobs -= 1; }
}

export async function passwordHash(value: string) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await passwordKey(value, salt)).toString('hex')}`;
}

export async function passwordMatches(value: string, saved?: string) {
  const [salt, hash] = saved ? saved.split(':').map((part) => Buffer.from(part, 'hex')) : [dummySalt, dummyKey];
  const key = await passwordKey(value, salt);
  return timingSafeEqual(key, hash) && Boolean(saved);
}

const cookieName = (secure: boolean) => secure ? '__Host-stockroom-session' : 'stockroom-session';

export function cookieToken(request: Request, secure: boolean) {
  const name = `${cookieName(secure)}=`;
  return request.get('cookie')?.split(';').map((part) => part.trim()).find((part) => part.startsWith(name))?.slice(name.length);
}

export function requestToken(db: Database, request: Request, secure: boolean) {
  const authorization = request.get('authorization');
  if (authorization) {
    const value = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i.exec(authorization)?.[1];
    return value && validJwt(db, value) ? hashToken(value) : undefined;
  }
  const value = cookieToken(request, secure);
  return value && /^[A-Za-z0-9_-]{43}$/.test(value) ? hashToken(value) : undefined;
}

export function startSession(db: Database, userId: string, response: Response, secure: boolean, apiClient = false) {
  const value = apiClient ? signJwt(db, { sub: userId, jti: createToken(), iat: Math.floor(Date.now() / 1000), exp: Math.floor((Date.now() + sessionDuration) / 1000), iss: 'stockroom', aud: 'stockroom-api' }) : createToken();
  db.run('DELETE FROM sessions WHERE expires_at <= ?', Date.now());
  db.run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', hashToken(value), userId, Date.now() + sessionDuration);
  if (apiClient) return { token: value };
  response.cookie(cookieName(secure), value, { httpOnly: true, secure, sameSite: 'lax', path: '/', maxAge: sessionDuration });
  return { signedIn: true };
}

export function endSession(db: Database, request: Request, response: Response, secure: boolean) {
  const current = requestToken(db, request, secure);
  if (current) db.run('DELETE FROM sessions WHERE token_hash = ?', current);
  response.clearCookie(cookieName(secure), { httpOnly: true, secure, sameSite: 'lax', path: '/' });
}

export function makeLimiter() {
  const attempts = new Map<string, { count: number; until: number }>();
  const minutes = 15 * 60 * 1000;
  let nextCleanup = 0;
  return (key: string, maximum: number) => {
    const now = Date.now();
    if (now >= nextCleanup || attempts.size >= 10_000) {
      for (const [entry, attempt] of attempts) if (attempt.until <= now) attempts.delete(entry);
      nextCleanup = now + 60_000;
    }
    const current = attempts.get(key);
    if (current && current.until > now) {
      if (current.count >= maximum) throw new HttpError(429, 'Too many attempts. Wait 15 minutes before trying again.');
      current.count += 1;
      return;
    }
    if (attempts.size >= 10_000) throw new HttpError(429, 'Please wait and try again.');
    attempts.set(key, { count: 1, until: now + minutes });
  };
}
