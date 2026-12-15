import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { StockRemoval } from './stock-removal.tsx';
import { StockTransfer } from './stock-transfer.tsx';
import { StockCorrection } from './stock-correction.tsx';
import { StockIn } from './stock-in.tsx';
import { StockMovement } from './stock-movement.tsx';
import { Plus, RefreshCw, Pencil } from 'lucide-react';
import type { Organization, Warehouse, StockDetails, WarehouseStock } from '../../../shared/types.ts';
import { formatQuantity, parseQuantity } from '../../../shared/quantities.ts';
import { api, errorMessage } from '../../api.ts';
import { Dialog, Empty, Notice } from '../../components/common.tsx';
import { Pagination } from '../../components/pagination.tsx';
import { FilterSelect } from '../../components/filter-select.tsx';
import { BulkCount } from './bulk-count.tsx';

export function Stock({organization,warehouses,warehouseId,selectWarehouse,openOrders}:{openOrders:()=>void;organization:Organization;warehouses:Warehouse[];warehouseId:string;selectWarehouse:(id:string)=>void}) {
  const [archived,setArchived]=useState<Warehouse[]>([]),[archiveError,setArchiveError]=useState('');
  const allWarehouses=[...warehouses,...archived];
  const selected=warehouseId?allWarehouses.find(w=>w.id===warehouseId):warehouses[0];
  const loadArchived=useCallback(async(signal?:AbortSignal)=>{
    if(organization.role!=='ADMIN')return;
    setArchiveError('');
    try{const rows=await api<Warehouse[]>('/organizations/'+organization.id+'/warehouses/archived',{signal});if(!signal?.aborted)setArchived(rows);}
    catch(e){if(!signal?.aborted)setArchiveError(errorMessage(e));}
  },[organization.id,organization.role]);
  useEffect(()=>{const controller=new AbortController();void loadArchived(controller.signal);return()=>controller.abort();},[loadArchived]);
  const base='/organizations/'+organization.id+'/warehouses/'+(selected?.id??'');
  const [data,setData]=useState<StockDetails>(),[loading,setLoading]=useState(true),[error,setError]=useState(''),[message,setMessage]=useState('');
  const [query,setQuery]=useState(''),[category,setCategory]=useState(''),[status,setStatus]=useState('ALL'),[page,setPage]=useState(1),[pageSize,setPageSize]=useState(25),[categories,setCategories]=useState<{id:string;name:string}[]>([]);
  const [historyPage,setHistoryPage]=useState(1),[historyPageSize,setHistoryPageSize]=useState(25);
  const [editor,setEditor]=useState<{kind:'opening';data:StockDetails;warehouse:string;requestId:string}|{kind:'minimum';item:WarehouseStock;warehouse:string}>();
  const [movement,setMovement]=useState<{item:WarehouseStock;kind:'RECEIVE'|'OUT';warehouse:string;warehouseName:string}>();
  const [transfer,setTransfer]=useState<{item:WarehouseStock;source:Warehouse}>();
  const [correction,setCorrection]=useState<{item:WarehouseStock;warehouse:string;warehouseName:string}>();
  const [removal,setRemoval]=useState<{item:WarehouseStock;restore:boolean;warehouse:Warehouse}>();
  const [bulkCount,setBulkCount]=useState(false);
  const generation=useRef(0);
  const load=useCallback(async(signal?:AbortSignal)=>{
    const current=++generation.current;setError('');
    if(!selected){setData(undefined);setLoading(false);return;}
    try{const params=new URLSearchParams({page:String(page),pageSize:String(pageSize),historyPage:String(historyPage),historyPageSize:String(historyPageSize),q:query.trim(),status});if(category)params.set('categoryId',category);if(selected.archivedAt)params.set('history','1');const [result,choices]=await Promise.all([api<StockDetails>(base+'/stock?'+params,{signal}),api<{id:string;name:string}[]>( '/organizations/'+organization.id+'/categories',{signal})]);if(!signal?.aborted&&current===generation.current){setData(result);setCategories(choices);}}
    catch(e){if(!signal?.aborted&&current===generation.current){setData(undefined);setError(errorMessage(e));}}
    finally{if(!signal?.aborted&&current===generation.current)setLoading(false);}
  },[base,selected?.id,selected?.archivedAt,page,pageSize,historyPage,historyPageSize,query,category,status,organization.id]);
  useEffect(()=>{const controller=new AbortController();setLoading(true);setData(undefined);void load(controller.signal);
    const focus=()=>void load(controller.signal);window.addEventListener('focus',focus);
    return()=>{controller.abort();window.removeEventListener('focus',focus);};
  },[load]);
  useEffect(()=>{setPage(1);},[query,category,status,pageSize,selected?.id]);
  useEffect(()=>{setHistoryPage(1);},[selected?.id]);
  const canWrite=organization.role!=='STAFF'&&!selected?.archivedAt;
  return <>
    <header className="page-heading"><div><h1>Warehouse Stock</h1><p>Receive stock, record stock out, and review quantities at each location.</p></div><div className="page-actions">
      <button className="icon-button" aria-label="Refresh stock" onClick={()=>{setLoading(true);void load();}}><RefreshCw size={16}/></button>
      {canWrite&&selected&&<button className="button secondary" onClick={()=>setBulkCount(true)}>Bulk Stock Count</button>}
      {canWrite&&<button className="button primary" disabled={loading||Boolean(error)||!selected||!data?.candidates.some(p=>p.unit)} onClick={()=>data&&selected&&setEditor({kind:'opening',data,warehouse:selected.id,requestId:crypto.randomUUID()})}><Plus size={16}/>Set Opening Stock</button>}
    </div></header>
    <section className="surface catalog-filters" aria-label="Stock filters"><div className="stock-warehouse-filter"><span>Warehouse</span><FilterSelect label="Stock warehouse" value={selected?.id??''} onChange={v=>{if(v===selected?.id)return;selectWarehouse(v);setMessage('');setEditor(undefined);setMovement(undefined);setTransfer(undefined);setCorrection(undefined);setRemoval(undefined);setBulkCount(false);setData(undefined);setLoading(true);}} options={[{value:'',label:'Select warehouse',disabled:true},...allWarehouses.map(w=>({value:w.id,label:w.name+' · '+w.code+(w.archivedAt?' · Archived (history only)':'')}))]}/></div><label className="search"><span className="sr-only">Search stock</span><input type="search" value={query} onChange={e=>{setQuery(e.target.value);setPage(1);}} placeholder="Search product or code"/></label><FilterSelect label="Stock category" value={category} onChange={v=>{setCategory(v);setPage(1);}} options={[{value:'',label:'All categories'},...categories.map(c=>({value:c.id,label:c.name}))]}/><FilterSelect label="Stock condition" value={status} onChange={v=>{setStatus(v);setPage(1);}} options={[{value:'ALL',label:'All stock'},{value:'LOW',label:'Below minimum'},{value:'OUT',label:'Out of stock'},{value:'AVAILABLE',label:'Available to use'},{value:'UNINITIALIZED',label:'Opening stock needed'}]}/></section>
    {archiveError&&<Notice error>{archiveError}<button className="text-button" onClick={()=>void loadArchived()}>Retry loading archived warehouses</button></Notice>}
    {selected?.archivedAt&&<Notice>This warehouse is archived. Its history is available for review. Stock changes are disabled.</Notice>}
    <Notice>{message}</Notice><Notice error>{error}</Notice>
    {!selected?<Empty title={warehouseId?'Warehouse unavailable':'No warehouses available'}><p>{warehouseId?'This warehouse may have been removed or your access may have changed. Choose another warehouse.':'Ask an Admin to create a warehouse or assign you access.'}</p></Empty>:loading?<p role="status">Loading warehouse stock…</p>:error?null:data&&<>
      {canWrite&&!data.items.length&&!data.candidates.length&&<Notice>Create a product in Inventory Catalog before entering opening stock.</Notice>}
      {canWrite&&data.candidates.some(p=>!p.unit)&&<Notice>Some products have no stock unit. An Admin must set their unit in Inventory Catalog before opening stock can be recorded.</Notice>}
      {!data.items.length?<Empty title={data.total?'No products on this page':'No matching stock'}><p>{data.total?'Choose another page or change the filters.':canWrite?'Set opening stock to add an existing product to this warehouse.':'Products assigned to this warehouse will appear here.'}</p>{!data.total&&(query||category||status!=='ALL')&&<button className="text-button" onClick={()=>{setQuery('');setCategory('');setStatus('ALL');}}>Clear filters</button>}</Empty>:
        <section className="surface table-wrap"><table className="stock-table"><thead><tr><th scope="col">Product</th><th scope="col">Unit</th><th scope="col">Physical</th><th scope="col">Reserved</th><th scope="col">Available</th><th scope="col">Minimum</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
          <tbody>{data.items.map(p=><tr key={p.productId}><td><strong>{p.name}</strong><span className="product-code">{p.code}</span></td><td>{p.unit??'Unit not set'}</td><td>{p.quantityMilli===null?'—':formatQuantity(p.quantityMilli)}</td><td>{p.quantityMilli===null?'—':formatQuantity(p.reservedMilli??0)}</td><td>{p.quantityMilli===null?'—':formatQuantity(p.availableMilli??0)}</td><td>{p.minimumMilli===null?'—':formatQuantity(p.minimumMilli)}</td><td><span className={'status-label '+(p.quantityMilli===null||p.quantityMilli<(p.minimumMilli??0)?'pending':'success')}>{p.quantityMilli===null?'Opening not set':p.quantityMilli===0?'No stock':p.quantityMilli<(p.minimumMilli??0)?'Low stock':'In stock'}</span></td><td>{p.quantityMilli!==null&&<div className="stock-actions"><button className="button secondary" aria-label={'Receive stock for '+p.name} onClick={()=>setMovement({item:p,kind:'RECEIVE',warehouse:selected.id,warehouseName:selected.name})}>Stock In</button><button className="button secondary" aria-label={'Stock out for '+p.name} disabled={(p.availableMilli??0)<=0} onClick={()=>setMovement({item:p,kind:'OUT',warehouse:selected.id,warehouseName:selected.name})}>Stock Out</button>{canWrite&&<button className="button secondary" aria-label={'Transfer '+p.name} disabled={(p.availableMilli??0)<=0||warehouses.length<2} title={warehouses.length<2?'Access to two warehouses is required':'Transfer stock'} onClick={()=>setTransfer({item:p,source:selected})}>Transfer</button>}{canWrite&&<button className="button secondary" aria-label={'Correct count for '+p.name} onClick={()=>setCorrection({item:p,warehouse:selected.id,warehouseName:selected.name})}>Correct Count</button>}{canWrite&&<button className="button secondary" disabled={(p.quantityMilli??0)!==0||(p.reservedMilli??0)!==0} title="Stock and reservations must be zero" aria-label={'Remove '+p.name+' from warehouse'} onClick={()=>setRemoval({item:p,restore:false,warehouse:selected})}>Remove</button>}{canWrite&&<button className="icon-button" aria-label={'Edit minimum for '+p.name} onClick={()=>setEditor({kind:'minimum',item:p,warehouse:selected.id})}><Pencil size={14}/></button>}</div>}{canWrite&&p.quantityMilli===null&&<button className="button secondary" aria-label={'Remove '+p.name+' from warehouse'} onClick={()=>setRemoval({item:p,restore:false,warehouse:selected})}>Remove</button>}</td></tr>)}</tbody>
        </table></section>}
      {data.total>0&&<Pagination page={page} pageSize={pageSize} total={data.total} onPage={setPage} onPageSize={v=>{setPageSize(v);setPage(1);}}/>}
      {canWrite&&data.removedItems.length>0&&<section className="surface stock-history"><header className="surface-heading"><h2>Removed Products</h2></header><div className="table-wrap"><table><thead><tr><th scope="col">Product</th><th scope="col">Removed</th><th scope="col">Action</th></tr></thead><tbody>{data.removedItems.map(p=><tr key={p.productId}><td>{p.name}<span className="product-code">{p.code}</span></td><td>{p.archivedAt?new Date(p.archivedAt).toLocaleString():'—'}</td><td><button className="button secondary" aria-label={'Restore '+p.name} onClick={()=>setRemoval({item:p,restore:true,warehouse:selected})}>Restore</button></td></tr>)}</tbody></table></div></section>}
      <section className="surface stock-history"><header className="surface-heading"><h2>Stock Movement History</h2></header>
        {!data.history.length?<p className="muted history-empty">No stock entries yet.</p>:<div className="table-wrap"><table className="stock-table"><thead><tr><th scope="col">Product at entry</th><th scope="col">Type</th><th scope="col">Quantity</th><th scope="col">Before → After</th><th scope="col">Reason & reference</th><th scope="col">Recorded by</th><th scope="col">Date</th></tr></thead>
          <tbody>{data.history.map(h=><tr key={h.id}><td>{h.productName}<span className="product-code">{h.productCode}</span></td><td><span className={'status-label '+((h.kind==='OUT'||h.kind==='TRANSFER_OUT')?'pending':'success')}>{h.kind==='OPENING'?'Opening':h.kind==='RECEIVE'?'Received':h.kind==='TRANSFER_IN'?'Transfer in':h.kind==='TRANSFER_OUT'?'Transfer out':h.kind==='CORRECTION'?'Count correction':h.kind==='PURCHASE_RECEIPT'?'Purchase receipt':'Stock out'}</span></td><td>{(h.kind==='OUT'||h.kind==='TRANSFER_OUT'||h.kind==='CORRECTION'&&h.afterMilli<h.beforeMilli)?'−':(h.kind==='RECEIVE'||h.kind==='TRANSFER_IN'||h.kind==='CORRECTION'||h.kind==='PURCHASE_RECEIPT')?'+':''}{formatQuantity(h.quantityMilli)} {h.unit}</td><td>{formatQuantity(h.beforeMilli)} → {formatQuantity(h.afterMilli)}</td><td>{h.reason}{h.reference&&<span className="product-code">{h.reference}</span>}{h.transferId&&<span className="product-code">Transfer · {h.transferId}</span>}</td><td>{h.actorName}</td><td>{new Date(h.createdAt).toLocaleString()}</td></tr>)}</tbody>
        </table></div>}
        {data.historyTotal>0&&<Pagination page={historyPage} pageSize={historyPageSize} total={data.historyTotal} onPage={setHistoryPage} onPageSize={v=>{setHistoryPageSize(v);setHistoryPage(1);}}/>}
      </section>
    </>}
    {removal&&<StockRemoval item={removal.item} restore={removal.restore} warehouseName={removal.warehouse.name} dismiss={()=>setRemoval(undefined)} save={async()=>{
      const path='/organizations/'+organization.id+'/warehouses/'+removal.warehouse.id+'/stock/'+removal.item.productId;
      await api(removal.restore?path+'/restore':path,{method:removal.restore?'POST':'DELETE',body:{assignmentRevision:removal.item.assignmentRevision,stockRevision:removal.item.revision}});
      setRemoval(undefined);setMessage(removal.restore?'Product restored to this warehouse.':'Product removed from this warehouse. History is preserved.');await load();
    }}/>}
    {bulkCount&&selected&&<BulkCount organizationId={organization.id} warehouseId={selected.id} warehouseName={selected.name} dismiss={()=>{setBulkCount(false);void load();}} refresh={()=>void load()}/>}
    {correction&&<StockCorrection item={correction.item} warehouseName={correction.warehouseName} dismiss={()=>setCorrection(undefined)} refresh={()=>{setCorrection(undefined);setLoading(true);void load();}} save={async body=>{
      await api('/organizations/'+organization.id+'/warehouses/'+correction.warehouse+'/stock/'+correction.item.productId+'/corrections',{method:'POST',body});
      setCorrection(undefined);setMessage('Stock count corrected.');await load();
    }}/>}
    {transfer&&<StockTransfer organizationId={organization.id} source={transfer.source} item={transfer.item} warehouses={warehouses} dismiss={()=>setTransfer(undefined)} refresh={()=>{setTransfer(undefined);setLoading(true);void load();}} save={async body=>{
      const result=await api<{transferId:string}>('/organizations/'+organization.id+'/warehouses/'+transfer.source.id+'/stock/'+transfer.item.productId+'/transfers',{method:'POST',body});
      setTransfer(undefined);setMessage('Stock transferred. Reference '+result.transferId);await load();
    }}/>}
    {movement&&movement.kind==='OUT'&&<StockMovement item={movement.item} kind={movement.kind} warehouseName={movement.warehouseName} dismiss={()=>setMovement(undefined)} refresh={()=>{setMovement(undefined);setLoading(true);void load();}} save={async body=>{
      await api('/organizations/'+organization.id+'/warehouses/'+movement.warehouse+'/stock/'+movement.item.productId+'/movements',{method:'POST',body});
      setMovement(undefined);setMessage(movement.kind==='RECEIVE'?'Stock received.':'Stock out recorded.');await load();
    }}/>}
    {movement?.kind==='RECEIVE'&&<StockIn organization={organization} warehouseId={movement.warehouse} warehouseName={movement.warehouseName} item={movement.item} dismiss={()=>setMovement(undefined)} refresh={()=>{setMovement(undefined);setMessage('Stock refreshed. Review history for the saved arrival.');void load();}} openOrders={openOrders} save={async body=>{
      await api('/organizations/'+organization.id+'/warehouses/'+movement.warehouse+'/stock/'+movement.item.productId+'/movements',{method:'POST',body});
      setMovement(undefined);setMessage('Stock in recorded.');await load();
    }}/>}
    {editor&&<StockEditor key={editor.kind==='opening'?editor.requestId:editor.item.productId} editor={editor} dismiss={()=>setEditor(undefined)} save={async body=>{
      const path='/organizations/'+organization.id+'/warehouses/'+editor.warehouse;
      await api(editor.kind==='opening'?path+'/opening-stock':path+'/stock/'+editor.item.productId+'/minimum',{method:editor.kind==='opening'?'POST':'PATCH',body});
      setEditor(undefined);setMessage(editor.kind==='opening'?'Opening stock recorded.':'Minimum level updated.');await load();
    }}/>}
  </>;
}
type Editor={kind:'opening';data:StockDetails;warehouse:string;requestId:string}|{kind:'minimum';item:WarehouseStock;warehouse:string};
function StockEditor({editor,dismiss,save}:{editor:Editor;dismiss:()=>void;save:(body:Record<string,unknown>)=>Promise<void>}) {
  const [productId,setProductId]=useState(''),[quantity,setQuantity]=useState(''),[minimum,setMinimum]=useState(editor.kind==='minimum'?String((editor.item.minimumMilli??0)/1000):'0');
  const [review,setReview]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const product=editor.kind==='opening'?editor.data.candidates.find(p=>p.id===productId):undefined;
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();setError('');
    const minimumMilli=parseQuantity(minimum),quantityMilli=parseQuantity(quantity);
    if(minimumMilli===undefined||(editor.kind==='opening'&&quantityMilli===undefined)){setError('Enter a number from 0 to 999,999,999.999 with up to three decimal places.');return;}
    if(editor.kind==='opening'&&(!product||!product.unit)){setError('Select a product with a stock unit.');return;}
    if(editor.kind==='opening'&&!review){setReview(true);return;}
    setBusy(true);
    try{await save(editor.kind==='opening'?{productId,productRevision:product!.revision,quantityMilli,minimumMilli,requestId:editor.requestId}:{minimumMilli,revision:editor.item.revision});}
    catch(e){setError(errorMessage(e));}finally{setBusy(false);}
  }
  return <Dialog title={editor.kind==='opening'?'Set Opening Stock':'Edit Minimum Level'} busy={busy} dismiss={dismiss}>
    <form className="fields" onSubmit={submit}><Notice error>{error}</Notice>
      {editor.kind==='opening'?<>
        <div className="form-select-field"><span>Product</span><FilterSelect label="Opening stock product" value={productId} disabled={busy||review} onChange={setProductId} options={[{value:'',label:'Choose a product',disabled:true},...editor.data.candidates.map(p=>({value:p.id,label:p.name+' · '+p.code+' · '+(p.unit??'Unit not set'),disabled:!p.unit}))]}/></div>
        <label>Opening quantity{product?.unit?' ('+product.unit+')':''}<input name="quantity" required inputMode="decimal" value={quantity} readOnly={review||busy} onChange={e=>setQuantity(e.target.value)} placeholder="e.g., 20"/></label>
      </>:<p><strong>{editor.item.name}</strong> · {editor.item.unit}</p>}
      <label>Minimum stock level<input name="minimum" required inputMode="decimal" value={minimum} readOnly={review||busy} onChange={e=>setMinimum(e.target.value)}/><small>Low stock appears when the physical quantity is below this level.</small></label>
      {editor.kind==='opening'&&<p className="muted">{review?'Confirm this starting count. It will be saved once with your name and the time. It cannot be entered again for this product in this warehouse.':'Enter the count physically present in this warehouse. Zero is allowed. Use up to three decimal places. Review the count before saving.'}</p>}
      <div className="dialog-actions"><button className="button secondary" type="button" disabled={busy} onClick={review?()=>setReview(false):dismiss}>{review?'Back':'Cancel'}</button><button className="button primary" disabled={busy}>{busy?'Saving…':editor.kind==='minimum'?'Save Minimum':review?'Confirm Opening Stock':'Review Opening Stock'}</button></div>
    </form>
  </Dialog>;
}
