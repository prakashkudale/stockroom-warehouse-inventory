import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { fixture, password } from './fixture.ts';

test('supplier and unit masters reject duplicates and unauthorized changes and preserve inactive product links',async context=>{
  const app=await fixture();context.after(app.close);
  const owner=await app.register('masters@example.test','Masters');
  const other=await app.register('other-masters@example.test','Other Masters');
  const base='/organizations/'+owner.organization.id,otherBase='/organizations/'+other.organization.id;
  const category=await (await owner.account.call(base+'/categories','POST',{name:'General'})).json();
  const supplier=await (await owner.account.call(base+'/suppliers','POST',{name:'Example Supplier',details:'Sales team'})).json();
  const unit=await (await owner.account.call(base+'/units','POST',{name:'Piece'})).json();
  const body={name:'Bottle',code:'BTL',categoryId:category.id,supplierId:supplier.id,unitId:unit.id,priceCents:500,requestId:randomUUID()};
  const product=await (await owner.account.call(base+'/products','POST',body)).json();
  await owner.account.call(base+'/invitations','POST',{email:'master-manager@example.test',role:'MANAGER',warehouseIds:[]});
  const manager=app.client();
  await manager.call('/invitations/accept','POST',{token:app.latest('master-manager@example.test','invite'),name:'Manager',password});
  for(const [table,choice,field,display] of [['suppliers',supplier,'supplierId','supplier'],['units',unit,'unitId','unit']] as const){
    assert.equal((await manager.call(base+'/'+table)).status,200);
    assert.equal((await manager.call(base+'/'+table,'POST',{name:'Denied'})).status,403);
    assert.equal((await manager.call(base+'/'+table+'/'+choice.id,'PATCH',{...choice,name:'Denied'})).status,403);
    assert.equal((await other.account.call(base+'/'+table)).status,404);
    assert.equal((await other.account.call(base+'/'+table+'/'+choice.id,'PATCH',{...choice,name:'Denied'})).status,404);
    assert.equal((await owner.account.call(base+'/'+table,'POST',{name:'  '+choice.name.toUpperCase()+'  '})).status,409);
    assert.equal((await owner.account.call(base+'/'+table,'POST',{name:' '})).status,400);
    assert.equal((await owner.account.call(base+'/'+table,'POST',{name:'Test',details:'x'.repeat(301)})).status,400);
    const foreign=await (await other.account.call(otherBase+'/'+table,'POST',{name:'Foreign'})).json();
    assert.equal((await owner.account.call(base+'/products','POST',{...body,[field]:foreign.id,code:'FOREIGN',requestId:randomUUID()})).status,400);
    assert.equal((await owner.account.call(base+'/products','POST',{...body,[field]:randomUUID(),code:'MISSING',requestId:randomUUID()})).status,400);
    assert.equal((await owner.account.call(base+'/'+table+'/'+choice.id,'PATCH',{...choice,name:'Renamed '+table,active:false})).status,200);
    assert.equal((await owner.account.call(base+'/'+table+'/'+choice.id,'PATCH',{...choice,name:'Stale'})).status,409);
    const listed=await (await owner.account.call(base+'/products')).json();
    assert.equal(listed[0][display],'Renamed '+table);
    assert.equal((await owner.account.call(base+'/products','POST',{...body,code:'INACTIVE',requestId:randomUUID()})).status,409);
    const current=listed.find((p:{id:string})=>p.id===product.id);
    assert.equal((await owner.account.call(base+'/products/'+product.id,'PATCH',{...current,name:'Updated'})).status,200);
    const saved=await (await owner.account.call(base+'/'+table)).json();
    assert.equal(saved[0].productCount,1);
    assert.equal((await owner.account.call(base+'/'+table+'/'+choice.id,'PATCH',{...saved[0],active:true})).status,200);
  }
  assert.equal((await owner.account.call(base+'/products','POST',{...body,unitId:undefined,code:'NO-UNIT',requestId:randomUUID()})).status,400);
  assert.equal((await owner.account.call(base+'/products','POST',{...body,supplierId:undefined,code:'NO-SUPPLIER',requestId:randomUUID()})).status,400);
  assert.equal((await owner.account.call(base+'/products','POST',{...body,code:'ACTIVE',requestId:randomUUID()})).status,201);
});
