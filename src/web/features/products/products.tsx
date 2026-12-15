import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Pencil, Plus, RefreshCw, Search } from 'lucide-react';
import type { Category, Organization, Product, ProductPage, Warehouse } from '../../../shared/types.ts';
import { api, errorMessage } from '../../api.ts';
import { Dialog, Empty, Notice } from '../../components/common.tsx';
import { Pagination } from '../../components/pagination.tsx';
import { FilterSelect } from '../../components/filter-select.tsx';

export function Products({ organization, warehouses, manageCategories }: { manageCategories:(kind:'categories'|'suppliers'|'units')=>void; organization: Organization; warehouses: Warehouse[] }) {
  const base='/organizations/'+organization.id+'/products';
  const [suppliers,setSuppliers]=useState<Category[]>([]);
  const [units,setUnits]=useState<Category[]>([]);
  const [categories,setCategories]=useState<Category[]>([]);
  const [items,setItems]=useState<Product[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [query,setQuery]=useState('');
  const [category,setCategory]=useState('');
  const [supplier,setSupplier]=useState('');const [unit,setUnit]=useState('');const [page,setPage]=useState(1);const [pageSize,setPageSize]=useState(25);const [total,setTotal]=useState(0);
  const [editor,setEditor]=useState<{value?:Product;requestId:string}>();
  const load=useCallback(async(signal?:AbortSignal)=>{
    setError('');setLoading(true);
    try {const params=new URLSearchParams({page:String(page),pageSize:String(pageSize),q:query.trim()});if(category)params.set('categoryId',category);if(supplier)params.set('supplierId',supplier);if(unit)params.set('unitId',unit);const [products,choices,supplierChoices,unitChoices]=await Promise.all([api<ProductPage>(base+'?'+params,{signal}),api<Category[]>(base.replace(/products$/, 'categories'),{signal}),api<Category[]>(base.replace(/products$/, 'suppliers'),{signal}),api<Category[]>(base.replace(/products$/, 'units'),{signal})]);if(!signal?.aborted){setItems(products.items);setTotal(products.total);setCategories(choices);setSuppliers(supplierChoices);setUnits(unitChoices);}}
    catch(e){if(!signal?.aborted){setItems([]);setError(errorMessage(e));}}
    finally{if(!signal?.aborted)setLoading(false);}
  },[base,page,pageSize,query,category,supplier,unit]);
  useEffect(()=>{
    const controller=new AbortController();
    void load(controller.signal);
    const refresh=()=>void load(controller.signal);
    window.addEventListener('focus',refresh);
    return()=>{controller.abort();window.removeEventListener('focus',refresh);};
  },[load]);
  useEffect(()=>{setPage(1);},[query,category,supplier,unit,pageSize]);
  return <>
    <header className="page-heading"><div><h1>Inventory Catalog</h1><p>Manage shared product details across your warehouses.</p></div>
      <div className="page-actions"><button className="icon-button" title="Refresh products" aria-label="Refresh products" onClick={()=>{setLoading(true);void load();}}><RefreshCw size={16}/></button>
        {organization.role!=='STAFF'&&<button className="button primary" disabled={loading||Boolean(error)||![categories,suppliers,units].every(list=>list.some(c=>c.active))||organization.role==='MANAGER'&&!warehouses.length} onClick={()=>setEditor({requestId:crypto.randomUUID()})}><Plus size={16}/>New Product</button>}
      </div>
    </header>
    {!loading&&!error&&([{kind:'categories',label:'categories',items:categories},{kind:'suppliers',label:'suppliers',items:suppliers},{kind:'units',label:'product units',items:units}] as const).filter(master=>!master.items.some(c=>c.active)).map(master=><Notice key={master.kind}>{organization.role==='ADMIN'?<>Add or reactivate {master.label} before creating products. <button className="text-button" onClick={()=>manageCategories(master.kind)}>Manage {master.label}</button></>:'Ask an Admin to add or activate '+master.label+'.'}</Notice>)}
    <Notice>{message}</Notice><Notice error>{error}</Notice>
    <section className="surface catalog-filters" aria-label="Product filters">
      <label className="search"><Search size={16}/><span className="sr-only">Search products</span><input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search product, code or supplier"/></label>
      <FilterSelect label="Category" value={category} onChange={v=>{setCategory(v);setPage(1);}} options={[{value:'',label:'All categories'},...categories.map(c=>({value:c.id,label:c.name+(!c.active?' (inactive)':'')}))]}/>
      <FilterSelect label="Supplier" value={supplier} onChange={v=>{setSupplier(v);setPage(1);}} options={[{value:'',label:'All suppliers'},...suppliers.map(c=>({value:c.id,label:c.name+(!c.active?' (inactive)':'')}))]}/>
      <FilterSelect label="Stock unit" value={unit} onChange={v=>{setUnit(v);setPage(1);}} options={[{value:'',label:'All units'},...units.map(c=>({value:c.id,label:c.name+(!c.active?' (inactive)':'')}))]}/>
      <span className="muted">{total} products</span>
    </section>
    {loading?<p role="status">Loading products…</p>:error?null:!items.length?<Empty title={total?'No matching products':'No products yet'}><p>{total?'Try another search or filter.':organization.role==='ADMIN'?'Add your first product to start your catalog.':'Products assigned to your warehouses will appear here.'}</p>{total>0&&<button className="text-button" onClick={()=>{setQuery('');setCategory('');setSupplier('');setUnit('');}}>Clear filters</button>}</Empty>:
      <><section className="surface table-wrap"><table className="product-table"><thead><tr><th scope="col">Product & code</th><th scope="col">Category</th><th scope="col">Stock unit</th><th scope="col">Unit price</th><th scope="col">Supplier details</th>{organization.role==='ADMIN'&&<th scope="col">Actions</th>}</tr></thead>
        <tbody>{items.map(p=><tr key={p.id}><td><strong>{p.name}</strong><span className="product-code">{p.code}</span></td><td>{p.category}</td><td>{p.unit??'Unit not set'}</td><td>{(p.priceCents/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}</td><td>{p.supplier}</td>{organization.role==='ADMIN'&&<td><button className="icon-button" aria-label={'Edit '+p.name} onClick={()=>setEditor({value:p,requestId:''})}><Pencil size={14}/></button></td>}</tr>)}</tbody>
      </table></section><Pagination page={page} pageSize={pageSize} total={total} onPage={setPage} onPageSize={v=>{setPageSize(v);setPage(1);}}/></>}
    {editor&&<ProductEditor key={editor.requestId||editor.value?.id} value={editor.value} categories={categories} suppliers={suppliers} units={units} warehouses={warehouses} manager={organization.role==='MANAGER'} dismiss={()=>setEditor(undefined)} save={async body=>{
      await api(editor.value?base+'/'+editor.value.id:base,{method:editor.value?'PATCH':'POST',body:editor.value?{...body,revision:editor.value.revision}:{...body,requestId:editor.requestId}});
      setEditor(undefined);setMessage('Product saved.');await load();
    }}/>}
  </>;
}

function ProductEditor({value,categories,suppliers,units,warehouses,manager,dismiss,save}:{value?:Product;categories:Category[];suppliers:Category[];units:Category[];warehouses:Warehouse[];manager:boolean;dismiss:()=>void;save:(body:Record<string,unknown>)=>Promise<void>}) {
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const [categoryId,setCategoryId]=useState(value?.categoryId??''),[supplierId,setSupplierId]=useState(value?.supplierId??''),[unitId,setUnitId]=useState(value?.unitId??''),[warehouseId,setWarehouseId]=useState('');
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();setError('');
    const form=new FormData(e.currentTarget),get=(key:string)=>String(form.get(key)??'').trim();
    if(!categoryId||!supplierId||!unitId||manager&&!value&&!warehouseId){setError('Choose a category, supplier, stock unit, and an assigned warehouse when required.');return;}
    const price=get('price');
    if(!/^\d+(\.\d{1,2})?$/.test(price)){setError('Enter a price with up to two decimal places.');return;}
    const [whole,fraction='']=price.split('.');
    const priceCents=Number(whole)*100+Number(fraction.padEnd(2,'0'));
    if(!Number.isSafeInteger(priceCents)||priceCents>99999999999){setError('Enter a price no greater than 999,999,999.99.');return;}
    setBusy(true);
    try{await save({name:get('name'),code:get('code'),categoryId,priceCents,supplierId,unitId,...(!value&&warehouseId?{warehouseId}:{})});}
    catch(e){setError(errorMessage(e));}
    finally{setBusy(false);}
  }
  return <Dialog title={value?'Edit Product':'Create New Product'} busy={busy} dismiss={dismiss}>
    <form className="fields" onSubmit={submit}><Notice error>{error}</Notice>
      <label>Product name<input name="name" required maxLength={100} defaultValue={value?.name} placeholder="e.g., Wireless Keyboard"/></label>
      <label>Product code<input name="code" required maxLength={40} pattern="[A-Za-z0-9][A-Za-z0-9-]*" defaultValue={value?.code} placeholder="e.g., KEY-001"/><small>Unique within your business. Use letters, numbers or dashes.</small></label>
      <div className="form-pair"><div className="form-select-field"><span>Category</span><FilterSelect label="Product category" value={categoryId} disabled={busy} onChange={setCategoryId} options={[{value:'',label:'Choose a category',disabled:true},...categories.filter(c=>c.active||c.id===value?.categoryId).map(c=>({value:c.id,label:c.name+(!c.active?' (inactive)':''),disabled:!c.active}))]}/></div>
        <label>Unit price<input name="price" type="text" inputMode="decimal" required defaultValue={value?(value.priceCents/100).toFixed(2):''} placeholder="0.00"/></label></div>
      <div className="form-select-field"><span>Supplier</span><FilterSelect label="Product supplier" value={supplierId} disabled={busy} onChange={setSupplierId} options={[{value:'',label:'Choose a supplier',disabled:true},...suppliers.filter(c=>c.active||c.id===value?.supplierId).map(c=>({value:c.id,label:c.name+(!c.active?' (inactive)':''),disabled:!c.active}))]}/></div>
      <div className="form-select-field"><span>Stock unit</span><FilterSelect label="Product stock unit" value={unitId} disabled={busy} onChange={setUnitId} options={[{value:'',label:'Choose a unit',disabled:true},...units.filter(c=>c.active||c.id===value?.unitId).map(c=>({value:c.id,label:c.name+(!c.active?' (inactive)':''),disabled:!c.active}))]}/><small>Unit price is the price for one selected stock unit.</small>{value&&!value.unitId&&<small>This product has no unit recorded. Select the correct unit before saving.</small>}</div>
      {!value&&<div className="form-select-field"><span>Warehouse{!manager&&' (optional)'}</span><FilterSelect label="Product warehouse" value={warehouseId} disabled={busy} onChange={setWarehouseId} options={[{value:'',label:manager?'Choose an assigned warehouse':'Add to catalog only',disabled:manager},...warehouses.map(w=>({value:w.id,label:w.name}))]}/></div>}
      <div className="dialog-actions"><button type="button" className="button secondary" disabled={busy} onClick={dismiss}>Cancel</button><button className="button primary" disabled={busy}>{busy?'Saving…':value?'Save Changes':'Create Product'}</button></div>
    </form>
  </Dialog>;
}
