import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { fixture } from './fixture.ts';

test('product and stock pagination apply search, filters and access before counting pages', async context => {
  const app = await fixture(); context.after(app.close);
  const owner = await app.register('pages@example.test', 'Pages');
  const other = await app.register('pages-other@example.test', 'Other');
  const base = `/organizations/${owner.organization.id}`;
  const warehouse = await (await owner.account.call(`${base}/warehouses`, 'POST', { name: 'Main', code: 'MAIN', city: 'Surat', requestId: randomUUID() })).json();
  const stock = `${base}/warehouses/${warehouse.id}/stock`;
  const master = async (kind: string, name: string) => (await (await owner.account.call(`${base}/${kind}`, 'POST', { name })).json()).id as string;
  const categoryA = await master('categories', 'A'), categoryB = await master('categories', 'B');
  const supplierA = await master('suppliers', 'Supplier A'), supplierB = await master('suppliers', 'Supplier B');
  const unitA = await master('units', 'Piece'), unitB = await master('units', 'Box');
  const ids: string[] = [];
  for (let i = 0; i < 27; i++) {
    const second = i >= 13;
    const created = await owner.account.call(`${base}/products`, 'POST', { name: i === 0 ? '100% Cotton' : `Item ${String(i).padStart(2, '0')}`,
      code: `ITEM-${String(i).padStart(2, '0')}`, categoryId: second ? categoryB : categoryA, supplierId: second ? supplierB : supplierA,
      unitId: second ? unitB : unitA, priceCents: 100, warehouseId: warehouse.id, requestId: randomUUID() });
    assert.equal(created.status, 201); ids.push((await created.json()).id);
  }
  const catalog = async (query = '') => (await (await owner.account.call(`${base}/products${query}`)).json()) as { items: { id: string }[]; total: number; page: number; pageSize: number };
  const page1 = await catalog('?page=1&pageSize=25'), page2 = await catalog('?page=2&pageSize=25');
  assert.equal(page1.total, 27); assert.equal(page1.items.length, 25); assert.equal(page2.items.length, 2);
  assert.equal(new Set([...page1.items, ...page2.items].map(item => item.id)).size, 27);
  assert.equal((await catalog(`?categoryId=${categoryB}&supplierId=${supplierB}&unitId=${unitB}`)).total, 14);
  assert.equal((await catalog('?q=%25')).total, 1);
  assert.equal((await catalog('?q=not-found')).total, 0);
  assert.equal((await owner.account.call(`${base}/products?pageSize=26`)).status, 400);
  assert.equal((await owner.account.call(`${base}/products?page=0`)).status, 400);
  for (const [i, quantityMilli] of [[0, 2000], [1, 0], [2, 7000]] as const) {
    assert.equal((await owner.account.call(`${base}/warehouses/${warehouse.id}/opening-stock`, 'POST', { productId: ids[i], productRevision: 1, quantityMilli, minimumMilli: 5000, requestId: randomUUID() })).status, 201);
  }
  const getStock = async (query = '') => (await (await owner.account.call(`${stock}${query}`)).json()) as { items: { productId: string }[]; total: number; history: {id:string}[]; historyTotal:number };
  assert.equal((await getStock()).total, 27); assert.equal((await getStock()).items.length, 25);
  assert.equal((await getStock('?page=2&pageSize=25')).items.length, 2);
  assert.equal((await getStock('?status=LOW')).total, 1);
  assert.equal((await getStock('?status=OUT')).total, 1);
  assert.equal((await getStock('?status=AVAILABLE')).total, 2);
  assert.equal((await getStock('?status=UNINITIALIZED')).total, 24);
  assert.equal((await getStock(`?categoryId=${categoryB}`)).total, 14);
  assert.equal((await getStock('?q=%25')).total, 1);
  assert.equal((await owner.account.call(`${stock}?status=INVALID`)).status, 400);
  assert.equal((await owner.account.call(`${stock}?pageSize=1`)).status, 400);
  assert.equal((await other.account.call(`${base}/products?q=Item`)).status, 404);
  assert.equal((await other.account.call(`${stock}?status=ALL`)).status, 404);
  for (let i = 3; i < ids.length; i++) {
    assert.equal((await owner.account.call(`${stock.replace('/stock', '')}/opening-stock`, 'POST', {productId:ids[i],productRevision:1,quantityMilli:0,minimumMilli:0,requestId:randomUUID()})).status, 201);
  }
  const recent = await getStock('?historyPage=1&historyPageSize=25');
  const older = await getStock('?historyPage=2&historyPageSize=25');
  assert.equal(recent.historyTotal, 27);
  assert.equal(recent.history.length, 25);
  assert.equal(older.history.length, 2);
  assert.equal(new Set([...recent.history,...older.history].map(entry=>entry.id)).size, 27);
  assert.equal((await owner.account.call(`${stock}?historyPageSize=5`)).status, 400);
});
