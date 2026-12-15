import { randomUUID } from 'node:crypto';
import { Router, type Request } from 'express';
import { z } from 'zod';
import type { Invitation, Role, TeamMember, Warehouse } from '../../../shared/types.ts';
import { deliver, requireUser, type Settings } from '../accounts/auth.ts';
import type { Database } from '../../db.ts';
import { access, email, HttpError, id, input, text } from '../../http.ts';
import { createToken, hashToken, makeLimiter } from '../../security.ts';

const fields = z.object({ name: text('Warehouse name', 100), code: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9-]{0,15}$/, 'Use up to 16 letters, numbers, or dashes.'), city: text('City', 100) });
const revision = z.object({ revision: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER) });
const invitationLife = 7 * 24 * 60 * 60 * 1000;
const warehouseFields = `w.id, w.name, w.code, w.city, w.revision,
  (SELECT COUNT(*) FROM product_warehouses pw WHERE pw.organization_id=w.organization_id AND pw.warehouse_id=w.id AND pw.archived_at IS NULL) AS skuCount`;

export function audit(db: Database, organization: string, actor: string, action: string, subject?: string) {
  db.run('INSERT INTO audit_events (organization_id, actor_id, action, subject, created_at) VALUES (?, ?, ?, ?, ?)',
    organization, actor, action, subject ?? null, Date.now());
}

export function assignWarehouses(db: Database, organization: string, user: string, warehouseIds: string[]) {
  db.run('DELETE FROM warehouse_access WHERE organization_id = ? AND user_id = ?', organization, user);
  for (const warehouse of warehouseIds) db.run('INSERT INTO warehouse_access VALUES (?, ?, ?)', organization, user, warehouse);
}

export function organizationRoutes(db: Database, settings: Settings) {
  const routes = Router({ mergeParams: true });
  const limit = makeLimiter();

  function scope(request: Request, admin = false) {
    const user = requireUser(db, request, settings.secure);
    const organization = input(id, request.params.organizationId);
    const membership = db.one<{ role: Role }>('SELECT role FROM members WHERE organization_id = ? AND user_id = ?', organization, user.id);
    if (!membership || (admin && membership.role !== 'ADMIN')) {
      audit(db, organization, user.id, 'access.denied');
      if (!membership) throw new HttpError(404, 'This workspace is unavailable.');
      throw new HttpError(403, 'Only an Admin can do this.');
    }
    return { organization, user: user.id, role: membership.role };
  }

  function warehouses(current: ReturnType<typeof scope>, warehouseId?: string) {
    const values = [current.organization, current.role, current.user];
    const restriction = warehouseId ? 'AND w.id = ?' : '';
    if (warehouseId) values.push(warehouseId);
    return db.all<Warehouse>(`SELECT ${warehouseFields} FROM warehouses w WHERE w.organization_id = ? AND w.archived_at IS NULL
      AND (? = 'ADMIN' OR EXISTS (SELECT 1 FROM warehouse_access a WHERE a.organization_id = w.organization_id
      AND a.warehouse_id = w.id AND a.user_id = ?)) ${restriction} ORDER BY w.name, w.id`, ...values);
  }

  function warehouse(current: ReturnType<typeof scope>, warehouseId: string) {
    const record = warehouses(current, warehouseId)[0];
    if (record) return record;
    audit(db, current.organization, current.user, 'warehouse.access.denied', warehouseId);
    throw new HttpError(404, 'This warehouse is unavailable.');
  }

  function normalizeAccess(organization: string, role: Role, values: string[]) {
    const warehouseIds = role === 'ADMIN' ? [] : Array.from(new Set(values)).sort();
    for (const value of warehouseIds) {
      if (!db.one('SELECT 1 FROM warehouses WHERE id = ? AND organization_id = ? AND archived_at IS NULL', value, organization)) {
        throw new HttpError(400, 'One of the selected warehouses is no longer available.');
      }
    }
    return warehouseIds;
  }

  function checkCode(organization: string, code: string, except?: string) {
    if (db.one('SELECT 1 FROM warehouses WHERE organization_id = ? AND code = ? AND archived_at IS NULL AND id != ?', organization, code, except ?? '')) {
      throw new HttpError(409, 'This warehouse code is already in use.');
    }
  }

  routes.get('/warehouses', (request, response) => response.json(warehouses(scope(request))));
  routes.get('/warehouses/archived',(request,response)=>{
    const current=scope(request,true);
    response.json(db.all('SELECT id,name,code,city,revision,archived_at AS archivedAt FROM warehouses WHERE organization_id=? AND archived_at IS NOT NULL ORDER BY name,id',current.organization));
  });
  routes.get('/warehouses/:id', (request, response) => response.json(warehouse(scope(request), input(id, request.params.id))));

  routes.post('/warehouses', (request, response) => {
    const current = scope(request, true);
    const body = input(fields.extend({ requestId: id }), request.body);
    const created = db.transaction(() => {
      const existing = db.one<Warehouse>(`SELECT ${warehouseFields} FROM warehouses w WHERE organization_id = ? AND request_id = ?`, current.organization, body.requestId);
      if (existing) {
        if (existing.name !== body.name || existing.code !== body.code || existing.city !== body.city) throw new HttpError(409, 'This save was already submitted with different details. Reload the warehouse list.');
        return { status: 200, record: warehouse(current, existing.id) };
      }
      checkCode(current.organization, body.code);
      const warehouseId = randomUUID();
      db.run('INSERT INTO warehouses (id, organization_id, name, code, city, request_id) VALUES (?, ?, ?, ?, ?, ?)',
        warehouseId, current.organization, body.name, body.code, body.city, body.requestId);
      audit(db, current.organization, current.user, 'warehouse.created', warehouseId);
      return { status: 201, record: warehouse(current, warehouseId) };
    });
    response.status(created.status).json(created.record);
  });

  routes.patch('/warehouses/:id', (request, response) => {
    const current = scope(request, true);
    const target = input(id, request.params.id);
    const body = input(fields.extend(revision.shape), request.body);
    const updated = db.transaction(() => {
      const existing = warehouse(current, target);
      if (existing.revision !== body.revision) throw new HttpError(409, 'Someone changed this warehouse. Reload it before saving.');
      checkCode(current.organization, body.code, target);
      db.run('UPDATE warehouses SET name = ?, code = ?, city = ?, revision = revision + 1 WHERE id = ? AND organization_id = ?',
        body.name, body.code, body.city, target, current.organization);
      audit(db, current.organization, current.user, 'warehouse.updated', target);
      return warehouse(current, target);
    });
    response.json(updated);
  });

  routes.delete('/warehouses/:id', (request, response) => {
    const current = scope(request, true);
    const target = input(id, request.params.id);
    const body = input(revision, request.body);
    db.transaction(() => {
      if (warehouse(current, target).revision !== body.revision) throw new HttpError(409, 'Someone changed this warehouse. Reload it before removing it.');
      if(db.one('SELECT 1 FROM warehouse_stock WHERE organization_id=? AND warehouse_id=? AND quantity_milli>0',current.organization,target)) throw new HttpError(409,'This warehouse has stock. Its quantities must be zero before removal.');
      if(db.one("SELECT 1 FROM purchase_orders WHERE organization_id=? AND warehouse_id=? AND status IN ('DRAFT','CONFIRMED')",current.organization,target))throw new HttpError(409,'This warehouse has open purchase orders. Cancel or complete them before removal.');
      if(db.one("SELECT 1 FROM sales_orders WHERE organization_id=? AND warehouse_id=? AND status IN ('DRAFT','CONFIRMED')",current.organization,target))throw new HttpError(409,'This warehouse has open sales orders. Cancel or ship them before removal.');
      db.run('UPDATE warehouses SET archived_at = ?, revision = revision + 1 WHERE id = ? AND organization_id = ?', Date.now(), target, current.organization);
      audit(db, current.organization, current.user, 'warehouse.archived', target);
    });
    response.status(204).end();
  });

  routes.get('/team', (request, response) => {
    const { organization } = scope(request, true);
    const members = db.all<Omit<TeamMember, 'warehouseIds'>>(`SELECT u.id, u.name, u.email, m.role FROM members m
      JOIN users u ON u.id = m.user_id WHERE m.organization_id = ? ORDER BY u.name, u.email`, organization);
    const assignments = db.all<{ user_id: string; warehouse_id: string }>(`SELECT a.user_id, a.warehouse_id FROM warehouse_access a
      JOIN warehouses w ON w.id = a.warehouse_id WHERE a.organization_id = ? AND w.archived_at IS NULL`, organization);
    const invitations = db.all<Omit<Invitation, 'warehouseIds'>>(`SELECT id, email, name, role, expires_at AS expiresAt FROM invitations
      WHERE organization_id = ? AND accepted_at IS NULL AND cancelled_at IS NULL ORDER BY email`, organization);
    const proposed = db.all<{ invitation_id: string; warehouse_id: string }>(`SELECT a.invitation_id, a.warehouse_id FROM invitation_access a
      JOIN invitations i ON i.id = a.invitation_id JOIN warehouses w ON w.id = a.warehouse_id
      WHERE i.organization_id = ? AND i.accepted_at IS NULL AND i.cancelled_at IS NULL AND w.archived_at IS NULL`, organization);
    response.json({
      members: members.map((member) => ({ ...member, warehouseIds: assignments.filter((item) => item.user_id === member.id).map((item) => item.warehouse_id) })),
      invitations: invitations.map((invite) => ({ ...invite, warehouseIds: proposed.filter((item) => item.invitation_id === invite.id).map((item) => item.warehouse_id) })),
    });
  });

  function checkMember(organization: string, user: string, nextRole?: Role) {
    const member = db.one<{ role: Role }>('SELECT role FROM members WHERE organization_id = ? AND user_id = ?', organization, user);
    if (!member) throw new HttpError(404, 'This teammate is unavailable.');
    if (member.role === 'ADMIN' && nextRole !== 'ADMIN' && !db.one("SELECT 1 FROM members WHERE organization_id = ? AND role = 'ADMIN' AND user_id != ?", organization, user)) {
      throw new HttpError(409, 'The business must keep at least one Admin.');
    }
  }

  routes.patch('/members/:id', (request, response) => {
    const current = scope(request, true);
    const user = input(id, request.params.id);
    const body = input(access, request.body);
    db.transaction(() => {
      checkMember(current.organization, user, body.role);
      const requested = normalizeAccess(current.organization, body.role, body.warehouseIds);
      db.run('UPDATE members SET role = ? WHERE organization_id = ? AND user_id = ?', body.role, current.organization, user);
      assignWarehouses(db, current.organization, user, requested);
      audit(db, current.organization, current.user, 'member.updated', user);
    });
    response.status(204).end();
  });

  routes.delete('/members/:id', (request, response) => {
    const current = scope(request, true);
    const user = input(id, request.params.id);
    db.transaction(() => {
      checkMember(current.organization, user);
      db.run('DELETE FROM members WHERE organization_id = ? AND user_id = ?', current.organization, user);
      audit(db, current.organization, current.user, 'member.removed', user);
    });
    response.status(204).end();
  });

  routes.post('/invitations', async (request, response) => {
    const current = scope(request, true);
    const body = input(access.extend({ email, name: text('Full name', 80).optional() }), request.body);
    limit(`invite:${current.user}`, 30);
    const value = createToken();
    const invitationId = randomUUID();
    db.transaction(() => {
      if (db.one(`SELECT 1 FROM members m JOIN users u ON u.id = m.user_id WHERE m.organization_id = ? AND u.email = ?`, current.organization, body.email)) {
        throw new HttpError(409, 'This person already belongs to the business.');
      }
      if (db.one('SELECT 1 FROM invitations WHERE organization_id = ? AND email = ? AND accepted_at IS NULL AND cancelled_at IS NULL', current.organization, body.email)) {
        throw new HttpError(409, 'An invitation already exists. Resend or cancel it from Team access.');
      }
      const requested = normalizeAccess(current.organization, body.role, body.warehouseIds);
      db.run('INSERT INTO invitations (id, organization_id, email, name, role, token_hash, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        invitationId, current.organization, body.email, body.name ?? null, body.role, hashToken(value), Date.now() + invitationLife);
      for (const warehouseId of requested) db.run('INSERT INTO invitation_access VALUES (?, ?)', invitationId, warehouseId);
      audit(db, current.organization, current.user, 'invitation.created', invitationId);
    });
    const organizationName=db.one<{name:string}>('SELECT name FROM organizations WHERE id=?',current.organization)!.name;
    const delivered = await deliver(settings, body.email, `Join ${organizationName} on Stockroom`, 'invite', value,{name:body.name,organization:organizationName,role:body.role});
    response.status(201).json({ id: invitationId, delivered });
  });

  function pendingInvitation(organization: string, invitation: string) {
    const record = db.one<{ email: string }>('SELECT email FROM invitations WHERE organization_id = ? AND id = ? AND accepted_at IS NULL AND cancelled_at IS NULL', organization, invitation);
    if (!record) throw new HttpError(404, 'This invitation is unavailable.');
    return record;
  }

  routes.post('/invitations/:id/resend', async (request, response) => {
    const current = scope(request, true);
    const idValue = input(id, request.params.id);
    limit(`invite:${current.user}`, 30);
    const value = createToken();
    const { email: recipient } = db.transaction(() => {
      const invitation = pendingInvitation(current.organization, idValue);
      db.run('UPDATE invitations SET token_hash = ?, expires_at = ? WHERE id = ?', hashToken(value), Date.now() + invitationLife, idValue);
      audit(db, current.organization, current.user, 'invitation.resent', idValue);
      return invitation;
    });
    const invite=db.one<{name:string|null;role:Role;organization:string}>(`SELECT i.name,i.role,o.name AS organization FROM invitations i JOIN organizations o ON o.id=i.organization_id WHERE i.id=?`,idValue)!;
    const delivered = await deliver(settings, recipient, `Join ${invite.organization} on Stockroom`, 'invite', value,{name:invite.name??undefined,organization:invite.organization,role:invite.role});
    response.json({ delivered });
  });

  routes.delete('/invitations/:id', (request, response) => {
    const current = scope(request, true);
    const idValue = input(id, request.params.id);
    db.transaction(() => {
      pendingInvitation(current.organization, idValue);
      db.run('UPDATE invitations SET cancelled_at = ? WHERE id = ?', Date.now(), idValue);
      audit(db, current.organization, current.user, 'invitation.cancelled', idValue);
    });
    response.status(204).end();
  });

  return routes;
}
