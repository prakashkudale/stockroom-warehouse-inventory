import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../src/server/db.ts';

test('existing free-text categories become shared choices without losing products and migration can repeat',()=>{
  const folder=mkdtempSync(join(tmpdir(),'stockroom-migration-'));
  try{
    const path=join(folder,'test.db');
    const legacy=new DatabaseSync(path);
    legacy.exec(readFileSync(new URL('../src/server/schema.sql',import.meta.url),'utf8').replace('  category_id TEXT REFERENCES categories(id),','').replace('  supplier_id TEXT REFERENCES suppliers(id),','').replace('  unit_id TEXT REFERENCES units(id),','').replace('  reserved_milli INTEGER NOT NULL DEFAULT 0 CHECK(reserved_milli>=0 AND reserved_milli<=quantity_milli),','').replace('  warehouse_id TEXT NOT NULL,\n  archived_at INTEGER,\n  revision INTEGER NOT NULL DEFAULT 1,','  warehouse_id TEXT NOT NULL,'));
    legacy.prepare('INSERT INTO organizations VALUES(?,?)').run('org','Example');
    for(const [id,category] of [['p1','  Home   Goods '],['p2','home goods']])
      legacy.prepare('INSERT INTO products(id,organization_id,name,code,category,price_cents,supplier,request_id) VALUES(?,?,?,?,?,?,?,?)').run(id,'org','Bottle',id,category,500,'Supplier',id);
    legacy.close();
    const migrated=openDatabase(path);
    assert.equal(migrated.all('SELECT * FROM categories').length,1);
    const products=migrated.all<{category_id:string;price_cents:number}>('SELECT * FROM products');
    assert.equal(products.length,2);
    assert.equal(products[0].category_id,products[1].category_id);
    assert.equal(products[0].price_cents,500);
    assert.equal(migrated.all('SELECT * FROM suppliers').length,1);
    assert.equal(migrated.all('SELECT * FROM products WHERE supplier_id IS NULL').length,0);
    assert.equal(migrated.all('SELECT * FROM products WHERE unit_id IS NULL').length,2);
    assert.ok(migrated.all<{name:string}>('PRAGMA table_info(warehouse_stock)').some(column=>column.name==='reserved_milli'));
    assert.ok(migrated.all<{name:string}>('PRAGMA table_info(product_warehouses)').some(column=>column.name==='archived_at'));
    assert.ok(migrated.all<{name:string}>('PRAGMA table_info(product_warehouses)').some(column=>column.name==='revision'));
    migrated.close();
    const repeated=openDatabase(path);
    assert.equal(repeated.all('SELECT * FROM categories').length,1);
    assert.equal(repeated.all('SELECT * FROM suppliers').length,1);
    repeated.close();
  }finally{rmSync(folder,{recursive:true,force:true});}
});
