import { randomUUID } from 'node:crypto';
import { Router, type Request } from 'express';
import { z } from 'zod';
import type { Database } from '../../db.ts';
import { requireUser, type Settings } from '../accounts/auth.ts';
import { id, input, HttpError } from '../../http.ts';
import { audit } from '../organizations/organizations.ts';
import { maxQuantityMilli } from '../../../shared/quantities.ts';
import { maxPriceCents, lineTotal } from '../../../shared/money.ts';
import type { PurchaseOrder, PurchaseLine, ReceiptPreviewLine, Role } from '../../../shared/types.ts';

const revision=z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const fields=z.object({
  warehouseId:id,supplierId:id,reference:z.string().trim().max(100).default(''),notes:z.string().trim().max(1000).default(''),
  lines:z.array(z.object({productId:id,unitId:id,quantityMilli:z.number().int().min(1).max(maxQuantityMilli),priceCents:z.number().int().min(0).max(maxPriceCents)})).min(1).max(50),
});
export function purchaseOrderRoutes(db:Database,settings:Settings) {
  const routes=Router({mergeParams:true});
  function scope(req:Request){
    const user=requireUser(db,req,settings.secure),organization=input(id,req.params.organizationId);
    const member=db.one<{role:Role}>('SELECT role FROM members WHERE organization_id=? AND user_id=?',organization,user.id);
    if(!member)throw new HttpError(404,'This workspace is unavailable.');
    if(member.role==='STAFF')throw new HttpError(403,'Only Admins and assigned Managers can manage purchase orders.');
    return {organization,user,role:member.role};
  }
  function warehouse(s:ReturnType<typeof scope>,target:string){
    if(!db.one(`SELECT 1 FROM warehouses w WHERE w.organization_id=? AND w.id=? AND w.archived_at IS NULL AND
      (?='ADMIN' OR EXISTS(SELECT 1 FROM warehouse_access a WHERE a.organization_id=w.organization_id AND a.warehouse_id=w.id AND a.user_id=?))`,s.organization,target,s.role,s.user.id))
      throw new HttpError(404,'This warehouse is unavailable.');
  }
  function orders(s:ReturnType<typeof scope>,target?:string,list?:{page:number;pageSize:number;search:string;status:string;warehouseId:string;productId:string}){
    const like=list?'%'+list.search.replace(/[\\%_]/g,'\\$&')+'%':'';
    const rows=db.all<Omit<PurchaseOrder,'lines'>>(`SELECT o.id,'PO-'||printf('%06d',o.number) AS orderNumber,o.warehouse_id AS warehouseId,w.name AS warehouseName,
      o.supplier_id AS supplierId,o.supplier_name AS supplierName,o.status,o.reference,o.notes,o.total_cents AS totalCents,o.revision,o.created_at AS createdAt,r.created_at AS receivedAt,r.actor_name AS receivedBy
      FROM purchase_orders o JOIN warehouses w ON w.id=o.warehouse_id LEFT JOIN purchase_receipts r ON r.order_id=o.id WHERE o.organization_id=? AND
      (?='ADMIN' OR (w.archived_at IS NULL AND EXISTS(SELECT 1 FROM warehouse_access a WHERE a.organization_id=w.organization_id AND a.warehouse_id=w.id AND a.user_id=?)))
      ${target?'AND o.id=?':''} ${list?`AND (?='' OR lower('PO-'||printf('%06d',o.number)) LIKE ? ESCAPE '\\' OR lower(w.name) LIKE ? ESCAPE '\\' OR lower(o.supplier_name) LIKE ? ESCAPE '\\' OR lower(o.reference) LIKE ? ESCAPE '\\') AND (?='' OR o.status=?) AND (?='' OR o.warehouse_id=?) AND (?='' OR EXISTS(SELECT 1 FROM purchase_order_lines pl WHERE pl.order_id=o.id AND pl.product_id=?))`:''} ORDER BY o.number DESC ${list?'LIMIT ? OFFSET ?':''}`,s.organization,s.role,s.user.id,...(target?[target]:[]),...(list?[list.search,like,like,like,like,list.status,list.status,list.warehouseId,list.warehouseId,list.productId,list.productId,list.pageSize,(list.page-1)*list.pageSize]:[]));
    return rows.map(o=>({...o,lines:db.all<PurchaseLine>('SELECT product_id AS productId,product_name AS productName,product_code AS productCode,unit_name AS unit,unit_id AS unitId,quantity_milli AS quantityMilli,price_cents AS priceCents,total_cents AS totalCents FROM purchase_order_lines WHERE order_id=? ORDER BY rowid',o.id)}));
  }
  function order(s:ReturnType<typeof scope>,target:string){const value=orders(s,target)[0];if(!value)throw new HttpError(404,'This order is unavailable.');return value;}
  function receiptPreview(s:ReturnType<typeof scope>,current:PurchaseOrder):ReceiptPreviewLine[]{
    if(current.status!=='CONFIRMED')throw new HttpError(409,'Only a confirmed purchase order can be received.');
    return current.lines.map(line=>{
      const stock=db.one<{quantity:number;revision:number;unitId:string;removed:number|null}>(`SELECT st.quantity_milli AS quantity,st.revision,p.unit_id AS unitId,pw.archived_at AS removed
        FROM warehouse_stock st JOIN products p ON p.id=st.product_id JOIN product_warehouses pw ON pw.organization_id=st.organization_id AND pw.warehouse_id=st.warehouse_id AND pw.product_id=st.product_id
        WHERE st.organization_id=? AND st.warehouse_id=? AND st.product_id=?`,s.organization,current.warehouseId,line.productId);
      if(!stock||stock.removed!==null)throw new HttpError(409,'Set opening stock or restore the warehouse product before receiving '+line.productName+'.');
      if(stock.unitId!==line.unitId)throw new HttpError(409,'The unit for '+line.productName+' differs from the order. Resolve the unit mismatch before receiving.');
      const after=stock.quantity+line.quantityMilli;
      if(after>maxQuantityMilli)throw new HttpError(409,'Receiving '+line.productName+' would exceed the supported stock limit.');
      return {...line,revision:stock.revision,beforeMilli:stock.quantity,afterMilli:after};
    });
  }
  routes.get('/purchase-orders',(req,res)=>{
    const s=scope(req),page=input(z.coerce.number().int().min(1).max(100000),req.query.page??'1'),pageSize=input(z.coerce.number().int().refine(v=>[25,50,100].includes(v)),req.query.pageSize??'25');
    const search=input(z.string().trim().max(100),req.query.q??'').toLowerCase(),status=input(z.enum(['','DRAFT','CONFIRMED','RECEIVED','CANCELLED']),req.query.status??'');
    const warehouseId=input(id.optional(),req.query.warehouseId??undefined)??'',productId=input(id.optional(),req.query.productId??undefined)??'';
    const like='%'+search.replace(/[\\%_]/g,'\\$&')+'%';
    const total=db.one<{count:number}>(`SELECT COUNT(*) AS count FROM purchase_orders o JOIN warehouses w ON w.id=o.warehouse_id WHERE o.organization_id=? AND (?='ADMIN' OR (w.archived_at IS NULL AND EXISTS(SELECT 1 FROM warehouse_access a WHERE a.organization_id=w.organization_id AND a.warehouse_id=w.id AND a.user_id=?))) AND (?='' OR lower('PO-'||printf('%06d',o.number)) LIKE ? ESCAPE '\\' OR lower(w.name) LIKE ? ESCAPE '\\' OR lower(o.supplier_name) LIKE ? ESCAPE '\\' OR lower(o.reference) LIKE ? ESCAPE '\\') AND (?='' OR o.status=?) AND (?='' OR o.warehouse_id=?) AND (?='' OR EXISTS(SELECT 1 FROM purchase_order_lines pl WHERE pl.order_id=o.id AND pl.product_id=?))`,s.organization,s.role,s.user.id,search,like,like,like,like,status,status,warehouseId,warehouseId,productId,productId)!.count;
    res.json({items:orders(s,undefined,{page,pageSize,search,status,warehouseId,productId}),total,page,pageSize});
  });
  routes.get('/purchase-orders/options',(req,res)=>{
    const s=scope(req),target=input(id,req.query.warehouseId);warehouse(s,target);
    res.json(db.all(`SELECT p.id,p.name,p.code,p.supplier_id AS supplierId,p.unit_id AS unitId,u.name AS unit,p.price_cents AS priceCents
      FROM products p JOIN units u ON u.id=p.unit_id JOIN suppliers sp ON sp.id=p.supplier_id
      WHERE p.organization_id=? AND u.active=1 AND sp.active=1 AND NOT EXISTS(SELECT 1 FROM product_warehouses pw WHERE pw.organization_id=p.organization_id AND pw.product_id=p.id AND pw.warehouse_id=? AND pw.archived_at IS NOT NULL)
      ORDER BY p.name,p.id`,s.organization,target));
  });
  for(const editing of [false,true]){
    const save=(req:Request,res:import('express').Response)=>{
      const s=scope(req),body=input(fields.extend({revision:revision.optional(),requestId:id.optional()}),req.body);
      if(editing?body.revision===undefined:body.requestId===undefined)throw new HttpError(400,editing?'The order revision is required.':'The save reference is required.');
      const target=editing?input(id,req.params.id):randomUUID();
      const result=db.transaction(()=>{
        warehouse(s,body.warehouseId);
        const serialized=JSON.stringify({warehouseId:body.warehouseId,supplierId:body.supplierId,reference:body.reference,notes:body.notes,lines:body.lines});
        if(!editing){
          const previous=db.one<{id:string;creation_payload:string}>('SELECT id,creation_payload FROM purchase_orders WHERE organization_id=? AND request_id=?',s.organization,body.requestId??'');
          if(previous){if(previous.creation_payload!==serialized)throw new HttpError(409,'This save already used different order details.');return {status:200,value:order(s,previous.id)};}
        }else{
          const existing=order(s,target);warehouse(s,existing.warehouseId);
          if(existing.status!=='DRAFT')throw new HttpError(409,'Only draft orders can be edited.');
          if(existing.revision!==('revision' in body?body.revision:0))throw new HttpError(409,'This order changed. Refresh before editing.');
        }
        const supplier=db.one<{name:string}>('SELECT name FROM suppliers WHERE id=? AND organization_id=? AND active=1',body.supplierId,s.organization);
        if(!supplier)throw new HttpError(409,'Choose an active supplier from this business.');
        const unique=new Set(body.lines.map(l=>l.productId));
        if(unique.size!==body.lines.length)throw new HttpError(400,'Each product can appear only once in an order.');
        const lines=body.lines.map(line=>{
          const p=db.one<{name:string;code:string;unit:string;unitId:string}>(`SELECT p.name,p.code,u.name AS unit,p.unit_id AS unitId FROM products p JOIN units u ON u.id=p.unit_id
            WHERE p.id=? AND p.organization_id=? AND p.supplier_id=? AND u.active=1 AND NOT EXISTS(SELECT 1 FROM product_warehouses pw WHERE pw.product_id=p.id AND pw.organization_id=p.organization_id AND pw.warehouse_id=? AND pw.archived_at IS NOT NULL)`,line.productId,s.organization,body.supplierId,body.warehouseId);
          if(!p)throw new HttpError(409,'A product is unavailable for this supplier or warehouse, or its unit is inactive. Refresh the product choices.');
          if(p.unitId!==line.unitId)throw new HttpError(409,'A product unit changed. Refresh the product choices and check the quantity and unit price again.');
          const totalCents=lineTotal(line.quantityMilli,line.priceCents);
          if(!Number.isSafeInteger(totalCents)||totalCents>maxPriceCents)throw new HttpError(400,'An order line exceeds the supported total of 999,999,999.99.');
          return {...line,...p,totalCents};
        });
        const total=lines.reduce((sum,line)=>sum+line.totalCents,0);
        if(!Number.isSafeInteger(total)||total>maxPriceCents)throw new HttpError(400,'The order total exceeds 999,999,999.99.');
        const now=Date.now();
        if(editing){
          db.run('UPDATE purchase_orders SET warehouse_id=?,supplier_id=?,supplier_name=?,reference=?,notes=?,total_cents=?,revision=revision+1,updated_at=? WHERE id=?',body.warehouseId,body.supplierId,supplier.name,body.reference,body.notes,total,now,target);
          db.run('DELETE FROM purchase_order_lines WHERE order_id=?',target);
        }else{
          const number=db.one<{value:number}>('SELECT COALESCE(MAX(number),0)+1 AS value FROM purchase_orders WHERE organization_id=?',s.organization)!.value;
          db.run('INSERT INTO purchase_orders(id,organization_id,number,warehouse_id,supplier_id,supplier_name,reference,notes,total_cents,created_at,updated_at,request_id,creation_payload) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
            target,s.organization,number,body.warehouseId,body.supplierId,supplier.name,body.reference,body.notes,total,now,now,body.requestId??'',serialized);
        }
        for(const line of lines)db.run('INSERT INTO purchase_order_lines VALUES(?,?,?,?,?,?,?,?,?)',target,line.productId,line.name,line.code,line.unit,line.unitId,line.quantityMilli,line.priceCents,line.totalCents);
        audit(db,s.organization,s.user.id,editing?'purchase.draft.updated':'purchase.draft.created',target);
        return {status:editing?200:201,value:order(s,target)};
      });
      res.status(result.status).json(result.value);
    };
    if(editing)routes.patch('/purchase-orders/:id',save);else routes.post('/purchase-orders',save);
  }
  routes.post('/purchase-orders/:id/confirm',(req,res)=>{
    const s=scope(req),target=input(id,req.params.id),body=input(z.object({revision}),req.body);
    db.transaction(()=>{
      const current=order(s,target);warehouse(s,current.warehouseId);
      if(current.status==='CONFIRMED'&&current.revision===body.revision+1)return;
      if(current.status!=='DRAFT'||current.revision!==body.revision)throw new HttpError(409,'This order changed or is no longer a draft. Refresh before confirming.');
      if(!db.one('SELECT 1 FROM suppliers WHERE id=? AND organization_id=? AND active=1',current.supplierId,s.organization))throw new HttpError(409,'The supplier is inactive. Edit or cancel this draft.');
      for(const line of current.lines){
        if(!db.one(`SELECT 1 FROM products p JOIN units u ON u.id=p.unit_id WHERE p.id=? AND p.organization_id=? AND p.supplier_id=? AND p.unit_id=? AND u.active=1
          AND NOT EXISTS(SELECT 1 FROM product_warehouses pw WHERE pw.product_id=p.id AND pw.organization_id=p.organization_id AND pw.warehouse_id=? AND pw.archived_at IS NOT NULL)`,
          line.productId,s.organization,current.supplierId,line.unitId,current.warehouseId))throw new HttpError(409,'A product or its unit is unavailable. Edit or cancel this draft.');
      }
      db.run("UPDATE purchase_orders SET status='CONFIRMED',revision=revision+1,updated_at=? WHERE id=?",Date.now(),target);
      audit(db,s.organization,s.user.id,'purchase.confirmed',target);
    });
    res.status(204).end();
  });
  routes.get('/purchase-orders/:id/receipt-preview',(req,res)=>{
    const s=scope(req),current=order(s,input(id,req.params.id));warehouse(s,current.warehouseId);
    res.json(receiptPreview(s,current));
  });
  routes.post('/purchase-orders/:id/receive',(req,res)=>{
    const s=scope(req),target=input(id,req.params.id);
    const body=input(z.object({revision,stockRevisions:z.array(z.object({productId:id,revision})).min(1).max(50)}),req.body);
    db.transaction(()=>{
      const current=order(s,target);warehouse(s,current.warehouseId);
      if(current.status==='RECEIVED'&&current.revision===body.revision+1)return;
      if(current.status!=='CONFIRMED'||current.revision!==body.revision)throw new HttpError(409,'This order changed or can no longer be received. Refresh the list.');
      const preview=receiptPreview(s,current);
      const versions=new Map(body.stockRevisions.map(v=>[v.productId,v.revision]));
      if(versions.size!==body.stockRevisions.length||versions.size!==preview.length||preview.some(l=>versions.get(l.productId)!==l.revision))throw new HttpError(409,'Warehouse stock changed. Refresh the receipt preview and review every count again.');
      db.run('INSERT INTO purchase_receipts VALUES(?,?,?,?,?)',target,s.organization,s.user.id,s.user.name,Date.now());
      for(const line of preview){
        db.run('UPDATE warehouse_stock SET quantity_milli=?,revision=revision+1 WHERE organization_id=? AND warehouse_id=? AND product_id=?',line.afterMilli,s.organization,current.warehouseId,line.productId);
        db.run('INSERT INTO purchase_receipt_lines VALUES(?,?,?,?,?,?)',randomUUID(),target,line.productId,line.quantityMilli,line.beforeMilli,line.afterMilli);
      }
      db.run("UPDATE purchase_orders SET status='RECEIVED',revision=revision+1,updated_at=? WHERE id=?",Date.now(),target);
      audit(db,s.organization,s.user.id,'purchase.received',target);
    });
    res.status(200).json(order(s,target));
  });
  routes.post('/purchase-orders/:id/cancel',(req,res)=>{
    const s=scope(req),target=input(id,req.params.id),body=input(z.object({revision}),req.body);
    db.transaction(()=>{
      const current=order(s,target);warehouse(s,current.warehouseId);
      if(current.status==='CANCELLED'&&current.revision===body.revision+1)return;
      if(!['DRAFT','CONFIRMED'].includes(current.status)||current.revision!==body.revision)throw new HttpError(409,'This order changed or can no longer be cancelled. Refresh the list.');
      db.run("UPDATE purchase_orders SET status='CANCELLED',revision=revision+1,updated_at=? WHERE id=?",Date.now(),target);
      audit(db,s.organization,s.user.id,'purchase.cancelled',target);
    });
    res.status(204).end();
  });
  return routes;
}
