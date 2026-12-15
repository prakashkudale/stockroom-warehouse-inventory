import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture, password } from './fixture.ts';

test('customer master enforces Admin writes, valid names, tenant isolation and revision checks',async context=>{
  const app=await fixture();context.after(app.close);
  const owner=await app.register('customer-admin@example.test','Customers');
  const other=await app.register('customer-other@example.test','Other Customers');
  const base='/organizations/'+owner.organization.id,path=base+'/customers';
  assert.equal((await app.client().call(path)).status,401);
  assert.equal((await other.account.call(path)).status,404);
  const response=await owner.account.call(path,'POST',{name:'  Acme   Retail  ',details:'Sales team · contact@example.test'});
  assert.equal(response.status,201);
  const customer=await response.json();assert.equal(customer.name,'Acme Retail');
  assert.equal((await owner.account.call(path,'POST',{name:'acme retail'})).status,409);
  for(const body of [{name:' '},{name:'x'.repeat(301)},{name:'Valid',details:'x'.repeat(301)}])
    assert.equal((await owner.account.call(path,'POST',body)).status,400);
  assert.equal((await other.account.call(path+'/'+customer.id,'PATCH',{...customer,name:'Other'})).status,404);
  assert.equal((await owner.account.call(path+'/'+customer.id,'PATCH',{...customer,name:'Acme Stores',active:false})).status,200);
  assert.equal((await owner.account.call(path+'/'+customer.id,'PATCH',{...customer,name:'Stale',active:true})).status,409);
  const saved=(await (await owner.account.call(path)).json())[0];
  assert.equal(saved.active,false);assert.equal(saved.name,'Acme Stores');
  assert.equal((await owner.account.call(path+'/'+customer.id,'PATCH',{...saved,active:true})).status,200);
  await owner.account.call(base+'/invitations','POST',{email:'customer-manager@example.test',role:'MANAGER',warehouseIds:[]});
  const manager=app.client();await manager.call('/invitations/accept','POST',{token:app.latest('customer-manager@example.test','invite'),name:'Manager',password});
  assert.equal((await manager.call(path)).status,200);
  assert.equal((await manager.call(path,'POST',{name:'Denied'})).status,403);
  assert.equal((await manager.call(path+'/'+customer.id,'PATCH',{...saved,active:true})).status,403);
  const session=await (await manager.call('/session')).json();
  await owner.account.call(base+'/members/'+session.user.id,'PATCH',{role:'STAFF',warehouseIds:[]});
  assert.equal((await manager.call(path)).status,403);
});
