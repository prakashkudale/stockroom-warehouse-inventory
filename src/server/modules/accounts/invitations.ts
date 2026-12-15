import { randomUUID } from 'node:crypto';
import type { Router } from 'express';
import { z } from 'zod';
import type { Role } from '../../../shared/types.ts';
import { currentUser, signIn, type Settings } from './auth.ts';
import type { Database } from '../../db.ts';
import { HttpError, input, password, text, token } from '../../http.ts';
import { assignWarehouses, audit } from '../organizations/organizations.ts';
import { hashToken, makeLimiter, passwordHash } from '../../security.ts';

export function addInvitationRoutes(api: Router, db: Database, settings: Settings) {
  const limit = makeLimiter();
  const link = z.object({ token });
  const acceptance = link.extend({ name: text('Name', 80).optional(), password: password.optional() });

  function lookup(value: string) {
    const invite = db.one<{ id: string; organization_id: string; email: string; name: string | null; role: Role; organization: string }>(`
      SELECT i.id, i.organization_id, i.email, i.name, i.role, o.name AS organization FROM invitations i JOIN organizations o ON o.id = i.organization_id
      WHERE i.token_hash = ? AND i.expires_at > ? AND i.cancelled_at IS NULL AND i.accepted_at IS NULL`, hashToken(value), Date.now());
    if (!invite) throw new HttpError(410, 'This invitation has expired or is no longer available. Ask an Admin for a new one.');
    return invite;
  }

  function assigned(invite: ReturnType<typeof lookup>) {
    return db.all<{ id: string; name: string }>(`SELECT w.id, w.name FROM invitation_access a JOIN warehouses w ON w.id = a.warehouse_id
      WHERE a.invitation_id = ? AND w.organization_id = ? AND w.archived_at IS NULL ORDER BY w.name, w.id`, invite.id, invite.organization_id);
  }

  api.post('/invitations/preview', (request, response) => {
    const invite = lookup(input(link, request.body).token);
    response.json({ email: invite.email, name: invite.name, organization: invite.organization, role: invite.role,
      warehouses: assigned(invite), accountExists: Boolean(db.one('SELECT 1 FROM users WHERE email = ?', invite.email)) });
  });

  api.post('/invitations/accept', async (request, response) => {
    const body = input(acceptance, request.body);
    limit(`accept:${request.ip}`, 25);
    const invite = lookup(body.token);
    const user = currentUser(db, request, settings.secure);
    if (user && user.email !== invite.email) throw new HttpError(403, 'This invitation is for a different email address. Switch accounts to continue.');
    let hash: string | undefined;
    if (!user) {
      if (db.one('SELECT 1 FROM users WHERE email = ?', invite.email)) throw new HttpError(401, 'Sign in with the invited email address to continue.');
      if (!body.name || !body.password) throw new HttpError(400, 'Enter your name and choose a password.');
      hash = await passwordHash(body.password);
    }
    const userId = db.transaction(() => {
      const current = lookup(body.token);
      let memberId = user?.id;
      if (memberId && !currentUser(db, request, settings.secure)) throw new HttpError(401, 'Your session expired. Sign in to continue.');
      if (!memberId) {
        if (!hash || !body.name || db.one('SELECT 1 FROM users WHERE email = ?', current.email)) {
          throw new HttpError(401, 'Sign in with the invited email address to continue.');
        }
        memberId = randomUUID();
        db.run('INSERT INTO users VALUES (?, ?, ?, ?)', memberId, current.email, body.name, hash);
        db.run('DELETE FROM registrations WHERE email = ?', current.email);
      }
      if (!db.one('SELECT 1 FROM members WHERE organization_id = ? AND user_id = ?', current.organization_id, memberId)) {
        db.run('INSERT INTO members VALUES (?, ?, ?)', current.organization_id, memberId, current.role);
        assignWarehouses(db, current.organization_id, memberId, assigned(current).map((warehouse) => warehouse.id));
      }
      db.run('UPDATE invitations SET accepted_at = ? WHERE id = ?', Date.now(), current.id);
      audit(db, current.organization_id, memberId, 'invitation.accepted', current.id);
      return memberId;
    });
    signIn(db, settings, request, response, userId, false, 201, invite.organization_id);
  });
}
