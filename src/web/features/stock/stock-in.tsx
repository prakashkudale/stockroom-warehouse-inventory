import { useEffect, useState } from 'react';
import { ArrowDownToLine, RotateCcw, PackageOpen } from 'lucide-react';
import type { Organization, PurchaseOrder, WarehouseStock } from '../../../shared/types.ts';
import { Dialog, Notice } from '../../components/common.tsx';
import { StockMovement } from './stock-movement.tsx';
import { PurchaseAction } from '../purchase-orders/purchase-action.tsx';
import { api, errorMessage } from '../../api.ts';

export function StockIn({organization,warehouseId,warehouseName,item,dismiss,refresh,openOrders,save}:{organization:Organization;warehouseId:string;warehouseName:string;item:WarehouseStock;dismiss:()=>void;refresh:()=>void;openOrders:()=>void;save:(body:Record<string,unknown>)=>Promise<void>}) {
  const [source,setSource]=useState<'PURCHASE_ORDER'|'CUSTOMER_RETURN'|'OTHER'>();
  const [orders,setOrders]=useState<PurchaseOrder[]>([]),[loading,setLoading]=useState(false),[error,setError]=useState(''),[selected,setSelected]=useState<PurchaseOrder>();
  const [attempt,setAttempt]=useState(0);
  const base='/organizations/'+organization.id+'/purchase-orders';
  useEffect(()=>{
    if(source!=='PURCHASE_ORDER'||organization.role==='STAFF')return;
    const c=new AbortController();setLoading(true);setError('');
    const collect=async()=>{const rows:PurchaseOrder[]=[];let page=1,total=0;do{const result=await api<{items:PurchaseOrder[];total:number}>(base+'?'+new URLSearchParams({status:'CONFIRMED',warehouseId,productId:item.productId,page:String(page),pageSize:'100'}),{signal:c.signal});rows.push(...result.items);total=result.total;page++;}while(rows.length<total&&!c.signal.aborted);if(!c.signal.aborted)setOrders(rows);};
    void collect()
      .catch(e=>{if(!c.signal.aborted)setError(errorMessage(e));}).finally(()=>{if(!c.signal.aborted)setLoading(false);});
    return()=>c.abort();
  },[base,warehouseId,item.productId,organization.role,source,attempt]);
  if(source==='CUSTOMER_RETURN'||source==='OTHER')return <StockMovement key={source} item={item} kind="RECEIVE" source={source} warehouseName={warehouseName} dismiss={dismiss} refresh={refresh} save={save}/>;
  if(selected)return <PurchaseAction base={base} value={selected} kind="receive" dismiss={()=>setSelected(undefined)} refreshOrders={()=>{setSelected(undefined);setAttempt(v=>v+1);}} openStock={refresh} save={async body=>{await api(base+'/'+selected.id+'/receive',{method:'POST',body});refresh();}}/>;
  return <Dialog title="Stock In" busy={false} dismiss={dismiss}>
    <p><strong>{item.name}</strong><span className="product-code">{warehouseName} · {item.unit}</span></p>
    {!source?<div className="stock-in-choices"><h3>Where did these goods come from?</h3>
      <button className="stock-in-option" onClick={()=>setSource('PURCHASE_ORDER')}><ArrowDownToLine size={20}/><span><strong>Purchase Order Delivery</strong><small>Select the confirmed order. Its stock and order status update together.</small></span></button>
      <button className="stock-in-option" onClick={()=>setSource('CUSTOMER_RETURN')}><RotateCcw size={20}/><span><strong>Customer Return</strong><small>Goods physically returned by a customer.</small></span></button>
      <button className="stock-in-option" onClick={()=>setSource('OTHER')}><PackageOpen size={20}/><span><strong>Other Arrival</strong><small>An arrival unrelated to a purchase-order delivery. A reason is required.</small></span></button>
    </div>:<div className="fields stock-in-orders">
      <h3>Purchase Order Delivery</h3>
      {organization.role==='STAFF'?<Notice>Ask an Admin or assigned Manager to receive purchase orders. Staff can record customer returns and other arrivals.</Notice>:<>
        <Notice error>{error}</Notice>{loading?<p role="status">Loading confirmed orders…</p>:error?<button className="text-button" onClick={()=>setAttempt(v=>v+1)}>Retry</button>:orders.length?<><p className="muted">Select the delivery for this product and warehouse. The complete order will be received, including its other product lines.</p>{orders.map(o=><button key={o.id} className="stock-in-option" onClick={()=>setSelected(o)}><span><strong>{o.orderNumber} · {o.supplierName}</strong><small>{o.lines.length} product lines{o.reference?' · '+o.reference:''}</small></span></button>)}</>:<p className="muted">No confirmed purchase orders for this product in this warehouse. Create or confirm the relevant order first.</p>}
        <button className="button secondary" onClick={openOrders}>Open Purchase Orders</button>
      </>}
      <button className="text-button" onClick={()=>setSource(undefined)}>Back to arrival types</button>
    </div>}
  </Dialog>;
}
