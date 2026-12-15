import { randomUUID } from 'node:crypto';
import { Router, type Request } from 'express';
import { z } from 'zod';
import type { Database } from '../../db.ts';
import { requireUser, type Settings } from '../accounts/auth.ts';
import { HttpError, id, input, text } from '../../http.ts';
import { audit } from '../organizations/organizations.ts';
import type { Role } from '../../../shared/types.ts';
import { maxQuantityMilli } from '../../../shared/quantities.ts';

const amount=z.number().int().min(0).max(maxQuantityMilli);
const revision=z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
export function stockRoutes(db:Database,settings:Settings) {
  const routes=Router({mergeParams:true});
  function scope(req:Request,write=false,historyOnly=false){
    const user=requireUser(db,req,settings.secure),organization=input(id,req.params.organizationId),warehouse=input(id,req.params.warehouseId);
    const member=db.one<{role:Role}>('SELECT role FROM members WHERE organization_id=? AND user_id=?',organization,user.id);
    if(!member)throw new HttpError(404,'This workspace is unavailable.');
    const accessible=db.one<{archived_at:number|null}>(`SELECT archived_at FROM warehouses w WHERE organization_id=? AND id=? AND (archived_at IS NULL OR (?=1 AND ?='ADMIN'))
      AND (?='ADMIN' OR EXISTS(SELECT 1 FROM warehouse_access a WHERE a.organization_id=w.organization_id AND a.warehouse_id=w.id AND a.user_id=?))`,organization,warehouse,Number(historyOnly),member.role,member.role,user.id);
    if(!accessible)throw new HttpError(404,'This warehouse is unavailable.');
    if(write&&member.role==='STAFF')throw new HttpError(403,'Only an Admin or assigned Manager can perform this action.');
    return {organization,warehouse,user,role:member.role,archived:Boolean(accessible.archived_at)};
  }
  function activeProduct(organization:string,warehouse:string,product:string) {
    if(db.one('SELECT 1 FROM product_warehouses WHERE organization_id=? AND warehouse_id=? AND product_id=? AND archived_at IS NOT NULL',organization,warehouse,product))
      throw new HttpError(409,'This product was removed from the warehouse. Restore it before recording stock changes.');
  }
  routes.get('/warehouses/:warehouseId/stock',(req,res)=>{
    const s=scope(req,false,req.query.history==='1');
    const page=input(z.coerce.number().int().min(1).max(100000),req.query.page??'1'),pageSize=input(z.coerce.number().int().refine(v=>[25,50,100].includes(v)),req.query.pageSize??'25');
    const search=input(z.string().trim().max(100).default(''),req.query.q??'').toLowerCase();const like='%'+search.replace(/[\\%_]/g,'\\$&')+'%';
    const categoryId=input(id.optional(),req.query.categoryId??undefined);const status=input(z.enum(['ALL','LOW','OUT','UNINITIALIZED','AVAILABLE']).default('ALL'),req.query.status??'ALL');
    const where=`pw.organization_id=? AND pw.warehouse_id=? AND pw.archived_at IS NULL AND (?='' OR lower(p.name) LIKE ? ESCAPE '\\' OR lower(p.code) LIKE ? ESCAPE '\\') AND (? IS NULL OR p.category_id=?) AND
      (?='ALL' OR (?='LOW' AND s.quantity_milli IS NOT NULL AND s.quantity_milli<s.minimum_milli) OR (?='OUT' AND s.quantity_milli=0) OR (?='UNINITIALIZED' AND s.quantity_milli IS NULL) OR (?='AVAILABLE' AND s.quantity_milli>s.reserved_milli))`;
    const args=[s.organization,s.warehouse,search,like,like,categoryId??null,categoryId??null,status,status,status,status,status] as const;
    const total=db.one<{count:number}>(`SELECT COUNT(*) AS count FROM product_warehouses pw JOIN products p ON p.id=pw.product_id LEFT JOIN warehouse_stock s ON s.organization_id=pw.organization_id AND s.warehouse_id=pw.warehouse_id AND s.product_id=pw.product_id WHERE ${where}`, ...args)!.count;
    const items=db.all<import('../../../shared/types.ts').WarehouseStock>(`SELECT p.id AS productId,p.name,p.code,u.name AS unit,p.category_id AS categoryId,(SELECT name FROM categories c WHERE c.id=p.category_id) AS category,s.quantity_milli AS quantityMilli,s.reserved_milli AS reservedMilli,(s.quantity_milli-s.reserved_milli) AS availableMilli,s.minimum_milli AS minimumMilli,s.revision,pw.revision AS assignmentRevision,pw.archived_at AS archivedAt
      FROM product_warehouses pw JOIN products p ON p.id=pw.product_id LEFT JOIN units u ON u.id=p.unit_id
      LEFT JOIN warehouse_stock s ON s.organization_id=pw.organization_id AND s.warehouse_id=pw.warehouse_id AND s.product_id=pw.product_id
      WHERE ${where} ORDER BY p.name,p.id LIMIT ? OFFSET ?`,...args,pageSize,(page-1)*pageSize);
    const candidates=s.archived||s.role==='STAFF'?[]:db.all(`SELECT p.id,p.name,p.code,u.name AS unit,p.revision FROM products p LEFT JOIN units u ON u.id=p.unit_id
      WHERE p.organization_id=? AND NOT EXISTS(SELECT 1 FROM product_warehouses pw WHERE pw.organization_id=p.organization_id AND pw.product_id=p.id AND pw.warehouse_id=? AND pw.archived_at IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM warehouse_stock s WHERE s.organization_id=p.organization_id AND s.product_id=p.id AND s.warehouse_id=?) ORDER BY p.name,p.id`,s.organization,s.warehouse,s.warehouse);
    const historyPage=input(z.coerce.number().int().min(1).max(100000),req.query.historyPage??'1');
    const historyPageSize=input(z.coerce.number().int().refine(v=>[25,50,100].includes(v)),req.query.historyPageSize??'25');
    const historyQuery=`SELECT id,product_name AS productName,product_code AS productCode,unit_name AS unit,quantity_milli AS quantityMilli,actor_name AS actorName,created_at AS createdAt,
      'OPENING' AS kind,0 AS beforeMilli,quantity_milli AS afterMilli,'Opening stock' AS reason,'' AS reference,NULL AS transferId
      FROM stock_history WHERE organization_id=? AND warehouse_id=?
      UNION ALL SELECT id,product_name,product_code,unit_name,quantity_milli,actor_name,created_at,kind,before_milli,after_milli,
        CASE arrival_source WHEN 'CUSTOMER_RETURN' THEN 'Customer return · '||reason WHEN 'OTHER' THEN 'Other arrival · '||reason ELSE reason END,reference,NULL
      FROM stock_movements WHERE organization_id=? AND warehouse_id=?
      UNION ALL SELECT id,product_name,product_code,unit_name,quantity_milli,actor_name,created_at,
        CASE WHEN source_id=? THEN 'TRANSFER_OUT' ELSE 'TRANSFER_IN' END,
        CASE WHEN source_id=? THEN source_before ELSE destination_before END,
        CASE WHEN source_id=? THEN source_after ELSE destination_after END,
        reason || ' · ' || source_name || ' → ' || destination_name,reference,id
      FROM stock_transfers WHERE organization_id=? AND (source_id=? OR destination_id=?)
      UNION ALL SELECT id,product_name,product_code,unit_name,ABS(quantity_milli),actor_name,created_at,'CORRECTION',before_milli,counted_milli,reason,reference,NULL
      FROM stock_corrections WHERE organization_id=? AND warehouse_id=?
      UNION ALL SELECT rl.id,l.product_name,l.product_code,l.unit_name,rl.quantity_milli,r.actor_name,r.created_at,'PURCHASE_RECEIPT',rl.before_milli,rl.after_milli,
        'Purchase order received','PO-'||printf('%06d',o.number)||CASE WHEN o.reference<>'' THEN ' · '||o.reference ELSE '' END,NULL
      FROM purchase_receipt_lines rl JOIN purchase_receipts r ON r.order_id=rl.order_id JOIN purchase_orders o ON o.id=r.order_id JOIN purchase_order_lines l ON l.order_id=rl.order_id AND l.product_id=rl.product_id
      WHERE o.organization_id=? AND o.warehouse_id=?`;
    const historyArgs=[s.organization,s.warehouse,s.organization,s.warehouse,s.warehouse,s.warehouse,s.warehouse,s.organization,s.warehouse,s.warehouse,s.organization,s.warehouse,s.organization,s.warehouse] as const;
    const historyTotal=db.one<{count:number}>(`SELECT COUNT(*) AS count FROM (${historyQuery})`,...historyArgs)!.count;
    const history=db.all(`SELECT * FROM (${historyQuery}) ORDER BY createdAt DESC,id LIMIT ? OFFSET ?`,...historyArgs,historyPageSize,(historyPage-1)*historyPageSize);
    const removedItems=s.archived?[]:db.all<import('../../../shared/types.ts').WarehouseStock>(`SELECT p.id AS productId,p.name,p.code,u.name AS unit,p.category_id AS categoryId,(SELECT name FROM categories c WHERE c.id=p.category_id) AS category,s.quantity_milli AS quantityMilli,s.reserved_milli AS reservedMilli,(s.quantity_milli-s.reserved_milli) AS availableMilli,s.minimum_milli AS minimumMilli,s.revision,pw.revision AS assignmentRevision,pw.archived_at AS archivedAt FROM product_warehouses pw JOIN products p ON p.id=pw.product_id LEFT JOIN units u ON u.id=p.unit_id LEFT JOIN warehouse_stock s ON s.organization_id=pw.organization_id AND s.warehouse_id=pw.warehouse_id AND s.product_id=pw.product_id WHERE pw.organization_id=? AND pw.warehouse_id=? AND pw.archived_at IS NOT NULL ORDER BY p.name,p.id`,s.organization,s.warehouse);
    res.json({items:s.archived?[]:items,removedItems,candidates,history,historyTotal,historyPage,historyPageSize,total,page,pageSize});
  });
  routes.post('/warehouses/:warehouseId/opening-stock',(req,res)=>{
    const s=scope(req,true);
    const body=input(z.object({productId:id,productRevision:revision,quantityMilli:amount,minimumMilli:amount,requestId:id}),req.body);
    const result=db.transaction(()=>{
      activeProduct(s.organization,s.warehouse,body.productId);
      if(db.one('SELECT 1 FROM stock_corrections WHERE organization_id=? AND request_id=?',s.organization,body.requestId))throw new HttpError(409,'This save reference was already used for a count correction.');
      if(db.one('SELECT 1 FROM stock_transfers WHERE organization_id=? AND request_id=?',s.organization,body.requestId))throw new HttpError(409,'This save reference was already used for a transfer.');
      if(db.one('SELECT 1 FROM stock_movements WHERE organization_id=? AND request_id=?',s.organization,body.requestId)) throw new HttpError(409,'This save reference was already used for a stock movement.');
      const previous=db.one<{warehouse_id:string;product_id:string;quantity_milli:number;minimum_milli:number}>('SELECT * FROM stock_history WHERE organization_id=? AND request_id=?',s.organization,body.requestId);
      if(previous){
        if(previous.warehouse_id!==s.warehouse||previous.product_id!==body.productId||previous.quantity_milli!==body.quantityMilli||previous.minimum_milli!==body.minimumMilli)throw new HttpError(409,'This save was already submitted with different details.');
        return 200;
      }
      const product=db.one<{name:string;code:string;unit:string|null;revision:number}>(`SELECT p.name,p.code,p.revision,u.name AS unit FROM products p LEFT JOIN units u ON u.id=p.unit_id WHERE p.id=? AND p.organization_id=?`,body.productId,s.organization);
      if(!product)throw new HttpError(404,'This product is unavailable.');
      if(!product.unit)throw new HttpError(409,'Ask an Admin to set the product unit before entering opening stock.');
      if(product.revision!==body.productRevision)throw new HttpError(409,'This product changed. Refresh stock before saving.');
      if(db.one('SELECT 1 FROM warehouse_stock WHERE organization_id=? AND warehouse_id=? AND product_id=?',s.organization,s.warehouse,body.productId))throw new HttpError(409,'Opening stock has already been recorded for this product in this warehouse.');
      db.run('INSERT INTO product_warehouses(organization_id,product_id,warehouse_id) VALUES(?,?,?) ON CONFLICT DO NOTHING',s.organization,body.productId,s.warehouse);
      db.run('INSERT INTO warehouse_stock(organization_id,warehouse_id,product_id,quantity_milli,minimum_milli) VALUES(?,?,?,?,?)',s.organization,s.warehouse,body.productId,body.quantityMilli,body.minimumMilli);
      db.run(`INSERT INTO stock_history(id,organization_id,warehouse_id,product_id,quantity_milli,minimum_milli,unit_name,product_name,product_code,actor_id,actor_name,created_at,request_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        randomUUID(),s.organization,s.warehouse,body.productId,body.quantityMilli,body.minimumMilli,product.unit,product.name,product.code,s.user.id,s.user.name,Date.now(),body.requestId);
      audit(db,s.organization,s.user.id,'stock.opened',body.productId);
      return 201;
    });
    res.status(result).json({saved:true});
  });
  routes.post('/warehouses/:warehouseId/stock/:productId/movements',(req,res)=>{
    const s=scope(req),productId=input(id,req.params.productId);
    const body=input(z.object({kind:z.enum(['RECEIVE','OUT']),source:z.enum(['CUSTOMER_RETURN','OTHER']).optional(),quantityMilli:amount.min(1),revision,requestId:id,reason:text('Reason',300),reference:z.string().trim().max(100).default('')}),req.body);
    if(body.kind==='RECEIVE'&&!body.source)throw new HttpError(400,'Choose Customer return or Other arrival. Purchase-order deliveries must be received through the order.');
    const arrivalSource=body.kind==='RECEIVE'?body.source!:null;
    const result=db.transaction(()=>{
      activeProduct(s.organization,s.warehouse,productId);
      if(db.one('SELECT 1 FROM stock_corrections WHERE organization_id=? AND request_id=?',s.organization,body.requestId))throw new HttpError(409,'This save reference was already used for a count correction.');
      if(db.one('SELECT 1 FROM stock_transfers WHERE organization_id=? AND request_id=?',s.organization,body.requestId))throw new HttpError(409,'This save reference was already used for a transfer.');
      if(db.one('SELECT 1 FROM stock_history WHERE organization_id=? AND request_id=?',s.organization,body.requestId))throw new HttpError(409,'This save reference was already used for opening stock.');
      const previous=db.one<{warehouse_id:string;product_id:string;kind:string;arrival_source:string|null;quantity_milli:number;reason:string;reference:string;after_milli:number}>('SELECT * FROM stock_movements WHERE organization_id=? AND request_id=?',s.organization,body.requestId);
      if(previous){
        if(previous.warehouse_id!==s.warehouse||previous.product_id!==productId||previous.kind!==body.kind||previous.arrival_source!==arrivalSource||previous.quantity_milli!==body.quantityMilli||previous.reason!==body.reason||previous.reference!==body.reference)throw new HttpError(409,'This save was already submitted with different details.');
        return {status:200,quantityMilli:previous.after_milli};
      }
      const current=db.one<{quantity:number;reserved:number;revision:number;name:string;code:string;unit:string}>(`SELECT s.quantity_milli AS quantity,s.reserved_milli AS reserved,s.revision,p.name,p.code,u.name AS unit
        FROM warehouse_stock s JOIN products p ON p.id=s.product_id JOIN units u ON u.id=p.unit_id WHERE s.organization_id=? AND s.warehouse_id=? AND s.product_id=?`,s.organization,s.warehouse,productId);
      if(!current)throw new HttpError(404,'Set opening stock before recording stock received or stock out.');
      if(current.revision!==body.revision)throw new HttpError(409,'This stock changed. Refresh and review the current count before saving.');
      if(body.kind==='OUT'&&body.quantityMilli>current.quantity-current.reserved)throw new HttpError(409,'There is not enough available stock. Reserved units cannot be taken out.');
      const after=current.quantity+(body.kind==='RECEIVE'?body.quantityMilli:-body.quantityMilli);
      if(after>maxQuantityMilli)throw new HttpError(409,'The resulting quantity exceeds the supported limit.');
      db.run('UPDATE warehouse_stock SET quantity_milli=?,revision=revision+1 WHERE organization_id=? AND warehouse_id=? AND product_id=?',after,s.organization,s.warehouse,productId);
      db.run(`INSERT INTO stock_movements(id,organization_id,warehouse_id,product_id,kind,arrival_source,quantity_milli,before_milli,after_milli,reason,reference,unit_name,product_name,product_code,actor_id,actor_name,created_at,request_id)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,randomUUID(),s.organization,s.warehouse,productId,body.kind,arrivalSource,body.quantityMilli,current.quantity,after,body.reason,body.reference,current.unit,current.name,current.code,s.user.id,s.user.name,Date.now(),body.requestId);
      audit(db,s.organization,s.user.id,body.kind==='RECEIVE'?'stock.received':'stock.out',productId);
      return {status:201,quantityMilli:after};
    });
    res.status(result.status).json({saved:true,quantityMilli:result.quantityMilli});
  });
  routes.post('/warehouses/:warehouseId/stock/:productId/transfers',(req,res)=>{
    const s=scope(req),productId=input(id,req.params.productId);
    if(s.role==='STAFF')throw new HttpError(403,'Only Admins and Managers with access to both warehouses can transfer stock.');
    const body=input(z.object({destinationId:id,quantityMilli:amount.min(1),sourceRevision:revision,destinationRevision:revision.nullable(),destinationOpening:z.object({quantityMilli:amount,minimumMilli:amount,assignmentRevision:revision.nullable()}).optional(),reason:text('Reason',300),reference:z.string().trim().max(100).default(''),requestId:id}),req.body);
    if(body.destinationId===s.warehouse)throw new HttpError(400,'Choose a different destination warehouse.');
    const result=db.transaction(()=>{
      activeProduct(s.organization,s.warehouse,productId);
      if(db.one('SELECT 1 FROM stock_corrections WHERE organization_id=? AND request_id=?',s.organization,body.requestId))throw new HttpError(409,'This save reference was already used for a count correction.');
      const destination=db.one<{name:string}>(`SELECT w.name FROM warehouses w WHERE w.organization_id=? AND w.id=? AND w.archived_at IS NULL
        AND (?='ADMIN' OR EXISTS(SELECT 1 FROM warehouse_access a WHERE a.organization_id=w.organization_id AND a.warehouse_id=w.id AND a.user_id=?))`,s.organization,body.destinationId,s.role,s.user.id);
      if(!destination)throw new HttpError(404,'The destination warehouse is unavailable.');
      activeProduct(s.organization,body.destinationId,productId);
      if(db.one('SELECT 1 FROM stock_history WHERE organization_id=? AND request_id=? UNION ALL SELECT 1 FROM stock_movements WHERE organization_id=? AND request_id=?',s.organization,body.requestId,s.organization,body.requestId))throw new HttpError(409,'This save reference was already used for a different stock entry.');
      const previous=db.one<{id:string;source_id:string;destination_id:string;product_id:string;quantity_milli:number;opening_quantity:number|null;opening_minimum:number|null;reason:string;reference:string}>('SELECT * FROM stock_transfers WHERE organization_id=? AND request_id=?',s.organization,body.requestId);
      if(previous){
        if(previous.source_id!==s.warehouse||previous.destination_id!==body.destinationId||previous.product_id!==productId||previous.quantity_milli!==body.quantityMilli||previous.reason!==body.reason||previous.reference!==body.reference||previous.opening_quantity!==(body.destinationOpening?.quantityMilli??null)||previous.opening_minimum!==(body.destinationOpening?.minimumMilli??null))throw new HttpError(409,'This save was already submitted with different transfer details.');
        return {status:200,id:previous.id};
      }
      const source=db.one<{quantity:number;reserved:number;revision:number;name:string;code:string;unit:string;warehouseName:string}>(`SELECT s.quantity_milli AS quantity,s.reserved_milli AS reserved,s.revision,p.name,p.code,u.name AS unit,w.name AS warehouseName
        FROM warehouse_stock s JOIN products p ON p.id=s.product_id JOIN units u ON u.id=p.unit_id JOIN warehouses w ON w.id=s.warehouse_id
        WHERE s.organization_id=? AND s.warehouse_id=? AND s.product_id=?`,s.organization,s.warehouse,productId);
      let target=db.one<{quantity:number;revision:number}>('SELECT quantity_milli AS quantity,revision FROM warehouse_stock WHERE organization_id=? AND warehouse_id=? AND product_id=?',s.organization,body.destinationId,productId);
      if(!source)throw new HttpError(409,'Set opening stock in the source warehouse before transferring.');
      if(source.revision!==body.sourceRevision)throw new HttpError(409,'Source stock changed. Refresh and review the transfer again.');
      if(target){
        if(body.destinationOpening||target.revision!==body.destinationRevision)throw new HttpError(409,'Destination stock changed or its opening count was already set. Refresh both counts.');
      }else{
        if(!body.destinationOpening||body.destinationRevision!==null)throw new HttpError(409,'Confirm the destination starting count in the transfer form.');
        const assignment=db.one<{revision:number}>('SELECT revision FROM product_warehouses WHERE organization_id=? AND warehouse_id=? AND product_id=?',s.organization,body.destinationId,productId);
        if((assignment?.revision??null)!==body.destinationOpening.assignmentRevision)throw new HttpError(409,'The destination product assignment changed. Refresh before transferring.');
        if(body.destinationOpening.quantityMilli+body.quantityMilli>maxQuantityMilli)throw new HttpError(409,'The destination quantity would exceed the supported limit.');
        db.run('INSERT INTO product_warehouses(organization_id,product_id,warehouse_id) VALUES(?,?,?) ON CONFLICT DO NOTHING',s.organization,productId,body.destinationId);
        db.run('INSERT INTO warehouse_stock(organization_id,warehouse_id,product_id,quantity_milli,minimum_milli) VALUES(?,?,?,?,?)',s.organization,body.destinationId,productId,body.destinationOpening.quantityMilli,body.destinationOpening.minimumMilli);
        db.run('INSERT INTO stock_history(id,organization_id,warehouse_id,product_id,quantity_milli,minimum_milli,unit_name,product_name,product_code,actor_id,actor_name,created_at,request_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
          randomUUID(),s.organization,body.destinationId,productId,body.destinationOpening.quantityMilli,body.destinationOpening.minimumMilli,source.unit,source.name,source.code,s.user.id,s.user.name,Date.now(),randomUUID());
        audit(db,s.organization,s.user.id,'stock.opened',productId);
        target={quantity:body.destinationOpening.quantityMilli,revision:1};
      }
      if(body.quantityMilli>source.quantity-source.reserved)throw new HttpError(409,'There is not enough available stock in the source warehouse. Reserved units cannot be transferred.');
      const sourceAfter=source.quantity-body.quantityMilli,destinationAfter=target.quantity+body.quantityMilli;
      if(destinationAfter>maxQuantityMilli)throw new HttpError(409,'The destination quantity would exceed the supported limit.');
      db.run('UPDATE warehouse_stock SET quantity_milli=?,revision=revision+1 WHERE organization_id=? AND warehouse_id=? AND product_id=?',sourceAfter,s.organization,s.warehouse,productId);
      db.run('UPDATE warehouse_stock SET quantity_milli=?,revision=revision+1 WHERE organization_id=? AND warehouse_id=? AND product_id=?',destinationAfter,s.organization,body.destinationId,productId);
      const transferId=randomUUID();
      db.run(`INSERT INTO stock_transfers(id,organization_id,source_id,destination_id,product_id,quantity_milli,source_before,source_after,destination_before,destination_after,source_name,destination_name,product_name,product_code,unit_name,reason,reference,actor_id,actor_name,created_at,request_id,opening_quantity,opening_minimum)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,transferId,s.organization,s.warehouse,body.destinationId,productId,body.quantityMilli,source.quantity,sourceAfter,target.quantity,destinationAfter,source.warehouseName,destination.name,source.name,source.code,source.unit,body.reason,body.reference,s.user.id,s.user.name,Date.now(),body.requestId,body.destinationOpening?.quantityMilli??null,body.destinationOpening?.minimumMilli??null);
      audit(db,s.organization,s.user.id,'stock.transferred',transferId);
      return {status:201,id:transferId};
    });
    res.status(result.status).json({saved:true,transferId:result.id});
  });
  routes.post('/warehouses/:warehouseId/stock/:productId/corrections',(req,res)=>{
    const s=scope(req,true),productId=input(id,req.params.productId);
    const body=input(z.object({countedMilli:amount,revision,requestId:id,reason:text('Reason',300),reference:z.string().trim().max(100).default('')}),req.body);
    const result=db.transaction(()=>{
      activeProduct(s.organization,s.warehouse,productId);
      if(db.one('SELECT 1 FROM stock_history WHERE organization_id=? AND request_id=? UNION ALL SELECT 1 FROM stock_movements WHERE organization_id=? AND request_id=? UNION ALL SELECT 1 FROM stock_transfers WHERE organization_id=? AND request_id=?',
        s.organization,body.requestId,s.organization,body.requestId,s.organization,body.requestId))throw new HttpError(409,'This save reference was already used for a different stock entry.');
      const previous=db.one<{warehouse_id:string;product_id:string;counted_milli:number;reason:string;reference:string}>('SELECT * FROM stock_corrections WHERE organization_id=? AND request_id=?',s.organization,body.requestId);
      if(previous){
        if(previous.warehouse_id!==s.warehouse||previous.product_id!==productId||previous.counted_milli!==body.countedMilli||previous.reason!==body.reason||previous.reference!==body.reference)throw new HttpError(409,'This save was already submitted with different correction details.');
        return {status:200,quantityMilli:previous.counted_milli};
      }
      const current=db.one<{quantity:number;reserved:number;revision:number;name:string;code:string;unit:string}>(`SELECT s.quantity_milli AS quantity,s.reserved_milli AS reserved,s.revision,p.name,p.code,u.name AS unit
        FROM warehouse_stock s JOIN products p ON p.id=s.product_id JOIN units u ON u.id=p.unit_id WHERE s.organization_id=? AND s.warehouse_id=? AND s.product_id=?`,s.organization,s.warehouse,productId);
      if(!current)throw new HttpError(404,'Set opening stock before recording a count correction.');
      if(current.revision!==body.revision)throw new HttpError(409,'This stock changed. Refresh it and check the physical count again before correcting it.');
      if(body.countedMilli<current.reserved)throw new HttpError(409,'The counted quantity is below reserved stock. Review the reservations before correcting the count.');
      if(body.countedMilli===current.quantity)throw new HttpError(409,'The count already matches the recorded quantity. No correction is needed.');
      db.run('UPDATE warehouse_stock SET quantity_milli=?,revision=revision+1 WHERE organization_id=? AND warehouse_id=? AND product_id=?',body.countedMilli,s.organization,s.warehouse,productId);
      db.run(`INSERT INTO stock_corrections(id,organization_id,warehouse_id,product_id,before_milli,counted_milli,quantity_milli,reason,reference,unit_name,product_name,product_code,actor_id,actor_name,created_at,request_id)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,randomUUID(),s.organization,s.warehouse,productId,current.quantity,body.countedMilli,body.countedMilli-current.quantity,body.reason,body.reference,current.unit,current.name,current.code,s.user.id,s.user.name,Date.now(),body.requestId);
      audit(db,s.organization,s.user.id,'stock.corrected',productId);
      return {status:201,quantityMilli:body.countedMilli};
    });
    res.status(result.status).json({saved:true,quantityMilli:result.quantityMilli});
  });
  for(const restore of [false,true]){
    const handler=(req:Request,res:import('express').Response)=>{
      const s=scope(req,true),productId=input(id,req.params.productId);
      const body=input(z.object({assignmentRevision:revision,stockRevision:revision.nullable()}),req.body);
      db.transaction(()=>{
        const assignment=db.one<{archived_at:number|null;revision:number}>('SELECT archived_at,revision FROM product_warehouses WHERE organization_id=? AND warehouse_id=? AND product_id=?',s.organization,s.warehouse,productId);
        if(!assignment)throw new HttpError(404,'This product is not assigned to this warehouse.');
        const current=db.one<{quantity_milli:number;reserved_milli:number;revision:number}>('SELECT quantity_milli,reserved_milli,revision FROM warehouse_stock WHERE organization_id=? AND warehouse_id=? AND product_id=?',s.organization,s.warehouse,productId);
        const already=restore?assignment.archived_at===null:assignment.archived_at!==null;
        const savedRevision=body.stockRevision===null?null:body.stockRevision+1;
        if(already&&assignment.revision===body.assignmentRevision+1&&(current?.revision??null)===savedRevision)return;
        if(assignment.revision!==body.assignmentRevision||(current?.revision??null)!==body.stockRevision)throw new HttpError(409,'This product or its stock changed. Refresh before trying again.');
        if(already)throw new HttpError(409,restore?'This product is already active.':'This product is already removed.');
        if(current&&(current.quantity_milli!==0||current.reserved_milli!==0))throw new HttpError(409,'Stock and reservations must be zero before removal or restoration.');
        if(!restore&&db.one("SELECT 1 FROM purchase_orders o JOIN purchase_order_lines l ON l.order_id=o.id WHERE o.organization_id=? AND o.warehouse_id=? AND l.product_id=? AND o.status IN ('DRAFT','CONFIRMED')",s.organization,s.warehouse,productId))throw new HttpError(409,'This product has an open purchase order in this warehouse. Cancel or complete the order first.');
        if(!restore&&db.one("SELECT 1 FROM sales_orders o JOIN sales_order_lines l ON l.order_id=o.id WHERE o.organization_id=? AND o.warehouse_id=? AND l.product_id=? AND o.status IN ('DRAFT','CONFIRMED')",s.organization,s.warehouse,productId))throw new HttpError(409,'This product has an open sales order in this warehouse. Cancel or ship the order first.');
        db.run('UPDATE product_warehouses SET archived_at=?,revision=revision+1 WHERE organization_id=? AND warehouse_id=? AND product_id=?',restore?null:Date.now(),s.organization,s.warehouse,productId);
        if(current)db.run('UPDATE warehouse_stock SET revision=revision+1 WHERE organization_id=? AND warehouse_id=? AND product_id=?',s.organization,s.warehouse,productId);
        audit(db,s.organization,s.user.id,restore?'warehouse.product.restored':'warehouse.product.removed',productId);
      });
      res.status(204).end();
    };
    if(restore)routes.post('/warehouses/:warehouseId/stock/:productId/restore',handler);
    else routes.delete('/warehouses/:warehouseId/stock/:productId',handler);
  }
  routes.patch('/warehouses/:warehouseId/stock/:productId/minimum',(req,res)=>{
    const s=scope(req,true),productId=input(id,req.params.productId);
    const body=input(z.object({minimumMilli:amount,revision}),req.body);
    db.transaction(()=>{
      activeProduct(s.organization,s.warehouse,productId);
      const current=db.one<{revision:number}>('SELECT revision FROM warehouse_stock WHERE organization_id=? AND warehouse_id=? AND product_id=?',s.organization,s.warehouse,productId);
      if(!current)throw new HttpError(404,'Set opening stock before updating the minimum level.');
      if(current.revision!==body.revision)throw new HttpError(409,'This stock record changed. Refresh it before saving.');
      db.run('UPDATE warehouse_stock SET minimum_milli=?,revision=revision+1 WHERE organization_id=? AND warehouse_id=? AND product_id=?',body.minimumMilli,s.organization,s.warehouse,productId);
      audit(db,s.organization,s.user.id,'stock.minimum.updated',productId);
    });
    res.status(204).end();
  });
  return routes;
}
