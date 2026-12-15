import { useRef, useState, type FormEvent } from 'react';
import type { WarehouseStock } from '../../../shared/types.ts';
import { formatQuantity, maxQuantityMilli, parseQuantity } from '../../../shared/quantities.ts';
import { errorMessage, RequestError } from '../../api.ts';
import { Dialog, Notice } from '../../components/common.tsx';

export function StockMovement({item,kind,warehouseName,source,dismiss,refresh,save}:{source?:'CUSTOMER_RETURN'|'OTHER';item:WarehouseStock;kind:'RECEIVE'|'OUT';warehouseName:string;dismiss:()=>void;refresh:()=>void;save:(body:Record<string,unknown>)=>Promise<void>}) {
  const [quantity,setQuantity]=useState(''),[reason,setReason]=useState(''),[reference,setReference]=useState('');
  const [review,setReview]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[conflict,setConflict]=useState(false);
  const requestId=useRef(crypto.randomUUID()),submitted=useRef(false);
  const milli=parseQuantity(quantity);
  const after=(item.quantityMilli??0)+(kind==='RECEIVE'?milli??0:-(milli??0));
  const label=kind==='RECEIVE'?(source==='CUSTOMER_RETURN'?'Customer Return':'Other Arrival'):'Stock Out';
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(submitted.current)return;setError('');
    if(milli===undefined||milli<=0){setError('Enter a quantity greater than zero, with up to three decimal places.');return;}
    if(!reason.trim()){setError('Enter a reason for this movement.');return;}
    if(kind==='OUT'&&milli>(item.availableMilli??0)){setError('The quantity exceeds the available stock.');return;}
    if(after>maxQuantityMilli){setError('The resulting stock exceeds 999,999,999.999.');return;}
    if(!review){setReview(true);return;}
    submitted.current=true;setBusy(true);
    try{await save({kind,...(kind==='RECEIVE'?{source}:{}),quantityMilli:milli,reason:reason.trim(),reference:reference.trim(),revision:item.revision,requestId:requestId.current});}
    catch(e){setError(errorMessage(e));setConflict(e instanceof RequestError&&[403,404,409].includes(e.status));}
    finally{submitted.current=false;setBusy(false);}
  }
  function back(){setReview(false);setError('');}
  return <Dialog title={label} busy={busy} dismiss={dismiss}><form className="fields" onSubmit={submit}>
    <p><strong>{item.name}</strong><span className="product-code">{item.code} · {warehouseName} · {item.unit}</span></p>
    <Notice error>{error}</Notice>
    {conflict?<><p className="muted">Refresh the stock before trying again. Your previous details will not be submitted automatically.</p><button type="button" className="button secondary" onClick={refresh}>Close and Refresh Stock</button></>:<>
      <label>Quantity ({item.unit})<input name="movementQuantity" inputMode="decimal" required value={quantity} readOnly={review||busy} onChange={e=>setQuantity(e.target.value)} placeholder="e.g., 5"/></label>
      <label>Reason<input name="movementReason" required maxLength={300} value={reason} readOnly={review||busy} onChange={e=>setReason(e.target.value)} placeholder={kind==='RECEIVE'?'Describe why these goods came back or arrived':'e.g., Items sent for internal use'}/></label>
      <label>Reference (optional)<input name="movementReference" maxLength={100} value={reference} readOnly={review||busy} onChange={e=>setReference(e.target.value)} placeholder="Delivery note or other reference"/></label>
      {kind==='RECEIVE'&&<label className="checkbox"><input name="manualArrivalChecked" type="checkbox" required disabled={busy||review}/>This arrival is not a purchase-order delivery.</label>}
      <div className="movement-preview" aria-live="polite"><div><small>Physical stock now</small><strong>{formatQuantity(item.quantityMilli??0)} {item.unit}</strong></div><div><small>{review?'Physical stock after confirmation':'Available to take out'}</small><strong>{formatQuantity(review?after:item.availableMilli??0)} {item.unit}</strong></div></div>
      <p className="muted">{review?'Confirm this movement. The quantity, reason, person, and time will be saved in history.':kind==='RECEIVE'?'Record an arrival that is not being received through a purchase order. For an existing purchase order, use Receive Order in Purchase Orders instead, so its status and linked history update together.':'Record a real departure of goods. Review the new count before confirming. Use Correct Count for differences found during a physical stock check.'}</p>
      <div className="dialog-actions"><button type="button" className="button secondary" disabled={busy} onClick={review?back:dismiss}>{review?'Back':'Cancel'}</button><button className="button primary" disabled={busy}>{busy?'Saving…':review?'Confirm '+label:'Review '+label}</button></div>
    </>}
  </form></Dialog>;
}
