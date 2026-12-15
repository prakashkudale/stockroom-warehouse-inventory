import { createHash, randomUUID } from 'node:crypto';
import { Router, type Request } from 'express';
import { z } from 'zod';
import type { Database } from '../../db.ts';
import { requireUser, type Settings } from '../accounts/auth.ts';
import { HttpError, id, input, text } from '../../http.ts';
import { maxQuantityMilli } from '../../../shared/quantities.ts';
import { audit } from '../organizations/organizations.ts';
import type { Role } from '../../../shared/types.ts';

const quantity = z.number().int().min(0).max(maxQuantityMilli);
const rowInput = z.object({ code: z.string().trim().min(1).max(80), countedMilli: quantity });
const rowsInput = z.array(rowInput).min(1).max(2000);
const revision = z.number().int().min(1);
type Candidate = { productId: string; name: string; code: string; unit: string; beforeMilli: number; reservedMilli: number; revision: number };
type Job = { id: string; organizationId: string; warehouseId: string; actorId: string; actorName: string; reason: string; reference: string; status: string; createdAt: number; completedAt: number | null };
type JobRow = { rowNumber: number; productId: string; productCode: string; productName: string; unitName: string; beforeMilli: number; reservedMilli: number; countedMilli: number; expectedRevision: number; status: string; error: string };

export function bulkCountRoutes(db: Database, settings: Settings) {
  const routes = Router({ mergeParams: true });
  let scheduled = false;
  function scope(req: Request, write = false) {
    const user = requireUser(db, req, settings.secure);
    const organization = input(id, req.params.organizationId), warehouse = input(id, req.params.warehouseId);
    const member = db.one<{ role: Role }>('SELECT role FROM members WHERE organization_id=? AND user_id=?', organization, user.id);
    if (!member) throw new HttpError(404, 'This workspace is unavailable.');
    const allowed = db.one(`SELECT 1 FROM warehouses w WHERE w.organization_id=? AND w.id=? AND w.archived_at IS NULL AND
      (?='ADMIN' OR EXISTS(SELECT 1 FROM warehouse_access a WHERE a.organization_id=w.organization_id AND a.warehouse_id=w.id AND a.user_id=?))`, organization, warehouse, member.role, user.id);
    if (!allowed) throw new HttpError(404, 'This warehouse is unavailable.');
    if (write && member.role === 'STAFF') throw new HttpError(403, 'Only an Admin or assigned Manager can update counts.');
    return { organization, warehouse, user, role: member.role };
  }
  function candidate(organization: string, warehouse: string, code: string) {
    return db.one<Candidate>(`SELECT p.id AS productId,p.name,p.code,u.name AS unit,s.quantity_milli AS beforeMilli,
      s.reserved_milli AS reservedMilli,s.revision FROM products p
      JOIN product_warehouses pw ON pw.organization_id=p.organization_id AND pw.product_id=p.id AND pw.warehouse_id=? AND pw.archived_at IS NULL
      JOIN warehouse_stock s ON s.organization_id=p.organization_id AND s.warehouse_id=? AND s.product_id=p.id
      JOIN units u ON u.id=p.unit_id WHERE p.organization_id=? AND lower(p.code)=lower(?)`, warehouse, warehouse, organization, code);
  }
  function checkRows(organization: string, warehouse: string, rows: z.infer<typeof rowsInput>) {
    const seen = new Set<string>();
    return rows.map((row, index) => {
      const key = row.code.toLocaleLowerCase('en-US');
      const duplicate = seen.has(key); seen.add(key);
      const item = duplicate ? undefined : candidate(organization, warehouse, row.code);
      const error = duplicate ? 'Duplicate product code in file.' : !item ? 'Product is unavailable here or opening stock is not set.' : row.countedMilli < item.reservedMilli ? 'Count cannot be below reserved stock.' : '';
      return { rowNumber: index + 2, code: row.code, countedMilli: row.countedMilli, productId: item?.productId, productName: item?.name, unit: item?.unit,
        beforeMilli: item?.beforeMilli, reservedMilli: item?.reservedMilli, revision: item?.revision, error };
    });
  }
  function jobDetails(jobId: string) {
    const job = db.one<Job>(`SELECT id,organization_id AS organizationId,warehouse_id AS warehouseId,actor_id AS actorId,actor_name AS actorName,
      reason,reference,status,created_at AS createdAt,completed_at AS completedAt FROM bulk_count_jobs WHERE id=?`, jobId);
    if (!job) throw new HttpError(404, 'This job is unavailable.');
    const rows = db.all<JobRow>(`SELECT row_number AS rowNumber,product_id AS productId,product_code AS productCode,product_name AS productName,
      unit_name AS unitName,before_milli AS beforeMilli,reserved_milli AS reservedMilli,counted_milli AS countedMilli,
      expected_revision AS expectedRevision,status,error FROM bulk_count_rows WHERE job_id=? ORDER BY row_number`, jobId);
    return { ...job, rows, total: rows.length, succeeded: rows.filter(r => r.status === 'SUCCEEDED').length,
      skipped: rows.filter(r => r.status === 'SKIPPED').length, failed: rows.filter(r => r.status === 'FAILED').length };
  }
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    setImmediate(processNext);
  }
  function processNext() {
    scheduled = false;
    const job = db.one<Job>(`SELECT id,organization_id AS organizationId,warehouse_id AS warehouseId,actor_id AS actorId,actor_name AS actorName,
      reason,reference,status,created_at AS createdAt,completed_at AS completedAt FROM bulk_count_jobs
      WHERE status IN ('PENDING','RUNNING') ORDER BY created_at,id LIMIT 1`);
    if (!job) return;
    let failedRow = 0;
    try {
      db.run("UPDATE bulk_count_jobs SET status='RUNNING' WHERE id=? AND status='PENDING'", job.id);
      db.transaction(() => {
        const rows = db.all<JobRow>(`SELECT row_number AS rowNumber,product_id AS productId,product_code AS productCode,product_name AS productName,
          unit_name AS unitName,before_milli AS beforeMilli,reserved_milli AS reservedMilli,counted_milli AS countedMilli,
          expected_revision AS expectedRevision,status,error FROM bulk_count_rows WHERE job_id=? AND status='PENDING' ORDER BY row_number`, job.id);
        if (!rows.length) {
          db.run("UPDATE bulk_count_jobs SET status='COMPLETED',completed_at=? WHERE id=?", Date.now(), job.id);
          return;
        }
        const prior = db.one<{count:number}>("SELECT COUNT(*) AS count FROM bulk_count_rows WHERE job_id=? AND status IN ('SUCCEEDED','SKIPPED')",job.id)!.count;
        if (prior) {
          db.run("UPDATE bulk_count_rows SET status='FAILED',error='An older job version already applied earlier rows. Review its history before retrying.' WHERE job_id=? AND status='PENDING'",job.id);
          db.run("UPDATE bulk_count_jobs SET status='COMPLETED',completed_at=? WHERE id=?",Date.now(),job.id);
          return;
        }
        const member = db.one<{ role: Role }>('SELECT role FROM members WHERE organization_id=? AND user_id=?', job.organizationId, job.actorId);
        const allowed = member && member.role !== 'STAFF' && db.one(`SELECT 1 FROM warehouses w WHERE w.organization_id=? AND w.id=? AND w.archived_at IS NULL AND
          (?='ADMIN' OR EXISTS(SELECT 1 FROM warehouse_access a WHERE a.organization_id=w.organization_id AND a.warehouse_id=w.id AND a.user_id=?))`, job.organizationId, job.warehouseId, member.role, job.actorId);
        if (!allowed) throw new HttpError(409,'Permission or warehouse access changed.');
        for (const row of rows) {
          failedRow = row.rowNumber;
          const current = db.one<Candidate>(`SELECT p.id AS productId,p.name,p.code,u.name AS unit,s.quantity_milli AS beforeMilli,
            s.reserved_milli AS reservedMilli,s.revision FROM products p JOIN product_warehouses pw ON pw.organization_id=p.organization_id AND pw.product_id=p.id AND pw.warehouse_id=? AND pw.archived_at IS NULL
            JOIN warehouse_stock s ON s.organization_id=p.organization_id AND s.warehouse_id=? AND s.product_id=p.id JOIN units u ON u.id=p.unit_id
            WHERE p.organization_id=? AND p.id=?`, job.warehouseId, job.warehouseId, job.organizationId, row.productId);
          if (!current) throw new HttpError(409,'Product or opening stock is no longer available.');
          if (current.revision !== row.expectedRevision || current.beforeMilli !== row.beforeMilli || current.unit !== row.unitName) throw new HttpError(409,'Stock changed after preview. Refresh and count again.');
          if (row.countedMilli < current.reservedMilli) throw new HttpError(409,'Count is below reserved stock.');
          if (row.countedMilli === current.beforeMilli) {
            db.run("UPDATE bulk_count_rows SET status='SKIPPED' WHERE job_id=? AND row_number=?", job.id, row.rowNumber);
            continue;
          }
          db.run('UPDATE warehouse_stock SET quantity_milli=?,revision=revision+1 WHERE organization_id=? AND warehouse_id=? AND product_id=?', row.countedMilli, job.organizationId, job.warehouseId, row.productId);
          db.run(`INSERT INTO stock_corrections(id,organization_id,warehouse_id,product_id,before_milli,counted_milli,quantity_milli,reason,reference,unit_name,product_name,product_code,actor_id,actor_name,created_at,request_id)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, randomUUID(), job.organizationId, job.warehouseId, row.productId, current.beforeMilli, row.countedMilli,
            row.countedMilli-current.beforeMilli, job.reason, job.reference || `Bulk count ${job.id}`, current.unit, current.name, current.code, job.actorId, job.actorName, Date.now(), randomUUID());
          audit(db, job.organizationId, job.actorId, 'stock.corrected.bulk', row.productId);
          db.run("UPDATE bulk_count_rows SET status='SUCCEEDED' WHERE job_id=? AND row_number=?", job.id, row.rowNumber);
        }
        db.run("UPDATE bulk_count_jobs SET status='COMPLETED',completed_at=? WHERE id=?", Date.now(), job.id);
      });
    } catch (error) {
      const reason = error instanceof HttpError ? error.message : 'The batch could not be saved. No stock changed. Try again or ask an Admin.';
      db.transaction(() => {
        db.run("UPDATE bulk_count_rows SET status='FAILED',error=CASE WHEN row_number=? THEN ? ELSE ? END WHERE job_id=? AND status='PENDING'",
          failedRow, reason, failedRow ? `Batch not applied because CSV row ${failedRow} failed. No stock changed.` : `Batch not applied: ${reason} No stock changed.`, job.id);
        db.run("UPDATE bulk_count_jobs SET status='COMPLETED',completed_at=? WHERE id=?", Date.now(), job.id);
      });
    }
    schedule();
  }
  routes.post('/warehouses/:warehouseId/bulk-counts/preview', (req, res) => {
    const s = scope(req, true), rows = input(z.object({ rows: rowsInput }), req.body).rows;
    res.json({ rows: checkRows(s.organization, s.warehouse, rows) });
  });
  routes.post('/warehouses/:warehouseId/bulk-counts', (req, res) => {
    const s = scope(req, true);
    const body = input(z.object({ rows: z.array(rowInput.extend({ revision })).min(1).max(2000), reason: text('Reason', 300),
      reference: z.string().trim().max(100).default(''), requestId: id }), req.body);
    const payloadHash = createHash('sha256').update(JSON.stringify({ warehouse: s.warehouse, rows: body.rows, reason: body.reason, reference: body.reference })).digest('hex');
    const jobId = db.transaction(() => {
      const existing = db.one<{ id: string; payload_hash: string }>('SELECT id,payload_hash FROM bulk_count_jobs WHERE organization_id=? AND request_id=?', s.organization, body.requestId);
      if (existing) {
        if (existing.payload_hash !== payloadHash) throw new HttpError(409, 'This submission ID was already used with different details.');
        return existing.id;
      }
      const reviewed = checkRows(s.organization, s.warehouse, body.rows);
      if (reviewed.some((row, index) => row.error || row.revision !== body.rows[index].revision)) throw new HttpError(409, 'Stock or product details changed since preview. Preview the file again.');
      const id = randomUUID(), now = Date.now();
      db.run(`INSERT INTO bulk_count_jobs(id,organization_id,warehouse_id,actor_id,actor_name,reason,reference,status,request_id,payload_hash,created_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?)`, id, s.organization, s.warehouse, s.user.id, s.user.name, body.reason, body.reference, 'PENDING', body.requestId, payloadHash, now);
      for (let i = 0; i < reviewed.length; i++) {
        const row = reviewed[i];
        db.run(`INSERT INTO bulk_count_rows(job_id,row_number,product_id,product_code,product_name,unit_name,before_milli,reserved_milli,counted_milli,expected_revision,status)
          VALUES(?,?,?,?,?,?,?,?,?,?,'PENDING')`, id, row.rowNumber, row.productId!, row.code, row.productName!, row.unit!, row.beforeMilli!, row.reservedMilli!, row.countedMilli, row.revision!);
      }
      return id;
    });
    schedule();
    res.status(202).json({ jobId });
  });
  routes.get('/warehouses/:warehouseId/bulk-counts', (req, res) => {
    const s = scope(req);
    const jobs = db.all<{ id: string }>('SELECT id FROM bulk_count_jobs WHERE organization_id=? AND warehouse_id=? ORDER BY created_at DESC,id DESC LIMIT 20', s.organization, s.warehouse);
    res.json(jobs.map(job => { const { rows, ...summary } = jobDetails(job.id); return summary; }));
  });
  routes.get('/warehouses/:warehouseId/bulk-counts/:jobId', (req, res) => {
    const s = scope(req), job = jobDetails(input(id, req.params.jobId));
    if (job.organizationId !== s.organization || job.warehouseId !== s.warehouse) throw new HttpError(404, 'This job is unavailable.');
    res.json(job);
  });
  schedule();
  return routes;
}
