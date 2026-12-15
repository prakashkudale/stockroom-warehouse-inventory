import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import type { Category, Organization, PurchaseOrder, Warehouse } from '../../../shared/types.ts';
import { api, errorMessage } from '../../api.ts';
import { PurchaseAction } from './purchase-action.tsx';
import { Dialog, Empty, Notice } from '../../components/common.tsx';
import { FilterSelect } from '../../components/filter-select.tsx';
import { Pagination } from '../../components/pagination.tsx';
import { formatQuantity, parseQuantity } from '../../../shared/quantities.ts';
import { formatMoney, lineTotal, maxPriceCents } from '../../../shared/money.ts';

type Option={id:string;name:string;code:string;supplierId:string;unitId:string;unit:string;priceCents:number};
type DraftLine={key:string;productId:string;name:string;unitId:string;unit:string;quantity:string;price:string};
type OrderPage={items:PurchaseOrder[];total:number;page:number;pageSize:number};
export function PurchaseOrders({organization,warehouses,openStock}:{organization:Organization;warehouses:Warehouse[];openStock:(id:string)=>void}) {
  const base='/organizations/'+organization.id+'/purchase-orders';
  const [orders,setOrders]=useState<PurchaseOrder[]>([]),[suppliers,setSuppliers]=useState<Category[]>([]);
  const [loading,setLoading]=useState(true),[error,setError]=useState(''),[message,setMessage]=useState('');
  const [query,setQuery]=useState(''),[status,setStatus]=useState('');
  const [page,setPage]=useState(1),[pageSize,setPageSize]=useState(25),[total,setTotal]=useState(0),[detailOrder,setDetailOrder]=useState<PurchaseOrder>();
  const [editor,setEditor]=useState<{value?:PurchaseOrder;requestId:string}>(),[detail,setDetail]=useState<string>(),[cancel,setCancel]=useState<PurchaseOrder>();
  const [action,setAction]=useState<{value:PurchaseOrder;kind:'confirm'|'receive'}>();
  const load=useCallback(async(signal?:AbortSignal)=>{
    setError('');
    try{const params=new URLSearchParams({page:String(page),pageSize:String(pageSize),q:query.trim(),status});const [result,choices]=await Promise.all([api<OrderPage>(base+'?'+params,{signal}),api<Category[]>(base.replace(/purchase-orders$/,'suppliers'),{signal})]);if(!signal?.aborted){setOrders(result.items);setTotal(result.total);setSuppliers(choices);setDetailOrder(old=>result.items.find(o=>o.id===old?.id)??old);}}
    catch(e){if(!signal?.aborted){setOrders([]);setTotal(0);setError(errorMessage(e));}}
    finally{if(!signal?.aborted)setLoading(false);}
  },[base,page,pageSize,query,status]);
  useEffect(()=>{const c=new AbortController();void load(c.signal);const refresh=()=>void load(c.signal);window.addEventListener('focus',refresh);return()=>{c.abort();window.removeEventListener('focus',refresh);};},[load]);
  useEffect(()=>{setPage(1);},[query,status,pageSize]);
  const selected=orders.find(o=>o.id===detail)??(detailOrder?.id===detail?detailOrder:undefined);
  return <>
    <header className="page-heading"><div><h1>Purchase Orders</h1><p>Create, confirm, and receive complete supplier orders.</p></div><div className="page-actions">
      <button className="icon-button" aria-label="Refresh purchase orders" onClick={()=>{setLoading(true);void load();}}><RefreshCw size={16}/></button>
      <button className="button primary" disabled={loading||Boolean(error)||!warehouses.length||!suppliers.some(s=>s.active)} onClick={()=>setEditor({requestId:crypto.randomUUID()})}><Plus size={16}/>New Purchase Order</button>
    </div></header>
    <Notice>{message}</Notice><Notice error>{error}</Notice>
    {!loading&&(!warehouses.length||!suppliers.some(s=>s.active))&&<Notice>A warehouse you can access and an active supplier are required to create an order.</Notice>}
    <section className="surface catalog-filters"><label className="search"><span className="sr-only">Search purchase orders</span><input type="search" placeholder="Search order, supplier or reference" value={query} onChange={e=>setQuery(e.target.value)}/></label><FilterSelect label="Order status" value={status} onChange={setStatus} options={[{value:'',label:'All statuses'},{value:'DRAFT',label:'Draft'},{value:'CONFIRMED',label:'Confirmed'},{value:'RECEIVED',label:'Received'},{value:'CANCELLED',label:'Cancelled'}]}/></section>
    {loading?<p role="status">Loading purchase orders…</p>:error?null:!orders.length?<Empty title={query||status?'No matching orders':'No purchase orders yet'}><p>Create a draft when you need to order goods from a supplier.</p></Empty>:
      <section className="surface table-wrap"><table className="stock-table"><thead><tr><th scope="col">Order</th><th scope="col">Warehouse</th><th scope="col">Supplier</th><th scope="col">Status</th><th scope="col">Total</th><th scope="col">Created</th></tr></thead>
        <tbody>{orders.map(o=><tr key={o.id}><td><button className="text-button" onClick={()=>{setDetail(o.id);setDetailOrder(o);}}>{o.orderNumber}</button>{o.reference&&<span className="product-code">{o.reference}</span>}</td><td>{o.warehouseName}</td><td>{o.supplierName}</td><td><span className={'status-label '+(o.status==='DRAFT'?'success':'pending')}>{o.status==='DRAFT'?'Draft':o.status==='CONFIRMED'?'Confirmed':o.status==='RECEIVED'?'Received':'Cancelled'}</span></td><td>{formatMoney(o.totalCents)}</td><td>{new Date(o.createdAt).toLocaleDateString()}</td></tr>)}</tbody>
      </table></section>}
    {!loading&&!error&&total>0&&<Pagination page={page} pageSize={pageSize} total={total} onPage={setPage} onPageSize={v=>{setPageSize(v);setPage(1);}}/>}
    {selected&&!editor&&!cancel&&!action&&<Dialog wide title={'Purchase Order '+selected.orderNumber} busy={false} dismiss={()=>setDetail(undefined)}>
      <p><strong>{selected.supplierName}</strong> · {selected.warehouseName}</p><p className="muted">{selected.status==='DRAFT'?'Draft — stock has not changed.':selected.status==='CONFIRMED'?'Confirmed — waiting for goods. Stock has not changed.':selected.status==='RECEIVED'?'Received — goods added to stock.':'Cancelled — stock has not changed.'}</p>
      <div className="table-wrap"><table className="order-lines"><thead><tr><th scope="col">Product</th><th scope="col">Quantity</th><th scope="col">Unit price</th><th scope="col">Total</th></tr></thead><tbody>{selected.lines.map(l=><tr key={l.productId}><td data-label="Product">{l.productName}<span className="product-code">{l.productCode}</span></td><td data-label="Quantity">{formatQuantity(l.quantityMilli)} {l.unit}</td><td data-label="Unit price">{formatMoney(l.priceCents)}</td><td data-label="Line total">{formatMoney(l.totalCents)}</td></tr>)}</tbody></table></div>
      <p className="order-total">Order total <strong>{formatMoney(selected.totalCents)}</strong></p>{selected.reference&&<p className="muted">Reference · {selected.reference}</p>}{selected.notes&&<p className="order-notes">{selected.notes}</p>}
      {(selected.status==='DRAFT'||selected.status==='CONFIRMED')&&<div className="dialog-actions">{selected.status==='DRAFT'?<><button className="button secondary" onClick={()=>setEditor({value:selected,requestId:''})}>Edit Draft</button><button className="button primary" onClick={()=>setAction({value:selected,kind:'confirm'})}>Confirm Order</button></>:<button className="button primary" onClick={()=>setAction({value:selected,kind:'receive'})}>Receive Order</button>}<button className="text-button danger-text" onClick={()=>setCancel(selected)}>Cancel Order</button></div>}
      {selected.receivedAt&&<p className="muted">Received by {selected.receivedBy} · {new Date(selected.receivedAt).toLocaleString()}</p>}
    </Dialog>}
    {action&&<PurchaseAction base={base} value={action.value} kind={action.kind} dismiss={()=>setAction(undefined)} refreshOrders={()=>{setAction(undefined);void load();}} openStock={()=>openStock(action.value.warehouseId)} save={async body=>{
      await api(base+'/'+action.value.id+'/'+action.kind,{method:'POST',body});setAction(undefined);setMessage(action.kind==='confirm'?'Purchase order confirmed. Stock is unchanged.':'Purchase order received. All stock lines and history were saved together.');await load();
    }}/>}
    {editor&&<PurchaseEditor key={editor.value?.id??editor.requestId} base={base} warehouses={warehouses} suppliers={suppliers} value={editor.value} dismiss={()=>setEditor(undefined)} save={async body=>{
      const saved=await api<PurchaseOrder>(editor.value?base+'/'+editor.value.id:base,{method:editor.value?'PATCH':'POST',body:{...body,...(editor.value?{revision:editor.value.revision}:{requestId:editor.requestId})}});
      setEditor(undefined);setDetail(saved.id);setDetailOrder(saved);setMessage('Purchase order draft saved. Stock is unchanged.');await load();
    }}/>}
    {cancel&&<CancelOrder value={cancel} dismiss={()=>setCancel(undefined)} save={async()=>{
      await api(base+'/'+cancel.id+'/cancel',{method:'POST',body:{revision:cancel.revision}});setCancel(undefined);setMessage('Purchase order cancelled. Stock is unchanged.');await load();
    }}/>}
  </>;
}
function PurchaseEditor({base,warehouses,suppliers,value,dismiss,save}:{base:string;warehouses:Warehouse[];suppliers:Category[];value?:PurchaseOrder;dismiss:()=>void;save:(body:Record<string,unknown>)=>Promise<void>}) {
  const [warehouseId,setWarehouse]=useState(value?.warehouseId??''),[supplierId,setSupplier]=useState(value?.supplierId??'');
  const [options,setOptions]=useState<Option[]>([]),[loading,setLoading]=useState(false),[loadError,setLoadError]=useState('');
  const blank=():DraftLine=>({key:crypto.randomUUID(),productId:'',name:'',unitId:'',unit:'',quantity:'',price:''});
  const [lines,setLines]=useState<DraftLine[]>(()=>value?value.lines.map(l=>({key:crypto.randomUUID(),productId:l.productId,name:l.productName,unitId:l.unitId,unit:l.unit,quantity:String(l.quantityMilli/1000),price:(l.priceCents/100).toFixed(2)})):[blank()]);
  const [reference,setReference]=useState(value?.reference??''),[notes,setNotes]=useState(value?.notes??''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const submitted=useRef(false);
  const formId=useId();
  useEffect(()=>{setOptions([]);setLoadError('');if(!warehouseId)return;const c=new AbortController();setLoading(true);
    api<Option[]>(base+'/options?warehouseId='+encodeURIComponent(warehouseId),{signal:c.signal}).then(rows=>{if(!c.signal.aborted)setOptions(rows);}).catch(e=>{if(!c.signal.aborted)setLoadError(errorMessage(e));}).finally(()=>{if(!c.signal.aborted)setLoading(false);});
    return()=>c.abort();
  },[base,warehouseId]);
  const choices=options.filter(p=>p.supplierId===supplierId);
  function update(key:string,change:Partial<DraftLine>){setLines(current=>current.map(l=>l.key===key?{...l,...change}:l));}
  function money(value:string){if(!/^\d+(\.\d{1,2})?$/.test(value.trim()))return undefined;const [whole,fraction='']=value.trim().split('.');const result=Number(whole)*100+Number(fraction.padEnd(2,'0'));return Number.isSafeInteger(result)&&result<=maxPriceCents?result:undefined;}
  const totals=lines.map(l=>{const q=parseQuantity(l.quantity),p=money(l.price);return q!==undefined&&q>0&&p!==undefined?lineTotal(q,p):undefined;});
  const total=totals.every(t=>t!==undefined)?totals.reduce<number>((sum,t)=>sum+(t??0),0):undefined;
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(submitted.current)return;setError('');
    const prepared=lines.map(l=>({productId:l.productId,unitId:l.unitId,quantityMilli:parseQuantity(l.quantity),priceCents:money(l.price)}));
    if(!warehouseId||!supplierId||prepared.some(l=>!l.productId||!l.quantityMilli||l.priceCents===undefined)){setError('Choose a warehouse, supplier, and each product, then enter a positive quantity with up to three decimals and a nonnegative price with up to two decimals.');return;}
    if(new Set(prepared.map(l=>l.productId)).size!==prepared.length){setError('Each product can appear only once.');return;}
    if(total===undefined||!Number.isSafeInteger(total)||total>maxPriceCents){setError('The order total must not exceed 999,999,999.99.');return;}
    submitted.current=true;setBusy(true);
    try{await save({warehouseId,supplierId,reference,notes,lines:prepared});}catch(e){setError(errorMessage(e));}finally{submitted.current=false;setBusy(false);}
  }
  return <Dialog wide title={value?'Edit Purchase Order Draft':'New Purchase Order'} busy={busy} dismiss={dismiss} footer={<><div className="footer-total"><small>Order total</small><strong>{total===undefined?'—':formatMoney(total)}</strong></div><div className="page-actions"><button type="button" className="button secondary" disabled={busy} onClick={dismiss}>Cancel</button><button type="submit" form={formId} className="button primary" disabled={busy||loading||Boolean(loadError)||!choices.length}>{busy?'Saving…':'Save Draft'}</button></div></>}><form id={formId} className="fields order-editor" onSubmit={submit}>
    <Notice error>{error||loadError}</Notice>
    <section className="order-section"><h3>Order details</h3><div className="form-pair"><div className="form-select-field"><span>Warehouse</span><FilterSelect label="Purchase warehouse" value={warehouseId} disabled={busy} onChange={selected=>{setWarehouse(selected);setLines([blank()]);}} options={[{value:'',label:'Choose a warehouse',disabled:true},...warehouses.map(w=>({value:w.id,label:w.name}))]}/></div>
    <div className="form-select-field"><span>Supplier</span><FilterSelect label="Purchase supplier" value={supplierId} disabled={busy} onChange={selected=>{setSupplier(selected);setLines([blank()]);}} options={[{value:'',label:'Choose a supplier',disabled:true},...suppliers.filter(s=>s.active||s.id===value?.supplierId).map(s=>({value:s.id,label:s.name+(!s.active?' (inactive)':''),disabled:!s.active}))]}/></div>
    </div><small>Changing the warehouse or supplier clears the product lines. Only products using this supplier and an active stock unit can be selected.</small></section>
    {loading&&<p role="status">Loading products…</p>}{warehouseId&&supplierId&&!loading&&!loadError&&!choices.length&&<Notice>No eligible products for this supplier and warehouse. Check supplier assignments, product units, and removed warehouse products.</Notice>}
    <section className="order-section"><header className="order-section-heading"><div><h3>Products</h3><small>{lines.length} of 50 lines</small></div><button type="button" className="button secondary" disabled={busy||lines.length>=50||!choices.length} onClick={()=>setLines(current=>[...current,blank()])}><Plus size={14}/>Add Product</button></header>
      <div className="purchase-lines">{lines.map((l,i)=><div className="purchase-line" key={l.key}>
        <div className="form-select-field line-product"><span>Product {i+1}</span><FilterSelect label={'Order product '+(i+1)} value={l.productId} disabled={busy||loading||!supplierId} onChange={selected=>{const p=choices.find(p=>p.id===selected);update(l.key,{productId:selected,name:p?.name??'',unitId:p?.unitId??'',unit:p?.unit??'',price:p?(p.priceCents/100).toFixed(2):''});}} options={[{value:'',label:'Choose a product',disabled:true},...(l.productId&&!choices.some(p=>p.id===l.productId)?[{value:l.productId,label:l.name+' (unavailable — choose another)',disabled:true}]:[]),...choices.map(p=>({value:p.id,label:p.name+' · '+p.code,disabled:lines.some(other=>other.key!==l.key&&other.productId===p.id)}))]}/><small>{l.unit||'Select a product to see its unit'}</small></div>
        <label>Quantity<input name={'orderQuantity'+i} aria-label={'Order quantity '+(i+1)} required inputMode="decimal" value={l.quantity} disabled={busy} onChange={e=>update(l.key,{quantity:e.target.value})}/></label>
        <label>Unit price<input name={'orderPrice'+i} aria-label={'Order unit price '+(i+1)} required inputMode="decimal" value={l.price} disabled={busy} onChange={e=>update(l.key,{price:e.target.value})}/></label>
        <div className="line-total"><small>Line total</small><strong>{totals[i]===undefined?'—':formatMoney(totals[i]!)}</strong></div>
        <button type="button" className="text-button danger-text line-remove" aria-label={'Remove order line '+(i+1)} disabled={busy||lines.length===1} onClick={()=>setLines(current=>current.filter(row=>row.key!==l.key))}>Remove</button>
      </div>)}</div>
    </section>
    <p className="order-total">Order total <strong>{total===undefined?'—':formatMoney(total)}</strong></p><small>Line totals are rounded to two decimals. Tax and delivery charges are not included. Currency is not configured yet.</small>
    <section className="order-section"><h3>Additional details</h3><div className="form-pair"><label>Supplier reference (optional)<input name="orderReference" maxLength={100} value={reference} disabled={busy} onChange={e=>setReference(e.target.value)}/></label>
    <label>Notes (optional)<textarea name="orderNotes" maxLength={1000} value={notes} disabled={busy} onChange={e=>setNotes(e.target.value)}/></label></div></section>
    <p className="muted">Saving a draft does not confirm an order or add stock.</p>
  </form></Dialog>;
}
function CancelOrder({value,dismiss,save}:{value:PurchaseOrder;dismiss:()=>void;save:()=>Promise<void>}) {
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  return <Dialog title="Cancel Purchase Order" busy={busy} dismiss={dismiss}><Notice error>{error}</Notice><p>Cancel <strong>{value.orderNumber}</strong>? Its details remain in order history. Stock will not change.</p><div className="dialog-actions"><button className="button secondary" disabled={busy} onClick={dismiss}>Go Back</button><button className="button danger" disabled={busy} onClick={async()=>{setBusy(true);setError('');try{await save();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}}>{busy?'Cancelling…':'Confirm Cancellation'}</button></div></Dialog>;
}
