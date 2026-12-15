import { useRef, useState, type FormEvent } from 'react';
import type { WarehouseStock } from '../../../shared/types.ts';
import { formatQuantity, parseQuantity } from '../../../shared/quantities.ts';
import { errorMessage, RequestError } from '../../api.ts';
import { Dialog, Notice } from '../../components/common.tsx';

export function StockCorrection({item,warehouseName,dismiss,refresh,save}:{item:WarehouseStock;warehouseName:string;dismiss:()=>void;refresh:()=>void;save:(body:Record<string,unknown>)=>Promise<void>}) {
  const [count,setCount]=useState(''),[reason,setReason]=useState(''),[reference,setReference]=useState('');
  const [review,setReview]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[conflict,setConflict]=useState(false);
  const requestId=useRef(crypto.randomUUID()),submitted=useRef(false);
  const counted=parseQuantity(count),difference=(counted??0)-(item.quantityMilli??0);
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(submitted.current)return;setError('');
    if(counted===undefined){setError('Enter the actual count from 0 to 999,999,999.999 with up to three decimal places.');return;}
    if(counted<(item.reservedMilli??0)){setError('The actual count cannot be below the reserved quantity. Review reservations first.');return;}
    if(counted===item.quantityMilli){setError('The count already matches. No correction is needed.');return;}
    if(!reason.trim()){setError('Explain why the stock count needs correcting.');return;}
    if(!review){setReview(true);return;}
    submitted.current=true;setBusy(true);
    try{await save({countedMilli:counted,reason:reason.trim(),reference:reference.trim(),revision:item.revision,requestId:requestId.current});}
    catch(e){setError(errorMessage(e));setConflict(e instanceof RequestError&&[403,404,409].includes(e.status));}
    finally{submitted.current=false;setBusy(false);}
  }
  return <Dialog title="Correct Stock Count" busy={busy} dismiss={dismiss}><form className="fields" onSubmit={submit}>
    <p><strong>{item.name}</strong><span className="product-code">{item.code} · {warehouseName} · {item.unit}</span></p>
    <Notice error>{error}</Notice>
    {conflict?<><p className="muted">Refresh the stock and check the physical count again before submitting another correction.</p><button type="button" className="button secondary" onClick={refresh}>Close and Refresh Stock</button></>:<>
      <label>Actual physical count ({item.unit})<input name="countedQuantity" required inputMode="decimal" value={count} readOnly={review||busy} onChange={e=>setCount(e.target.value)} placeholder="Count the items in this warehouse"/></label>
      <label>Reason for correction<input name="correctionReason" required maxLength={300} value={reason} readOnly={review||busy} onChange={e=>setReason(e.target.value)} placeholder="e.g., Difference found during physical count"/></label>
      <label>Reference (optional)<input name="correctionReference" maxLength={100} value={reference} readOnly={review||busy} onChange={e=>setReference(e.target.value)} placeholder="Stock-check sheet or other reference"/></label>
      <div className="movement-preview" aria-live="polite"><div><small>Recorded physical count</small><strong>{formatQuantity(item.quantityMilli??0)} {item.unit}</strong></div><div><small>Reserved quantity</small><strong>{formatQuantity(item.reservedMilli??0)} {item.unit}</strong></div>
        {review&&<><div><small>Actual physical count</small><strong>{formatQuantity(counted!)} {item.unit}</strong></div><div><small>Difference</small><strong>{difference>0?'+':'−'}{formatQuantity(Math.abs(difference))} {item.unit}</strong></div></>}
      </div>
      <p className="muted">{review?'Confirmation replaces the recorded physical count with the actual count above. The previous count, difference, reason, person, and time stay in history.':'Enter the total physically counted here, not the amount to add or subtract. Use Receive or Stock Out for goods arriving or leaving.'}</p>
      <div className="dialog-actions"><button type="button" className="button secondary" disabled={busy} onClick={review?()=>{setReview(false);setError('');}:dismiss}>{review?'Back':'Cancel'}</button><button className="button primary" disabled={busy}>{busy?'Saving…':review?'Confirm Count Correction':'Review Count Correction'}</button></div>
    </>}
  </form></Dialog>;
}
