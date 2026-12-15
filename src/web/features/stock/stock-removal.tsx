import { useRef, useState, type FormEvent } from 'react';
import type { WarehouseStock } from '../../../shared/types.ts';
import { Dialog, Notice } from '../../components/common.tsx';
import { errorMessage } from '../../api.ts';

export function StockRemoval({item,restore,warehouseName,dismiss,save}:{item:WarehouseStock;restore:boolean;warehouseName:string;dismiss:()=>void;save:()=>Promise<void>}) {
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const submitted=useRef(false);
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(submitted.current)return;submitted.current=true;setBusy(true);setError('');
    try{await save();}catch(e){setError(errorMessage(e));}finally{submitted.current=false;setBusy(false);}
  }
  return <Dialog title={restore?'Restore Product to Warehouse':'Remove Product from Warehouse'} busy={busy} dismiss={dismiss}><form className="fields" onSubmit={submit}>
    <Notice error>{error}</Notice><p><strong>{item.name}</strong> · {warehouseName}</p>
    <p className="muted">{restore?'Restore this product to active use in this warehouse. Its previous opening count and history stay unchanged.':'Remove this product from active use in this warehouse only. Its stock and reservations must be zero. The shared catalog product and all history will be kept. You can restore it from Removed Products.'}</p>
    <div className="dialog-actions"><button type="button" className="button secondary" disabled={busy} onClick={dismiss}>Cancel</button><button className={'button '+(restore?'primary':'danger')} disabled={busy}>{busy?'Saving…':restore?'Restore Product':'Remove Product'}</button></div>
  </form></Dialog>;
}
