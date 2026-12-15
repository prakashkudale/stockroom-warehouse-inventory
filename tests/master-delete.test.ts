import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { fixture, password } from './fixture.ts';

test('unused masters can be deleted; linked products and orders preserve their masters', async context => {
  const app = await fixture(); context.after(app.close);
  const owner = await app.register('delete-master@example.test', 'Owner');
  const outsider = await app.register('delete-master-other@example.test', 'Other');
  const base = `/organizations/${owner.organization.id}`;
  const create = async (kind: string, name: string) => (await (await owner.account.call(`${base}/${kind}`, 'POST', { name })).json()).id as string;
  for (const kind of ['categories', 'suppliers', 'units', 'customers'] as const) {
    const id = await create(kind, `Unused ${kind}`), path = `${base}/${kind}/${id}`;
    const list = await (await owner.account.call(`${base}/${kind}`)).json();
    assert.equal(list.find((item: { id: string }) => item.id === id).canDelete, true);
    assert.equal((await app.client().call(path, 'DELETE', { revision: 1 })).status, 401);
    assert.equal((await outsider.account.call(path, 'DELETE', { revision: 1 })).status, 404);
    assert.equal((await owner.account.call(path, 'DELETE', { revision: 2 })).status, 409);
    assert.equal((await owner.account.call(path, 'DELETE', { revision: 1 })).status, 204);
    assert.equal((await owner.account.call(path, 'DELETE', { revision: 1 })).status, 404);
    const after = await (await owner.account.call(`${base}/${kind}`)).json();
    assert.equal(after.some((item: { id: string }) => item.id === id), false);
  }
  const categoryId = await create('categories', 'Used category'), supplierId = await create('suppliers', 'Used supplier'), unitId = await create('units', 'Used unit'), customerId = await create('customers', 'Used customer');
  const warehouse = await (await owner.account.call(`${base}/warehouses`, 'POST', { name: 'Main', code: 'MAIN', city: 'Surat', requestId: randomUUID() })).json();
  const product = await (await owner.account.call(`${base}/products`, 'POST', { name: 'Water', code: 'WATER', categoryId, supplierId, unitId, priceCents: 100, warehouseId: warehouse.id, requestId: randomUUID() })).json();
  for (const [kind, id] of [['categories', categoryId], ['suppliers', supplierId], ['units', unitId]] as const) {
    const list = await (await owner.account.call(`${base}/${kind}`)).json();
    assert.equal(list.find((item: { id: string }) => item.id === id).canDelete, false);
    assert.equal((await owner.account.call(`${base}/${kind}/${id}`, 'DELETE', { revision: 1 })).status, 409);
  }
  await owner.account.call(`${base}/invitations`, 'POST', { email: 'delete-master-staff@example.test', role: 'STAFF', warehouseIds: [warehouse.id] });
  const staff = app.client(); await staff.call('/invitations/accept', 'POST', { token: app.latest('delete-master-staff@example.test', 'invite'), name: 'Staff', password });
  assert.equal((await staff.call(`${base}/categories/${categoryId}`, 'DELETE', { revision: 1 })).status, 403);
  assert.equal((await owner.account.call(`${base}/warehouses/${warehouse.id}/opening-stock`, 'POST', { productId: product.id, productRevision: 1, quantityMilli: 5000, minimumMilli: 0, requestId: randomUUID() })).status, 201);
  const sales = await owner.account.call(`${base}/sales-orders`, 'POST', { warehouseId: warehouse.id, customerId, lines: [{ productId: product.id, unitId, quantityMilli: 1000 }], requestId: randomUUID() });
  assert.equal(sales.status, 201);
  const customers = await (await owner.account.call(`${base}/customers`)).json();
  assert.equal(customers.find((item: { id: string }) => item.id === customerId).canDelete, false);
  assert.equal((await owner.account.call(`${base}/customers/${customerId}`, 'DELETE', { revision: 1 })).status, 409);
  const replacementSupplierId = await create('suppliers', 'New supplier');
  assert.equal((await owner.account.call(`${base}/purchase-orders`, 'POST', { warehouseId: warehouse.id, supplierId, lines: [{ productId: product.id, unitId, quantityMilli: 1000, priceCents: 100 }], requestId: randomUUID() })).status, 201);
  assert.equal((await owner.account.call(`${base}/products/${product.id}`, 'PATCH', { name: 'Water', code: 'WATER', categoryId, supplierId: replacementSupplierId, unitId, priceCents: 100, revision: 1 })).status, 200);
  const suppliers = await (await owner.account.call(`${base}/suppliers`)).json();
  assert.equal(suppliers.find((item: { id: string }) => item.id === supplierId).productCount, 0);
  assert.equal(suppliers.find((item: { id: string }) => item.id === supplierId).canDelete, false);
  assert.equal((await owner.account.call(`${base}/suppliers/${supplierId}`, 'DELETE', { revision: 1 })).status, 409);
});
