import { randomUUID } from 'node:crypto';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { requireUser, type Settings } from '../accounts/auth.ts';
import type { Database } from '../../db.ts';
import { HttpError, id, input, text } from '../../http.ts';
import type { Category, Product, Role } from '../../../shared/types.ts';
import { audit } from '../organizations/organizations.ts';

const fields = z.object({
  name: text('Product name', 100),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9-]{0,39}$/, 'Use up to 40 letters, numbers or dashes.'),
  categoryId: id,
  priceCents: z.number().int().min(0).max(99999999999),
  supplierId: id,
  unitId: id,
});
const columns = 'p.id,p.name,p.code,(SELECT name FROM categories c WHERE c.id=p.category_id) AS category,p.category_id AS categoryId,p.price_cents AS priceCents,(SELECT name FROM suppliers s WHERE s.id=p.supplier_id) AS supplier,p.supplier_id AS supplierId,(SELECT name FROM units u WHERE u.id=p.unit_id) AS unit,p.unit_id AS unitId,p.revision';
export function productRoutes(db: Database, settings: Settings) {
  const routes = Router({ mergeParams: true });
  type CachedMaster = Omit<Category, 'active'> & { active: boolean; details: string; productCount: number };
  const masterCache = new Map<string, { version: number; expiresAt: number; rows: CachedMaster[] }>();
  const cacheDuration = 5 * 60 * 1000;
  function bumpMaster(organization: string, table: 'categories'|'suppliers'|'units') {
    db.run(`INSERT INTO master_cache_versions(organization_id,table_name,version) VALUES(?,?,1)
      ON CONFLICT(organization_id,table_name) DO UPDATE SET version=version+1`, organization, table);
  }
  function cachedMaster(organization: string, table: 'categories'|'suppliers'|'units', field: string) {
    const key = `${organization}:${table}`;
    const version = db.one<{ version: number }>('SELECT version FROM master_cache_versions WHERE organization_id=? AND table_name=?', organization, table)?.version ?? 0;
    const cached = masterCache.get(key);
    if (cached && cached.version === version && cached.expiresAt > Date.now()) {
      masterCache.delete(key); masterCache.set(key, cached);
      return cached.rows;
    }
    const rows = db.all<Omit<Category,'active'> & {active:number;details:string;productCount:number}>(`SELECT c.id,c.name,c.active,c.revision,${table==='categories'?"''":'c.details'} AS details,
      (SELECT COUNT(*) FROM products p WHERE p.${field}=c.id) AS productCount FROM ${table} c WHERE c.organization_id=? ORDER BY c.name,c.id`, organization)
      .map(c => ({ ...c, active: Boolean(c.active) }));
    masterCache.delete(key); masterCache.set(key, { version, expiresAt: Date.now() + cacheDuration, rows });
    if (masterCache.size > 300) masterCache.delete(masterCache.keys().next().value!);
    return rows;
  }
  function orderReferences(table: 'categories'|'suppliers'|'units'|'customers', organization: string) {
    if (table === 'suppliers') return new Set(db.all<{ id: string }>('SELECT DISTINCT supplier_id AS id FROM purchase_orders WHERE organization_id=?', organization).map(row => row.id));
    if (table === 'units') return new Set(db.all<{ id: string }>(`SELECT DISTINCT l.unit_id AS id FROM purchase_order_lines l JOIN purchase_orders o ON o.id=l.order_id WHERE o.organization_id=?
      UNION SELECT DISTINCT l.unit_id AS id FROM sales_order_lines l JOIN sales_orders o ON o.id=l.order_id WHERE o.organization_id=?`, organization, organization).map(row => row.id));
    if (table === 'customers') return new Set(db.all<{ id: string }>('SELECT DISTINCT customer_id AS id FROM sales_orders WHERE organization_id=?', organization).map(row => row.id));
    return new Set<string>();
  }
  function used(table: 'categories'|'suppliers'|'units'|'customers', organization: string, target: string) {
    if (table === 'customers') return db.one('SELECT 1 FROM sales_orders WHERE organization_id=? AND customer_id=? LIMIT 1', organization, target) !== undefined;
    const field = table === 'categories' ? 'category_id' : table === 'suppliers' ? 'supplier_id' : 'unit_id';
    if (db.one(`SELECT 1 FROM products WHERE organization_id=? AND ${field}=? LIMIT 1`, organization, target)) return true;
    if (table === 'suppliers') return db.one('SELECT 1 FROM purchase_orders WHERE organization_id=? AND supplier_id=? LIMIT 1', organization, target) !== undefined;
    if (table === 'units') return db.one(`SELECT 1 FROM purchase_order_lines l JOIN purchase_orders o ON o.id=l.order_id WHERE o.organization_id=? AND l.unit_id=? LIMIT 1`, organization, target) !== undefined
      || db.one(`SELECT 1 FROM sales_order_lines l JOIN sales_orders o ON o.id=l.order_id WHERE o.organization_id=? AND l.unit_id=? LIMIT 1`, organization, target) !== undefined;
    return false;
  }
  function scope(req: Request) {
    const user = requireUser(db, req, settings.secure);
    const organization = input(id, req.params.organizationId);
    const member = db.one<{role: Role}>('SELECT role FROM members WHERE organization_id=? AND user_id=?', organization,user.id);
    if (!member) throw new HttpError(404, 'This workspace is unavailable.');
    return { organization, user: user.id, role: member.role };
  }
  for (const config of [{table:'categories',label:'category',max:80},{table:'suppliers',label:'supplier',max:300},{table:'units',label:'unit',max:80},{table:'customers',label:'customer',max:300}] as const) {
    const {table,label,max}=config;
    const field=table==='categories'?'category_id':table==='suppliers'?'supplier_id':'unit_id';
    const masterFields=z.object({name:text('Name',max).transform(value=>value.normalize('NFKC').trim().replace(/\s+/g,' ')).pipe(text('Name',max)),details:z.string().trim().max(300).default('')});
    routes.get('/'+table,(req,res)=>{
      const s=scope(req);
      if(table==='customers'&&s.role==='STAFF')throw new HttpError(403,'Only Admins and Managers can view customers.');
      if(table!=='customers'){
        const rows=cachedMaster(s.organization,table,field),linked=orderReferences(table,s.organization);
        return res.json(rows.map(row=>({...row,canDelete:row.productCount===0&&!linked.has(row.id)})));
      }
      const rows=db.all<Omit<Category,'active'> & {active:number}>(`SELECT c.id,c.name,c.active,c.revision,c.details AS details,
        0 AS productCount FROM customers c WHERE c.organization_id=? ORDER BY c.name,c.id`,s.organization);
      const linked=orderReferences(table,s.organization);
      res.json(rows.map(c=>({...c,active:Boolean(c.active),canDelete:!linked.has(c.id)})));
    });
    routes.post('/'+table,(req,res)=>{
      const s=scope(req);
      if(s.role!=='ADMIN') throw new HttpError(403,'Only an Admin can manage '+table+'.');
      const body=input(masterFields,req.body);
      const result=db.transaction(()=>{
        if(db.one(`SELECT 1 FROM ${table} WHERE organization_id=? AND name_key=?`,s.organization,body.name.toLowerCase())) throw new HttpError(409,'This '+label+' already exists. Check active and inactive choices.');
        const masterId=randomUUID();
        db.run(`INSERT INTO ${table}(id,organization_id,name,name_key${table==='categories'?'':',details'}) VALUES(?,?,?,?${table==='categories'?'':',?'})`,
          masterId,s.organization,body.name,body.name.toLowerCase(),...(table==='categories'?[]:[body.details]));
        audit(db,s.organization,s.user,label+'.created',masterId);
        if(table!=='customers')bumpMaster(s.organization,table);
        return {id:masterId,...body,active:true,revision:1,productCount:0};
      });
      res.status(201).json(result);
    });
    routes.patch('/'+table+'/:id',(req,res)=>{
      const s=scope(req);
      if(s.role!=='ADMIN') throw new HttpError(403,'Only an Admin can manage '+table+'.');
      const target=input(id,req.params.id);
      const body=input(masterFields.extend({active:z.boolean(),revision:z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)}),req.body);
      const result=db.transaction(()=>{
        const existing=db.one<Category>(`SELECT id,revision FROM ${table} WHERE id=? AND organization_id=?`,target,s.organization);
        if(!existing) throw new HttpError(404,'This '+label+' is unavailable.');
        if(existing.revision!==body.revision) throw new HttpError(409,'Someone changed this '+label+'. Reload the list before saving.');
        if(db.one(`SELECT 1 FROM ${table} WHERE organization_id=? AND name_key=? AND id<>?`,s.organization,body.name.toLowerCase(),target)) throw new HttpError(409,'This '+label+' already exists.');
        db.run(`UPDATE ${table} SET name=?,name_key=?,active=?,revision=revision+1${table==='categories'?'':',details=?'} WHERE id=? AND organization_id=?`,
          body.name,body.name.toLowerCase(),Number(body.active),...(table==='categories'?[]:[body.details]),target,s.organization);
        audit(db,s.organization,s.user,label+'.updated',target);
        if(table!=='customers')bumpMaster(s.organization,table);
        return {...body,id:target,revision:existing.revision+1};
      });
      res.json(result);
    });
    routes.delete('/'+table+'/:id',(req,res)=>{
      const s=scope(req);
      if(s.role!=='ADMIN')throw new HttpError(403,'Only an Admin can delete '+table+'.');
      const target=input(id,req.params.id),body=input(z.object({revision:z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)}),req.body);
      db.transaction(()=>{
        const existing=db.one<{revision:number}>(`SELECT revision FROM ${table} WHERE id=? AND organization_id=?`,target,s.organization);
        if(!existing)throw new HttpError(404,'This '+label+' is unavailable.');
        if(existing.revision!==body.revision)throw new HttpError(409,'Someone changed this '+label+'. Reload the list before deleting.');
        if(used(table,s.organization,target))throw new HttpError(409,'This '+label+' is used by products or orders. Deactivate it instead.');
        db.run(`DELETE FROM ${table} WHERE id=? AND organization_id=?`,target,s.organization);
        audit(db,s.organization,s.user,label+'.deleted',target);
        if(table!=='customers')bumpMaster(s.organization,table);
      });
      res.status(204).end();
    });
  }
  function choice(table:'categories'|'suppliers'|'units',organization:string,choiceId:string,existingId?:string|null) {
    const label=table==='categories'?'category':table==='suppliers'?'supplier':'unit';
    const value=db.one<{name:string;active:number}>(`SELECT name,active FROM ${table} WHERE id=? AND organization_id=?`,choiceId,organization);
    if(!value) throw new HttpError(400,'Choose a '+label+' from this business.');
    if(!value.active && choiceId!==existingId) throw new HttpError(409,'This '+label+' is inactive. Choose an active '+label+'.');
    return value.name;
  }
  routes.get('/products', (req,res) => {
    const s=scope(req);
    const page=input(z.coerce.number().int().min(1).max(100000),req.query.page??'1'),pageSize=input(z.coerce.number().int().refine(v=>[25,50,100].includes(v)),req.query.pageSize??'25');
    const search=input(z.string().trim().max(100).default(''),req.query.q??'').toLowerCase();
    const filters=input(z.object({categoryId:id.optional(),supplierId:id.optional(),unitId:id.optional()}),{categoryId:req.query.categoryId,supplierId:req.query.supplierId,unitId:req.query.unitId});
    const like='%'+search.replace(/[\\%_]/g,'\\$&')+'%';
    const where=`p.organization_id=? AND (?='ADMIN' OR EXISTS
      (SELECT 1 FROM product_warehouses pw JOIN warehouse_access a ON a.organization_id=pw.organization_id AND a.warehouse_id=pw.warehouse_id
       JOIN warehouses w ON w.id=pw.warehouse_id
       WHERE pw.product_id=p.id AND pw.organization_id=p.organization_id AND pw.archived_at IS NULL AND a.user_id=? AND w.archived_at IS NULL))
      AND (?='' OR lower(p.name) LIKE ? ESCAPE '\\' OR lower(p.code) LIKE ? ESCAPE '\\' OR lower(COALESCE((SELECT name FROM suppliers x WHERE x.id=p.supplier_id),'')) LIKE ? ESCAPE '\\' OR lower(COALESCE((SELECT name FROM categories x WHERE x.id=p.category_id),'')) LIKE ? ESCAPE '\\')
      AND (? IS NULL OR p.category_id=?) AND (? IS NULL OR p.supplier_id=?) AND (? IS NULL OR p.unit_id=?)`;
    const args=[s.organization,s.role,s.user,search,like,like,like,like,filters.categoryId??null,filters.categoryId??null,filters.supplierId??null,filters.supplierId??null,filters.unitId??null,filters.unitId??null] as const;
    const total=db.one<{count:number}>(`SELECT COUNT(*) AS count FROM products p WHERE ${where}`,...args)!.count;
    const items=db.all<Product>(`SELECT ${columns} FROM products p WHERE ${where} ORDER BY p.name,p.id LIMIT ? OFFSET ?`,...args,pageSize,(page-1)*pageSize);
    if(!req.query.page&&!req.query.pageSize&&!req.query.q&&!req.query.categoryId&&!req.query.supplierId&&!req.query.unitId){
      const all=db.all<Product>(`SELECT ${columns} FROM products p WHERE ${where} ORDER BY p.name,p.id`,...args);res.json(all);return;
    }
    res.json({items,total,page,pageSize});
  });
  routes.post('/products', (req,res) => {
    const s=scope(req);
    if(s.role==='STAFF') throw new HttpError(403,'Only Admins and Managers can create products.');
    const body=input(fields.extend({ requestId:id, warehouseId:id.optional() }),req.body);
    const result=db.transaction(()=>{
      if(s.role==='MANAGER'&&!body.warehouseId) throw new HttpError(400,'Choose an assigned warehouse.');
      if(body.warehouseId) {
        const allowed=db.one(`SELECT 1 FROM warehouses w WHERE w.id=? AND w.organization_id=? AND w.archived_at IS NULL
          AND (?='ADMIN' OR EXISTS(SELECT 1 FROM warehouse_access a WHERE a.organization_id=w.organization_id AND a.warehouse_id=w.id AND a.user_id=?))`,
          body.warehouseId,s.organization,s.role,s.user);
        if(!allowed) throw new HttpError(404,'This warehouse is unavailable.');
      }
      const previous=db.one<Product>(`SELECT ${columns} FROM products p WHERE organization_id=? AND request_id=?`,s.organization,body.requestId);
      if(previous) {
        if (['name','code','categoryId','priceCents','supplierId','unitId'].some(key=>previous[key as keyof Product]!==body[key as keyof typeof body])) throw new HttpError(409,'This save already used different details. Reload the catalog.');
        const original=db.one<{creation_warehouse_id:string|null}>('SELECT creation_warehouse_id FROM products WHERE organization_id=? AND id=?',s.organization,previous.id);
        if((original?.creation_warehouse_id??'')!==(body.warehouseId??'')) throw new HttpError(409,'This save already used a different warehouse.');
        return {status:200, product:previous};
      }
      if(db.one('SELECT 1 FROM products WHERE organization_id=? AND code=?',s.organization,body.code)) throw new HttpError(409,'This product code is already in use.');
      const categoryName=choice('categories',s.organization,body.categoryId);
      const supplierName=choice('suppliers',s.organization,body.supplierId);
      const unitName=choice('units',s.organization,body.unitId);
      const productId=randomUUID();
      db.run('INSERT INTO products(id,organization_id,name,code,category,category_id,price_cents,supplier,supplier_id,unit_id,request_id,creation_warehouse_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
        productId,s.organization,body.name,body.code,categoryName,body.categoryId,body.priceCents,supplierName,body.supplierId,body.unitId,body.requestId,body.warehouseId??null);
      if(body.warehouseId) db.run('INSERT INTO product_warehouses(organization_id,product_id,warehouse_id) VALUES(?,?,?)',s.organization,productId,body.warehouseId);
      for(const table of ['categories','suppliers','units'] as const)bumpMaster(s.organization,table);
      audit(db,s.organization,s.user,'product.created',productId);
      return {status:201,product:{id:productId,name:body.name,code:body.code,category:categoryName,categoryId:body.categoryId,priceCents:body.priceCents,supplier:supplierName,supplierId:body.supplierId,unit:unitName,unitId:body.unitId,revision:1}};
    });
    res.status(result.status).json(result.product);
  });
  routes.patch('/products/:id',(req,res)=>{
    const s=scope(req);
    if(s.role!=='ADMIN') throw new HttpError(403,'Only an Admin can change shared product details.');
    const productId=input(id,req.params.id);
    const body=input(fields.extend({revision:z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)}),req.body);
    const result=db.transaction(()=>{
      const existing=db.one<Product>(`SELECT ${columns} FROM products p WHERE organization_id=? AND id=?`,s.organization,productId);
      if(!existing) throw new HttpError(404,'This product is unavailable.');
      if(existing.revision!==body.revision) throw new HttpError(409,'Someone changed this product. Reload the catalog before saving.');
      if(existing.unitId!==body.unitId&&db.one('SELECT 1 FROM warehouse_stock WHERE organization_id=? AND product_id=?',s.organization,productId)) throw new HttpError(409,'The stock unit cannot change after opening stock is recorded, including a zero opening balance.');
      if(existing.unitId!==body.unitId&&db.one("SELECT 1 FROM purchase_orders o JOIN purchase_order_lines l ON l.order_id=o.id WHERE o.organization_id=? AND l.product_id=? AND o.status IN ('DRAFT','CONFIRMED')",s.organization,productId))throw new HttpError(409,'Cancel or complete open purchase orders before changing this product unit.');
      if(existing.unitId!==body.unitId&&db.one("SELECT 1 FROM sales_orders o JOIN sales_order_lines l ON l.order_id=o.id WHERE o.organization_id=? AND l.product_id=? AND o.status IN ('DRAFT','CONFIRMED')",s.organization,productId))throw new HttpError(409,'Cancel or ship open sales orders before changing this product unit.');
      if(db.one('SELECT 1 FROM products WHERE organization_id=? AND code=? AND id<>?',s.organization,body.code,productId)) throw new HttpError(409,'This product code is already in use.');
      const categoryName=choice('categories',s.organization,body.categoryId,existing.categoryId);
      const supplierName=choice('suppliers',s.organization,body.supplierId,existing.supplierId);
      const unitName=choice('units',s.organization,body.unitId,existing.unitId);
      db.run('UPDATE products SET name=?,code=?,category=?,category_id=?,price_cents=?,supplier=?,supplier_id=?,unit_id=?,revision=revision+1 WHERE organization_id=? AND id=?',
        body.name,body.code,categoryName,body.categoryId,body.priceCents,supplierName,body.supplierId,body.unitId,s.organization,productId);
      if(existing.categoryId!==body.categoryId)bumpMaster(s.organization,'categories');
      if(existing.supplierId!==body.supplierId)bumpMaster(s.organization,'suppliers');
      if(existing.unitId!==body.unitId)bumpMaster(s.organization,'units');
      audit(db,s.organization,s.user,'product.updated',productId);
      return {...body,category:categoryName,supplier:supplierName,unit:unitName,id:productId,revision:existing.revision+1};
    });
    res.json(result);
  });
  return routes;
}
