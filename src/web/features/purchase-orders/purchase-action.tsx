import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { PurchaseOrder, ReceiptPreviewLine } from '../../../shared/types.ts';
import { api, errorMessage } from '../../api.ts';
import { Dialog, Notice } from '../../components/common.tsx';
import { formatQuantity } from '../../../shared/quantities.ts';

export function PurchaseAction({base,value,kind,dismiss,refreshOrders,openStock,save}:{base:string;value:PurchaseOrder;kind:'confirm'|'receive';dismiss:()=>void;refreshOrders:()=>void;openStock:()=>void;save:(body:Record<string,unknown>)=>Promise<void>}) {
  const [preview,setPreview]=useState<ReceiptPreviewLine[]>(),[loading,setLoading]=useState(kind==='receive'),[error,setError]=useState(''),[busy,setBusy]=useState(false),[refresh,setRefresh]=useState(0);
  const submitted=useRef(false);
  const formId=useId();
  useEffect(()=>{
    if(kind!=='receive')return;const c=new AbortController();setLoading(true);setError('');setPreview(undefined);
    api<ReceiptPreviewLine[]>(base+'/'+value.id+'/receipt-preview',{signal:c.signal}).then(rows=>{if(!c.signal.aborted)setPreview(rows);}).catch(e=>{if(!c.signal.aborted)setError(errorMessage(e));}).finally(()=>{if(!c.signal.aborted)setLoading(false);});return()=>c.abort();
  },[base,value.id,kind,refresh]);
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(submitted.current)return;submitted.current=true;setBusy(true);setError('');
    try{await save({revision:value.revision,...(kind==='receive'?{stockRevisions:preview?.map(l=>({productId:l.productId,revision:l.revision}))}:{})});}
    catch(e){setError(errorMessage(e));if(kind==='receive')setPreview(undefined);}
    finally{submitted.current=false;setBusy(false);}
  }
  return <Dialog wide title={kind==='confirm'?'Confirm Purchase Order':'Receive Purchase Order'} busy={busy} dismiss={dismiss} footer={<div className="page-actions"><button type="button" className="button secondary" disabled={busy} onClick={dismiss}>Go Back</button><button type="submit" form={formId} className="button primary" disabled={busy||loading||kind==='receive'&&!preview}>{busy?'Saving…':kind==='confirm'?'Confirm Order':'Confirm Receipt'}</button></div>}><form id={formId} className="fields" onSubmit={submit}>
    <p><strong>{value.orderNumber}</strong> · {value.supplierName}<span className="product-code">{value.warehouseName}</span></p>
    <Notice error>{error}</Notice>
    {kind==='confirm'?<>
      <p className="muted">Confirming locks this draft and its items. It does not add stock. Receive the complete order only when all goods arrive. You can cancel a confirmed order before receipt.</p>
      <div className="table-wrap"><table className="order-lines"><thead><tr><th scope="col">Product</th><th scope="col">Quantity</th></tr></thead><tbody>{value.lines.map(l=><tr key={l.productId}><td data-label="Product">{l.productName}</td><td data-label="Quantity">{formatQuantity(l.quantityMilli)} {l.unit}</td></tr>)}</tbody></table></div>
    </>:<>
      {loading&&<p role="status">Checking every product and warehouse count…</p>}
      {preview&&<><div className="table-wrap"><table className="order-lines"><thead><tr><th scope="col">Product</th><th scope="col">Receiving</th><th scope="col">Before → After</th></tr></thead><tbody>{preview.map(l=><tr key={l.productId}><td>{l.productName}<span className="product-code">{l.productCode}</span></td><td>{formatQuantity(l.quantityMilli)} {l.unit}</td><td data-label="Before → After">{formatQuantity(l.beforeMilli)} → {formatQuantity(l.afterMilli)}</td></tr>)}</tbody></table></div>
      <p className="muted">All lines will be received together and added to stock once. This action cannot be repeated or cancelled after receipt.</p>
      <label className="checkbox"><input type="checkbox" name="receiptChecked" required disabled={busy}/>I have checked that all listed goods arrived at this warehouse.</label></>}
      {error&&<div className="page-actions"><button type="button" className="text-button" disabled={busy||loading} onClick={()=>setRefresh(v=>v+1)}>Refresh Receipt Preview</button><button type="button" className="text-button" onClick={openStock}>Open Warehouse Stock</button></div>}
    </>}
    {error&&<button type="button" className="text-button" onClick={refreshOrders}>Close and Refresh Orders</button>}
  </form></Dialog>;
}
