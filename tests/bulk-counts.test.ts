import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { fixture, password } from './fixture.ts';

test('bulk count preview, permissions, queued updates, history and safe retries', async context => {
  const app = await fixture(); context.after(app.close);
  const owner = await app.register('bulk@example.test', 'Bulk');
  const base = `/organizations/${owner.organization.id}`;
  const warehouse = await (await owner.account.call(`${base}/warehouses`, 'POST', { name: 'Main', code: 'MAIN', city: 'Surat', requestId: randomUUID() })).json();
  const stock = `${base}/warehouses/${warehouse.id}`;
  const bulk = `${stock}/bulk-counts`;
  const master = async (kind: string) => (await (await owner.account.call(`${base}/${kind}`, 'POST', { name: 'General' })).json()).id as string;
  const categoryId = await master('categories'), supplierId = await master('suppliers'), unitId = await master('units');
  const create = async (code: string) => (await (await owner.account.call(`${base}/products`, 'POST', { name: code, code, categoryId, supplierId, unitId, priceCents: 100, requestId: randomUUID() })).json()).id as string;
  const first = await create('BULK-1'), second = await create('BULK-2');
  for (const productId of [first, second]) assert.equal((await owner.account.call(`${stock}/opening-stock`, 'POST', { productId, productRevision: 1, quantityMilli: 10000, minimumMilli: 1000, requestId: randomUUID() })).status, 201);
  await owner.account.call(`${base}/invitations`, 'POST', { email: 'bulk-staff@example.test', role: 'STAFF', warehouseIds: [warehouse.id] });
  const staff = app.client(); await staff.call('/invitations/accept', 'POST', { token: app.latest('bulk-staff@example.test', 'invite'), name: 'Staff', password });
  const input = { rows: [{ code: 'BULK-1', countedMilli: 8000 }, { code: 'BULK-2', countedMilli: 10000 }] };
  assert.equal((await staff.call(`${bulk}/preview`, 'POST', input)).status, 403);
  assert.equal((await app.client().call(`${bulk}/preview`, 'POST', input)).status, 401);
  const invalid = await (await owner.account.call(`${bulk}/preview`, 'POST', { rows: [{ code: 'BULK-1', countedMilli: 8000 }, { code: 'BULK-1', countedMilli: 9000 }, { code: 'UNKNOWN', countedMilli: 5 }] })).json();
  assert.match(invalid.rows[1].error, /Duplicate/);
  assert.match(invalid.rows[2].error, /unavailable/);
  const preview = await (await owner.account.call(`${bulk}/preview`, 'POST', input)).json();
  assert.deepEqual(preview.rows.map((row: { revision: number }) => row.revision), [1, 1]);
  const body = { rows: input.rows.map((row: { code: string; countedMilli: number }) => ({ ...row, revision: 1 })), reason: 'Physical count', reference: 'COUNT-DEC', requestId: randomUUID() };
  assert.equal((await owner.account.call(bulk, 'POST', { ...body, rows: [{ ...body.rows[0], revision: 2 }] })).status, 409);
  const started = await owner.account.call(bulk, 'POST', body);
  assert.equal(started.status, 202);
  const { jobId } = await started.json();
  assert.equal((await owner.account.call(bulk, 'POST', body)).status, 202);
  assert.equal((await owner.account.call(bulk, 'POST', { ...body, reason: 'Different' })).status, 409);
  let job: { status: string; succeeded: number; skipped: number; failed: number; rows: { status: string }[] };
  for (let attempt = 0; ; attempt++) {
    job = await (await owner.account.call(`${bulk}/${jobId}`)).json();
    if (job.status === 'COMPLETED') break;
    assert.ok(attempt < 100, 'bulk job did not finish');
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.equal(job.succeeded, 1); assert.equal(job.skipped, 1); assert.equal(job.failed, 0);
  const details = await (await owner.account.call(`${stock}/stock`)).json();
  assert.equal(details.items.find((item: { productId: string }) => item.productId === first).quantityMilli, 8000);
  assert.equal(details.history.filter((item: { kind: string; reference: string }) => item.kind === 'CORRECTION' && item.reference === 'COUNT-DEC').length, 1);
  assert.equal((await staff.call(`${bulk}/${jobId}`)).status, 200);
  assert.equal((await owner.account.call(`${bulk}/preview`, 'POST', input)).status, 200);
  assert.equal((await owner.account.call(bulk, 'POST', { ...body, requestId: randomUUID() })).status, 409);

  app.db.run(`CREATE TRIGGER reject_second_bulk_change BEFORE UPDATE OF quantity_milli ON warehouse_stock
    WHEN NEW.product_id='${second}' AND NEW.quantity_milli=9000
    BEGIN SELECT RAISE(ABORT,'simulated second-row failure'); END`);
  const failing = { rows: [{ code: 'BULK-1', countedMilli: 7000, revision: 2 }, { code: 'BULK-2', countedMilli: 9000, revision: 1 }],
    reason: 'Follow-up physical count', reference: 'COUNT-ROLLBACK', requestId: randomUUID() };
  const queuedFailure = await owner.account.call(bulk, 'POST', failing);
  assert.equal(queuedFailure.status, 202);
  const failedJobId = (await queuedFailure.json() as { jobId: string }).jobId;
  let failedJob: { status: string; succeeded: number; skipped: number; failed: number; rows: { status: string; error: string }[] };
  for (let attempt = 0; ; attempt++) {
    failedJob = await (await owner.account.call(`${bulk}/${failedJobId}`)).json();
    if (failedJob.status === 'COMPLETED') break;
    assert.ok(attempt < 100, 'failed bulk job did not finish');
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.equal(failedJob.succeeded, 0);
  assert.equal(failedJob.skipped, 0);
  assert.equal(failedJob.failed, 2);
  assert.match(failedJob.rows[0].error, /No stock changed/);
  assert.match(failedJob.rows[1].error, /batch could not be saved/i);
  const afterFailure = await (await owner.account.call(`${stock}/stock`)).json();
  assert.equal(afterFailure.items.find((item: { productId: string }) => item.productId === first).quantityMilli, 8000);
  assert.equal(afterFailure.items.find((item: { productId: string }) => item.productId === second).quantityMilli, 10000);
  assert.equal(afterFailure.history.filter((item: { reference: string }) => item.reference === 'COUNT-ROLLBACK').length, 0);
});
