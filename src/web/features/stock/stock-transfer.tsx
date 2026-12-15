import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { StockDetails, Warehouse, WarehouseStock } from '../../../shared/types.ts';
import { formatQuantity, maxQuantityMilli, parseQuantity } from '../../../shared/quantities.ts';
import { api, errorMessage, RequestError } from '../../api.ts';
import { Dialog, Notice } from '../../components/common.tsx';
import { FilterSelect } from '../../components/filter-select.tsx';

export function StockTransfer({organizationId,source,item,warehouses,dismiss,refresh,save}:{organizationId:string;source:Warehouse;item:WarehouseStock;warehouses:Warehouse[];dismiss:()=>void;refresh:()=>void;save:(body:Record<string,unknown>)=>Promise<void>}) {
  const [destinationId,setDestinationId]=useState(''),[destinationStock,setDestinationStock]=useState<StockDetails>();
  const [loading,setLoading]=useState(false),[loadError,setLoadError]=useState('');
  const [quantity,setQuantity]=useState(''),[reason,setReason]=useState(''),[reference,setReference]=useState('');
  const [startingChoice,setStartingChoice]=useState(''),[startingCount,setStartingCount]=useState(''),[minimum,setMinimum]=useState('0');
  const [review,setReview]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[conflict,setConflict]=useState(false);
  const requestId=useRef(crypto.randomUUID()),submitted=useRef(false);
  useEffect(()=>{
    setDestinationStock(undefined);setLoadError('');setStartingChoice('');setStartingCount('');setMinimum('0');setReview(false);
    if(!destinationId){setLoading(false);return;}
    const controller=new AbortController();setLoading(true);
    api<StockDetails>('/organizations/'+organizationId+'/warehouses/'+destinationId+'/stock',{signal:controller.signal})
      .then(data=>{if(!controller.signal.aborted)setDestinationStock(data);})
      .catch(e=>{if(!controller.signal.aborted)setLoadError(errorMessage(e));})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return()=>controller.abort();
  },[destinationId,organizationId]);
  const destination=warehouses.find(w=>w.id===destinationId);
  const target=destinationStock?.items.find(p=>p.productId===item.productId);
  const existing=target?.quantityMilli!=null;
  const removed=destinationStock?.removedItems.some(p=>p.productId===item.productId);
  const starting=startingChoice==='ZERO'?0:startingChoice==='COUNT'?parseQuantity(startingCount):undefined;
  const min=parseQuantity(minimum);
  const ready=Boolean(destinationStock&&!removed&&(existing||starting!==undefined&&min!==undefined));
  const milli=parseQuantity(quantity);
  const sourceAfter=(item.quantityMilli??0)-(milli??0),destinationAfter=(existing?target!.quantityMilli!:starting??0)+(milli??0);
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(submitted.current)return;setError('');
    if(!destination||destination.id===source.id||!ready){setError('Choose a different warehouse with opening stock set for this product.');return;}
    if(milli===undefined||milli<=0){setError('Enter a positive quantity with up to three decimal places.');return;}
    if(milli>(item.availableMilli??0)){setError('The quantity exceeds the available stock in the source warehouse.');return;}
    if(destinationAfter>maxQuantityMilli){setError('The destination quantity would exceed 999,999,999.999.');return;}
    if(!reason.trim()){setError('Enter the reason for this transfer.');return;}
    if(!review){setReview(true);return;}
    submitted.current=true;setBusy(true);
    try{await save({destinationId,quantityMilli:milli,sourceRevision:item.revision,destinationRevision:existing?target!.revision:null,...(!existing?{destinationOpening:{quantityMilli:starting,minimumMilli:min,assignmentRevision:target?.assignmentRevision??null}}:{}),reason:reason.trim(),reference:reference.trim(),requestId:requestId.current});}
    catch(e){setError(errorMessage(e));setConflict(e instanceof RequestError&&[403,404,409].includes(e.status));}
    finally{submitted.current=false;setBusy(false);}
  }
  return <Dialog title="Transfer Stock" busy={busy} dismiss={dismiss}><form className="fields" onSubmit={submit}>
    <p><strong>{item.name}</strong><span className="product-code">{item.code} · {item.unit}</span></p>
    <Notice error>{error||loadError}</Notice>
    {conflict?<><p className="muted">Refresh the source count, then reopen the transfer to review both warehouses again.</p><button type="button" className="button secondary" onClick={refresh}>Close and Refresh Stock</button></>:<>
      <label>Source warehouse<input value={source.name} readOnly/><small>{formatQuantity(item.availableMilli??0)} {item.unit} available to transfer.</small></label>
      <div className="form-select-field"><span>Destination warehouse</span><FilterSelect label="Destination warehouse" value={destinationId} disabled={busy||review} onChange={selected=>{setDestinationId(selected);setError('');}} options={[{value:'',label:'Choose a destination',disabled:true},...warehouses.filter(w=>w.id!==source.id).map(w=>({value:w.id,label:w.name+' · '+w.code}))]}/></div>
      {loading&&<p role="status" className="muted">Checking destination stock…</p>}
      {removed&&<Notice>This product was removed from the destination warehouse. Restore it in Warehouse Stock before transferring.</Notice>}
      {destinationStock&&!existing&&!removed&&<section className="order-section">
        <h3>Confirm destination starting count</h3><p className="muted">Does {destination?.name} already have this product? Count only goods present before this transfer.</p>
        <div className="form-select-field"><span>Starting stock</span><FilterSelect label="Destination starting stock" value={startingChoice} disabled={busy||review} onChange={setStartingChoice} options={[{value:'',label:'Choose the starting situation',disabled:true},{value:'ZERO',label:'No goods present — starting count is 0'},{value:'COUNT',label:'Goods already present — enter the actual count'}]}/></div>
        {startingChoice==='COUNT'&&<label>Actual starting count ({item.unit})<input name="destinationStartingCount" required inputMode="decimal" value={startingCount} readOnly={busy||review} onChange={e=>setStartingCount(e.target.value)}/></label>}
        <label>Destination minimum stock level<input name="destinationMinimum" required inputMode="decimal" value={minimum} readOnly={busy||review} onChange={e=>setMinimum(e.target.value)}/></label>
        <small>The opening entry and transfer save together only after confirmation. Closing or cancelling saves neither.</small>
      </section>}
      <label>Quantity ({item.unit})<input name="transferQuantity" required inputMode="decimal" value={quantity} readOnly={busy||review} onChange={e=>setQuantity(e.target.value)} placeholder="e.g., 8"/></label>
      <label>Reason<input name="transferReason" required maxLength={300} value={reason} readOnly={busy||review} onChange={e=>setReason(e.target.value)} placeholder="e.g., Restock the dispatch warehouse"/></label>
      <label>Reference (optional)<input name="transferReference" maxLength={100} value={reference} readOnly={busy||review} onChange={e=>setReference(e.target.value)} placeholder="Internal transfer note"/></label>
      {ready&&<div className="movement-preview" aria-live="polite"><div><small>Source · {source.name}</small><strong>{formatQuantity(item.quantityMilli??0)} {review?'→ '+formatQuantity(sourceAfter):''} {item.unit}</strong></div><div><small>Destination · {destination?.name}</small><strong>{formatQuantity(existing?target!.quantityMilli!:starting??0)} {review?'→ '+formatQuantity(destinationAfter):''} {item.unit}</strong></div></div>}
      <p className="muted">{review?'Confirm both changes together. A new destination opening entry will also be saved if one is needed. This completes the transfer immediately and records one shared reference in both histories.':'Both warehouses use this product’s stock unit. Reserved units stay in the source. Review both counts before confirming.'}</p>
      <div className="dialog-actions"><button type="button" className="button secondary" disabled={busy} onClick={review?()=>setReview(false):dismiss}>{review?'Back':'Cancel'}</button><button className="button primary" disabled={busy||loading||!ready||Boolean(loadError)}>{busy?'Saving…':review?'Confirm Transfer':'Review Transfer'}</button></div>
    </>}
  </form></Dialog>;
}
