import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import type { MasterChoice as Category } from '../../../shared/types.ts';
import { api, errorMessage } from '../../api.ts';
import { Dialog, Empty, Notice } from '../../components/common.tsx';

export function Categories({organizationId,kind='categories'}:{organizationId:string;kind?:'categories'|'suppliers'|'units'|'customers'}) {
  const label=kind==='categories'?'Category':kind==='suppliers'?'Supplier':kind==='customers'?'Customer':'Unit';
  const title=kind==='categories'?'Product Categories':kind==='suppliers'?'Suppliers':kind==='customers'?'Customers':'Product Units';
  const base='/organizations/'+organizationId+'/'+kind;
  const [items,setItems]=useState<Category[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[message,setMessage]=useState('');
  const [editor,setEditor]=useState<{value?:Category}>();
  const [deleting,setDeleting]=useState<Category>();
  const load=useCallback(async(signal?:AbortSignal)=>{
    setError('');
    try{const values=await api<Category[]>(base,{signal});if(!signal?.aborted)setItems(values);}
    catch(e){if(!signal?.aborted){setItems([]);setError(errorMessage(e));}}
    finally{if(!signal?.aborted)setLoading(false);}
  },[base]);
  useEffect(()=>{const controller=new AbortController();void load(controller.signal);return()=>controller.abort();},[load]);
  return <>
    <header className="page-heading"><div><h1>{title}</h1><p>{kind==='customers'?'Manage customers for upcoming sales orders.':'Manage the choices available in product forms.'}</p></div><div className="page-actions">
      <button className="icon-button" aria-label={'Refresh '+title} onClick={()=>{setLoading(true);void load();}}><RefreshCw size={16}/></button>
      <button className="button primary" onClick={()=>setEditor({})}><Plus size={16}/>New {label}</button></div></header>
    <Notice>{message}</Notice><Notice error>{error}</Notice>
    {loading?<p role="status">Loading {title.toLowerCase()}…</p>:error?null:!items.length?<Empty title={'No '+title.toLowerCase()+' yet'}><p>Add a {label.toLowerCase()} {kind==='customers'?'before creating sales orders.':'before creating products.'}</p></Empty>:
      <section className="surface table-wrap"><table><thead><tr><th scope="col">{label}</th>{(kind==='suppliers'||kind==='customers')&&<th scope="col">Contact details</th>}{kind!=='customers'&&<th scope="col">Products</th>}<th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
        <tbody>{items.map(c=><tr key={c.id}><td>{c.name}</td>{(kind==='suppliers'||kind==='customers')&&<td>{c.details||'—'}</td>}{kind!=='customers'&&<td>{c.productCount}</td>}<td><span className={'status-label '+(c.active?'success':'pending')}>{c.active?'Active':'Inactive'}</span></td><td><div className="master-actions"><button className="icon-button" aria-label={'Edit '+label.toLowerCase()+' '+c.name} onClick={()=>setEditor({value:c})}><Pencil size={14}/></button><button className="icon-button danger-text" aria-label={'Delete '+label.toLowerCase()+' '+c.name} title={c.canDelete?'Delete unused '+label.toLowerCase():'Used by products or orders. Deactivate it instead.'} disabled={!c.canDelete} onClick={()=>setDeleting(c)}><Trash2 size={14}/></button></div></td></tr>)}</tbody>
      </table></section>}
    {deleting&&<DeleteMaster label={label} value={deleting} dismiss={()=>setDeleting(undefined)} save={async()=>{
      await api(base+'/'+deleting.id,{method:'DELETE',body:{revision:deleting.revision}});
      setDeleting(undefined);setMessage(label+' permanently deleted.');await load();
    }}/>}
    {editor&&<CategoryEditor label={label} supplier={kind==='suppliers'||kind==='customers'} value={editor.value} dismiss={()=>setEditor(undefined)} save={async(name,active,details)=>{
      await api(editor.value?base+'/'+editor.value.id:base,{method:editor.value?'PATCH':'POST',body:editor.value?{name,active,details,revision:editor.value.revision}:{name,details}});
      setEditor(undefined);setMessage(label+' saved.');await load();
    }}/>}
  </>;
}
function DeleteMaster({label,value,dismiss,save}:{label:string;value:Category;dismiss:()=>void;save:()=>Promise<void>}){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  return <Dialog title={'Delete '+label} busy={busy} dismiss={dismiss}><Notice error>{error}</Notice>
    <p>Delete <strong>{value.name}</strong> permanently?</p>
    <p className="muted">This entry is not used by products or orders. You cannot undo deletion. If you only want to hide it from new selections, edit it and turn off “Available for new selections”.</p>
    <div className="dialog-actions"><button type="button" className="button secondary" disabled={busy} onClick={dismiss}>Cancel</button><button type="button" className="button danger" disabled={busy} onClick={async()=>{setBusy(true);setError('');try{await save();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}}>{busy?'Deleting…':'Delete '+label}</button></div>
  </Dialog>;
}
function CategoryEditor({value,label,supplier,dismiss,save}:{label:string;supplier:boolean;value?:Category;dismiss:()=>void;save:(name:string,active:boolean,details:string)=>Promise<void>}) {
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();const data=new FormData(e.currentTarget);setBusy(true);setError('');
    try{await save(String(data.get('name')??''),value?data.get('active')==='on':true,String(data.get('details')??''));}
    catch(e){setError(errorMessage(e));}finally{setBusy(false);}
  }
  return <Dialog title={(value?'Edit ':'Create New ')+label} busy={busy} dismiss={dismiss}><form className="fields" onSubmit={submit}>
    <Notice error>{error}</Notice><label>{label} name<input name="name" required maxLength={supplier?300:80} defaultValue={value?.name} placeholder={supplier?(label==='Customer'?'e.g., Acme Retail':'e.g., Acme Supplies'):label==='Unit'?'e.g., Piece (pc)':'e.g., Electronics'}/></label>
    {supplier&&<label>Contact details (optional)<input name="details" maxLength={300} defaultValue={value?.details} placeholder="Contact person, email or phone"/></label>}
    {label==='Unit'&&<p className="muted">Use a clear name such as Piece, Box or kg. Each product uses one stock unit. Unit conversions are not supported. Rename only to correct a label. Create a separate unit when its meaning changes.</p>}
    {value&&<><label className="checkbox"><input name="active" type="checkbox" defaultChecked={value.active}/>Available for new selections</label><p className="muted">{label==='Customer'?'Inactive customers cannot be selected for new sales orders. Reactivate them here when needed.':'Renaming updates the name shown on linked products. Inactive choices stay on existing products and can be reactivated here.'}</p></>}
    <div className="dialog-actions"><button type="button" className="button secondary" disabled={busy} onClick={dismiss}>Cancel</button><button className="button primary" disabled={busy}>{busy?'Saving…':'Save '+label}</button></div>
  </form></Dialog>;
}
