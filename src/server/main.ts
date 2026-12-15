import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import nodemailer from 'nodemailer';
import { createApp } from './app.ts';
import type { Mail } from './modules/accounts/auth.ts';
import { renderAccountMail } from './modules/accounts/mail-template.ts';
import { openDatabase } from './db.ts';

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';
const origin = new URL(process.env.APP_ORIGIN ?? `http://localhost:${process.argv.includes('--dev') ? 5173 : port}`).origin;
const secure = origin.startsWith('https:');
const smtp = process.env.SMTP_URL;
const from = process.env.MAIL_FROM;
const production = process.env.NODE_ENV === 'production';
if (production && (!secure || !smtp || !from || !process.env.JWT_SECRET)) throw new Error('Production requires an HTTPS APP_ORIGIN, SMTP_URL, MAIL_FROM, and JWT_SECRET.');
if (smtp && !from) throw new Error('Set MAIL_FROM when SMTP_URL is configured.');
if (!smtp && host !== '127.0.0.1' && host !== '::1' && host !== 'localhost') throw new Error('The local outbox is available only on a loopback address.');

const transport = smtp ? nodemailer.createTransport(smtp) : undefined;
async function sendMail(mail: Mail) {
  if (transport) {
    const content = renderAccountMail(mail);
    const result = await transport.sendMail({ from, to: mail.to, subject: mail.subject, ...content });
    if (!result.accepted.length) throw new Error('Email was not accepted by the recipient server.');
    return;
  }
  const directory = resolve(process.env.OUTBOX_DIR ?? 'data/outbox');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await writeFile(join(directory, `${Date.now()}-${randomUUID()}.json`), JSON.stringify({ ...mail, ...renderAccountMail(mail) }, null, 2), { mode: 0o600, flag: 'wx' });
}

const db = openDatabase(process.env.DATABASE_PATH ?? 'data/stockroom.db');
const app = createApp(db, { origin, secure, sendMail }, resolve('dist'));
const server = app.listen(port, host, () => console.log(`Stockroom API on http://${host}:${port}. Browser origin is ${origin}.`));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => server.close(() => db.close()));
