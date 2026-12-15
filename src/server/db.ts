import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { randomUUID } from 'node:crypto';

const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');

export function openDatabase(path: string) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const database = new DatabaseSync(path, { enableForeignKeyConstraints: true });
  database.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;');
  database.exec(schema);
  database.exec('BEGIN IMMEDIATE');
  try {
    const invitationColumns=database.prepare('PRAGMA table_info(invitations)').all();
    if(!invitationColumns.some(column=>column.name==='name'))database.exec('ALTER TABLE invitations ADD COLUMN name TEXT');
    const transferColumns=database.prepare('PRAGMA table_info(stock_transfers)').all();
    if(!transferColumns.some(column=>column.name==='opening_quantity'))database.exec('ALTER TABLE stock_transfers ADD COLUMN opening_quantity INTEGER');
    if(!transferColumns.some(column=>column.name==='opening_minimum'))database.exec('ALTER TABLE stock_transfers ADD COLUMN opening_minimum INTEGER');
    const movementColumns=database.prepare('PRAGMA table_info(stock_movements)').all();
    if(!movementColumns.some(column=>column.name==='arrival_source'))database.exec("ALTER TABLE stock_movements ADD COLUMN arrival_source TEXT CHECK(arrival_source IN ('CUSTOMER_RETURN','OTHER'))");
    const assignmentColumns=database.prepare('PRAGMA table_info(product_warehouses)').all();
    if(!assignmentColumns.some(column=>column.name==='archived_at'))database.exec('ALTER TABLE product_warehouses ADD COLUMN archived_at INTEGER');
    if(!assignmentColumns.some(column=>column.name==='revision'))database.exec('ALTER TABLE product_warehouses ADD COLUMN revision INTEGER NOT NULL DEFAULT 1');
    const stockColumns=database.prepare('PRAGMA table_info(warehouse_stock)').all();
    if(!stockColumns.some(column=>column.name==='reserved_milli')) database.exec('ALTER TABLE warehouse_stock ADD COLUMN reserved_milli INTEGER NOT NULL DEFAULT 0 CHECK(reserved_milli>=0 AND reserved_milli<=quantity_milli)');
    const columns = database.prepare('PRAGMA table_info(products)').all();
    if (!columns.some(column => column.name === 'category_id')) database.exec('ALTER TABLE products ADD COLUMN category_id TEXT REFERENCES categories(id)');
    if (!columns.some(column => column.name === 'supplier_id')) database.exec('ALTER TABLE products ADD COLUMN supplier_id TEXT REFERENCES suppliers(id)');
    if (!columns.some(column => column.name === 'unit_id')) database.exec('ALTER TABLE products ADD COLUMN unit_id TEXT REFERENCES units(id)');
    if (!columns.some(column => column.name === 'creation_warehouse_id')) {
      database.exec('ALTER TABLE products ADD COLUMN creation_warehouse_id TEXT');
      database.exec('UPDATE products SET creation_warehouse_id=(SELECT warehouse_id FROM product_warehouses pw WHERE pw.product_id=products.id AND pw.organization_id=products.organization_id LIMIT 1)');
    }
    const oldSuppliers = database.prepare('SELECT id,organization_id,supplier FROM products WHERE supplier_id IS NULL').all();
    for (const record of oldSuppliers) {
      const name = String(record.supplier).normalize('NFKC').trim().replace(/\s+/g, ' ');
      const key = name.toLowerCase();
      let supplier = database.prepare('SELECT id FROM suppliers WHERE organization_id=? AND name_key=?').get(record.organization_id,key);
      if (!supplier) {
        supplier = {id:randomUUID()};
        database.prepare('INSERT INTO suppliers(id,organization_id,name,name_key) VALUES(?,?,?,?)').run(supplier.id,record.organization_id,name,key);
      }
      database.prepare('UPDATE products SET supplier_id=? WHERE id=?').run(supplier.id,record.id);
    }
    const records = database.prepare('SELECT id,organization_id,category FROM products WHERE category_id IS NULL').all();
    for (const record of records) {
      const name = String(record.category).normalize('NFKC').trim().replace(/\s+/g, ' ');
      const key = name.toLowerCase();
      let category = database.prepare('SELECT id FROM categories WHERE organization_id=? AND name_key=?').get(record.organization_id, key);
      if (!category) {
        category = { id: randomUUID() };
        database.prepare('INSERT INTO categories(id,organization_id,name,name_key) VALUES(?,?,?,?)').run(category.id, record.organization_id, name, key);
      }
      database.prepare('UPDATE products SET category_id=? WHERE id=?').run(category.id, record.id);
    }
    database.exec('COMMIT');
  } catch (error) {
    database.exec('ROLLBACK');
    database.close();
    throw error;
  }

  return {
    one<T>(sql: string, ...values: SQLInputValue[]) {
      return database.prepare(sql).get(...values) as T | undefined;
    },
    all<T>(sql: string, ...values: SQLInputValue[]) {
      return database.prepare(sql).all(...values) as T[];
    },
    run(sql: string, ...values: SQLInputValue[]) {
      return database.prepare(sql).run(...values);
    },
    transaction<T>(write: () => T): T {
      database.exec('BEGIN IMMEDIATE');
      try {
        const result = write();
        database.exec('COMMIT');
        return result;
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
    },
    close: () => database.close(),
  };
}

export type Database = ReturnType<typeof openDatabase>;
