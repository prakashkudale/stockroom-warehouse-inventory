import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { openDatabase } from '../src/server/db.ts';
import { passwordHash } from '../src/server/security.ts';
import { lineTotal } from '../src/shared/money.ts';

const databasePath = resolve('data/demo/stockroom.db');
const credentialsPath = resolve('data/demo/credentials.txt');
if (existsSync(databasePath) || existsSync(credentialsPath)) {
  throw new Error('Demo data already exists in data/demo. The seed will not overwrite it.');
}

const password = randomBytes(18).toString('base64url');
const hash = await passwordHash(password);
mkdirSync(dirname(databasePath), { recursive: true });
const db = openDatabase(databasePath);
const organization = randomUUID();
const otherOrganization = randomUUID();
const now = Date.now();
const people = {
  admin: { id: randomUUID(), name: 'Aarav Mehta', email: 'admin@stockroom-demo.test', role: 'ADMIN' },
  manager: { id: randomUUID(), name: 'Priya Shah', email: 'manager@stockroom-demo.test', role: 'MANAGER' },
  staff: { id: randomUUID(), name: 'Rohan Das', email: 'staff@stockroom-demo.test', role: 'STAFF' },
} as const;
const warehouses = {
  mumbai: { id: randomUUID(), name: 'Mumbai Central Hub', code: 'MUM-01', city: 'Mumbai' },
  surat: { id: randomUUID(), name: 'Surat West Hub', code: 'SRT-02', city: 'Surat' },
  bengaluru: { id: randomUUID(), name: 'Bengaluru Tech Depot', code: 'BLR-03', city: 'Bengaluru' },
} as const;
const categories = { beverage: randomUUID(), packaging: randomUUID(), electronics: randomUUID() };
const suppliers = { freshline: randomUUID(), packworks: randomUUID(), techsource: randomUUID() };
const units = { piece: randomUUID(), box: randomUUID() };
const customers = { retail: randomUUID(), office: randomUUID() };
const products = [
  { id: randomUUID(), name: 'Water Bottle', code: 'WTR-001', category: 'Beverages', categoryId: categories.beverage, supplier: 'Freshline Supply', supplierId: suppliers.freshline, unitId: units.piece, unit: 'Piece', priceCents: 5000, locations: [{ warehouse: warehouses.mumbai, quantity: 26000, minimum: 10000 }, { warehouse: warehouses.surat, quantity: 8000, minimum: 5000 }] },
  { id: randomUUID(), name: 'Packing Box', code: 'BOX-010', category: 'Packaging', categoryId: categories.packaging, supplier: 'Packworks', supplierId: suppliers.packworks, unitId: units.box, unit: 'Box', priceCents: 2500, locations: [{ warehouse: warehouses.mumbai, quantity: 4000, minimum: 10000 }, { warehouse: warehouses.surat, quantity: 20000, minimum: 5000 }] },
  { id: randomUUID(), name: 'Shipping Label', code: 'LBL-020', category: 'Packaging', categoryId: categories.packaging, supplier: 'Packworks', supplierId: suppliers.packworks, unitId: units.piece, unit: 'Piece', priceCents: 200, locations: [{ warehouse: warehouses.mumbai, quantity: 0, minimum: 1000 }, { warehouse: warehouses.bengaluru, quantity: null, minimum: 1000 }] },
  { id: randomUUID(), name: 'USB-C Cable', code: 'CBL-030', category: 'Electronics', categoryId: categories.electronics, supplier: 'Techsource', supplierId: suppliers.techsource, unitId: units.piece, unit: 'Piece', priceCents: 1299, locations: [{ warehouse: warehouses.mumbai, quantity: 15000, minimum: 5000 }, { warehouse: warehouses.bengaluru, quantity: 12000, minimum: 3000 }] },
  { id: randomUUID(), name: 'Barcode Scanner', code: 'SCN-040', category: 'Electronics', categoryId: categories.electronics, supplier: 'Techsource', supplierId: suppliers.techsource, unitId: units.piece, unit: 'Piece', priceCents: 9900, locations: [{ warehouse: warehouses.bengaluru, quantity: 3000, minimum: 2000 }] },
  { id: randomUUID(), name: 'Packing Tape', code: 'TAP-050', category: 'Packaging', categoryId: categories.packaging, supplier: 'Packworks', supplierId: suppliers.packworks, unitId: units.piece, unit: 'Piece', priceCents: 350, locations: [{ warehouse: warehouses.surat, quantity: 9000, minimum: 2000 }] },
] as const;

try {
  db.transaction(() => {
    db.run('INSERT INTO organizations(id,name) VALUES(?,?)', organization, 'Northstar Distribution');
    db.run('INSERT INTO organizations(id,name) VALUES(?,?)', otherOrganization, 'Harborline Retail');
    for (const person of Object.values(people)) {
      db.run('INSERT INTO users(id,email,name,password_hash) VALUES(?,?,?,?)', person.id, person.email, person.name, hash);
      db.run('INSERT INTO members(organization_id,user_id,role) VALUES(?,?,?)', organization, person.id, person.role);
    }
    const otherAdmin = { id: randomUUID(), name: 'Mira Kapoor', email: 'admin@harborline-demo.test' };
    db.run('INSERT INTO users(id,email,name,password_hash) VALUES(?,?,?,?)', otherAdmin.id, otherAdmin.email, otherAdmin.name, hash);
    db.run('INSERT INTO members(organization_id,user_id,role) VALUES(?,?,?)', otherOrganization, otherAdmin.id, 'ADMIN');
    db.run('INSERT INTO warehouses(id,organization_id,name,code,city,request_id) VALUES(?,?,?,?,?,?)', randomUUID(), otherOrganization, 'Harborline Depot', 'HBR-01', 'Pune', randomUUID());
    for (const warehouse of Object.values(warehouses)) db.run('INSERT INTO warehouses(id,organization_id,name,code,city,request_id) VALUES(?,?,?,?,?,?)', warehouse.id, organization, warehouse.name, warehouse.code, warehouse.city, randomUUID());
    for (const warehouse of [warehouses.mumbai, warehouses.surat]) db.run('INSERT INTO warehouse_access(organization_id,user_id,warehouse_id) VALUES(?,?,?)', organization, people.manager.id, warehouse.id);
    db.run('INSERT INTO warehouse_access(organization_id,user_id,warehouse_id) VALUES(?,?,?)', organization, people.staff.id, warehouses.surat.id);
    for (const [id, name] of [[categories.beverage, 'Beverages'], [categories.packaging, 'Packaging'], [categories.electronics, 'Electronics']])
      db.run('INSERT INTO categories(id,organization_id,name,name_key) VALUES(?,?,?,?)', id, organization, name, name.toLowerCase());
    for (const [id, name, details] of [[suppliers.freshline, 'Freshline Supply', 'supply@freshline.example'], [suppliers.packworks, 'Packworks', 'orders@packworks.example'], [suppliers.techsource, 'Techsource', 'sales@techsource.example']])
      db.run('INSERT INTO suppliers(id,organization_id,name,name_key,details) VALUES(?,?,?,?,?)', id, organization, name, name.toLowerCase(), details);
    for (const [id, name] of [[units.piece, 'Piece'], [units.box, 'Box']]) db.run('INSERT INTO units(id,organization_id,name,name_key) VALUES(?,?,?,?)', id, organization, name, name.toLowerCase());
    for (const [id, name, details] of [[customers.retail, 'Retail Corner', 'orders@retailcorner.example'], [customers.office, 'Office Lane', 'buyer@officelane.example']])
      db.run('INSERT INTO customers(id,organization_id,name,name_key,details) VALUES(?,?,?,?,?)', id, organization, name, name.toLowerCase(), details);
    for (const product of products) {
      db.run(`INSERT INTO products(id,organization_id,name,code,category,category_id,price_cents,supplier,supplier_id,unit_id,creation_warehouse_id,request_id)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`, product.id, organization, product.name, product.code, product.category, product.categoryId, product.priceCents, product.supplier, product.supplierId, product.unitId, product.locations[0].warehouse.id, randomUUID());
      for (const location of product.locations) {
        db.run('INSERT INTO product_warehouses(organization_id,product_id,warehouse_id) VALUES(?,?,?)', organization, product.id, location.warehouse.id);
        if (location.quantity === null) continue;
        db.run('INSERT INTO warehouse_stock(organization_id,warehouse_id,product_id,quantity_milli,minimum_milli) VALUES(?,?,?,?,?)', organization, location.warehouse.id, product.id, location.quantity, location.minimum);
        db.run(`INSERT INTO stock_history(id,organization_id,warehouse_id,product_id,quantity_milli,minimum_milli,unit_name,product_name,product_code,actor_id,actor_name,created_at,request_id)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`, randomUUID(), organization, location.warehouse.id, product.id, location.quantity, location.minimum, product.unit, product.name, product.code, people.admin.id, people.admin.name, now, randomUUID());
      }
    }
    const purchase = products[1], purchaseOrder = randomUUID(), purchaseQuantity = 5000;
    const purchasePayload = JSON.stringify({ warehouseId: warehouses.mumbai.id, supplierId: suppliers.packworks, reference: 'DEMO-PO', notes: '', lines: [{ productId: purchase.id, unitId: purchase.unitId, quantityMilli: purchaseQuantity, priceCents: purchase.priceCents }] });
    db.run(`INSERT INTO purchase_orders(id,organization_id,number,warehouse_id,supplier_id,supplier_name,status,reference,notes,total_cents,revision,created_at,updated_at,request_id,creation_payload)
      VALUES(?,?,?,?,?,?,'CONFIRMED',?,?,?,?,?,?,?,?)`, purchaseOrder, organization, 1, warehouses.mumbai.id, suppliers.packworks, 'Packworks', 'DEMO-PO', '', lineTotal(purchaseQuantity, purchase.priceCents), 2, now, now, randomUUID(), purchasePayload);
    db.run('INSERT INTO purchase_order_lines(order_id,product_id,product_name,product_code,unit_name,unit_id,quantity_milli,price_cents,total_cents) VALUES(?,?,?,?,?,?,?,?,?)', purchaseOrder, purchase.id, purchase.name, purchase.code, purchase.unit, purchase.unitId, purchaseQuantity, purchase.priceCents, lineTotal(purchaseQuantity, purchase.priceCents));
    const sale = products[0], salesOrder = randomUUID(), salesQuantity = 3000;
    const salesPayload = JSON.stringify({ warehouseId: warehouses.mumbai.id, customerId: customers.retail, reference: 'DEMO-SO', notes: '', lines: [{ productId: sale.id, unitId: sale.unitId, quantityMilli: salesQuantity }] });
    db.run(`INSERT INTO sales_orders(id,organization_id,number,warehouse_id,customer_id,customer_name,status,reference,notes,revision,created_at,updated_at,request_id,creation_payload)
      VALUES(?,?,?,?,?,?,'CONFIRMED',?,?,?,?,?,?,?)`, salesOrder, organization, 1, warehouses.mumbai.id, customers.retail, 'Retail Corner', 'DEMO-SO', '', 2, now, now, randomUUID(), salesPayload);
    db.run('INSERT INTO sales_order_lines(order_id,product_id,product_name,product_code,unit_name,unit_id,quantity_milli) VALUES(?,?,?,?,?,?,?)', salesOrder, sale.id, sale.name, sale.code, sale.unit, sale.unitId, salesQuantity);
    db.run('UPDATE warehouse_stock SET reserved_milli=?,revision=revision+1 WHERE organization_id=? AND warehouse_id=? AND product_id=?', salesQuantity, organization, warehouses.mumbai.id, sale.id);
  });
  writeFileSync(credentialsPath, `LOCAL DEMO ONLY — do not use these accounts in production.\n\nDatabase: data/demo/stockroom.db\nPassword (all four accounts): ${password}\n\nBusiness: Northstar Distribution\nAdmin: ${people.admin.email}\nManager: ${people.manager.email}\nStaff: ${people.staff.email}\n\nBusiness: Harborline Retail\nAdmin: admin@harborline-demo.test\n`, { flag: 'wx', mode: 0o600 });
  console.log('Demo data created in data/demo/stockroom.db. Login details are in data/demo/credentials.txt.');
} finally {
  db.close();
}
