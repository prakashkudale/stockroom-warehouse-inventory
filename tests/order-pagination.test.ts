import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { fixture } from './fixture.ts';

test('purchase and sales lists page and filter on the server without crossing businesses', async context => {
  const app=await fixture();context.after(app.close);
  const owner=await app.register('order-pages@example.test','Order Pages');
  const outsider=await app.register('other-order-pages@example.test','Other Order Pages');
  const base='/organizations/'+owner.organization.id;
  const warehouse=await (await owner.account.call(base+'/warehouses','POST',{name:'Main',code:'MAIN',city:'Surat',requestId:randomUUID()})).json();
  const master=async(kind:string,name:string)=>(await (await owner.account.call(base+'/'+kind,'POST',{name})).json()).id as string;
  const categoryId=await master('categories','General'),supplierId=await master('suppliers','Supplier'),unitId=await master('units','Piece'),customerId=await master('customers','Customer');
  const productId=(await (await owner.account.call(base+'/products','POST',{name:'Water',code:'WTR',categoryId,supplierId,unitId,priceCents:100,warehouseId:warehouse.id,requestId:randomUUID()})).json()).id as string;
  assert.equal((await owner.account.call(base+'/warehouses/'+warehouse.id+'/opening-stock','POST',{productId,productRevision:1,quantityMilli:27000,minimumMilli:0,requestId:randomUUID()})).status,201);
  const purchase=base+'/purchase-orders',sales=base+'/sales-orders';
  for(let i=0;i<27;i++){
    const reference=i===7?'SPECIAL%REF':`REF-${i}`;
    assert.equal((await owner.account.call(purchase,'POST',{warehouseId:warehouse.id,supplierId,reference,lines:[{productId,unitId,quantityMilli:1000,priceCents:100}],requestId:randomUUID()})).status,201);
    assert.equal((await owner.account.call(sales,'POST',{warehouseId:warehouse.id,customerId,reference,lines:[{productId,unitId,quantityMilli:1000}],requestId:randomUUID()})).status,201);
  }
  for(const path of [purchase,sales]){
    const first=await (await owner.account.call(path+'?page=1&pageSize=25')).json();
    const second=await (await owner.account.call(path+'?page=2&pageSize=25')).json();
    assert.equal(first.total,27);assert.equal(first.items.length,25);assert.equal(second.items.length,2);
    assert.equal(new Set([...first.items,...second.items].map((item:{id:string})=>item.id)).size,27);
    assert.equal((await (await owner.account.call(path+'?q=SPECIAL%25REF')).json()).total,1);
    assert.equal((await (await owner.account.call(path+'?q=not-found')).json()).total,0);
    assert.equal((await (await owner.account.call(path+'?status=DRAFT')).json()).total,27);
    assert.equal((await owner.account.call(path+'?pageSize=26')).status,400);
    assert.equal((await owner.account.call(path+'?page=0')).status,400);
    assert.equal((await owner.account.call(path+'?status=INVALID')).status,400);
    assert.equal((await outsider.account.call(path)).status,404);
  }
});
