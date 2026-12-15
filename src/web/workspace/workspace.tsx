import { MapPin, Pencil, Trash2, ChevronRight, LogOut, Plus, RefreshCw, Search, PackageSearch, Boxes, UsersRound, Warehouse as WarehouseIcon, Menu, X, ClipboardList, Truck, Tags, Factory, Ruler, ContactRound } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { roleLabels, type Invitation, type Organization, type Role, type Session, type Team, type TeamMember, type Warehouse } from '../../shared/types.ts';
import { api, errorMessage, RequestError } from '../api.ts';
import { Categories } from '../features/products/categories.tsx';
import { Stock } from '../features/stock/stock.tsx';
import { PurchaseOrders } from '../features/purchase-orders/purchase-orders.tsx';
import { SalesOrders } from '../features/sales-orders/sales-orders.tsx';
import { Products } from '../features/products/products.tsx';
import { historyContext, rememberedWarehouse, saveWorkspaceContext } from './workspace-context.ts';
import { readPage, pageAddress, type Page, type WorkspacePage } from './routes.ts';
import { Brand, Dialog, Empty, Notice, ThemeSwitch } from '../components/common.tsx';
import { FilterSelect } from '../components/filter-select.tsx';

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
}

type Panel = WorkspacePage;
type Editor =
  | { kind: 'warehouse'; value?: Warehouse; requestId: string }
  | { kind: 'archive'; value: Warehouse }
  | { kind: 'invite' }
  | { kind: 'member' | 'remove'; value: TeamMember }
  | { kind: 'cancel'; value: Invitation };

export function Workspace({ session, organization, chooseOrganization, refreshSession, signOut, notice }: {
  session: Session; organization: Organization; chooseOrganization: (organizationId: string) => void;
  refreshSession: () => Promise<unknown>; signOut: () => Promise<void>; notice?: string;
}) {
  const base = `/organizations/${organization.id}`;
  const admin = organization.role === 'ADMIN';
  const [panel, setPanelState] = useState<Panel>(readPage);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [team, setTeam] = useState<Team>();
  const [selected, setSelected] = useState(() => rememberedWarehouse(session.user.id,organization.id));
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  const [editor, setEditor] = useState<Editor>();
  const [memberId, setMemberId] = useState('');
  const [busy, setBusy] = useState(false);
  const [mobileNavOpen,setMobileNavOpen]=useState(false);
  const navRef=useRef<HTMLElement>(null);
  const toggleRef=useRef<HTMLButtonElement>(null);
  const loadNumber = useRef(0);
  const visiblePanel = (!admin && (panel === 'team'||panel === 'categories'||panel==='suppliers'||panel==='units'||panel==='customers')) || (organization.role==='STAFF'&&(panel==='purchaseOrders'||panel==='salesOrders')) ? 'warehouses' : panel;

  function navigation(page:Page,label:string,icon:ReactNode) {
    return <a href={pageAddress(page).href} className={visiblePanel===page?'active':''} aria-current={visiblePanel===page?'page':undefined} onClick={event=>{
      if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
      event.preventDefault();setMobileNavOpen(false);navigatePanel(page);
    }}>{icon}{label}</a>;
  }
  function navigatePanel(page:Page,warehouseId=selected) {
    const address=pageAddress(page);
    if(address.href!==location.href)saveWorkspaceContext({userId:session.user.id,organizationId:organization.id,warehouseId},address,'push');
    setSelected(warehouseId);setPanelState(page);setMessage('');setEditor(undefined);
  }
  useEffect(()=>{
    const restore=()=>{
      const context=historyContext();
      if(context?.userId===session.user.id&&context.organizationId!==organization.id)return;
      let page=readPage();
      if((!admin&&['team','categories','suppliers','units','customers'].includes(page))||(organization.role==='STAFF'&&['purchaseOrders','salesOrders'].includes(page))) {
        page='warehouses';saveWorkspaceContext({userId:session.user.id,organizationId:organization.id,warehouseId:rememberedWarehouse(session.user.id,organization.id)},pageAddress(page));
      }
      setPanelState(page);
      setSelected(rememberedWarehouse(session.user.id,organization.id));
      setEditor(undefined);setMessage('');
    };
    window.addEventListener('popstate',restore);
    return()=>window.removeEventListener('popstate',restore);
  },[admin,organization.id]);
  useEffect(()=>{setMobileNavOpen(false);},[panel,organization.id]);
  useEffect(()=>{const media=matchMedia('(max-width: 760px)');const change=()=>{if(!media.matches)setMobileNavOpen(false);};media.addEventListener('change',change);return()=>media.removeEventListener('change',change);},[]);
  useEffect(()=>{
    if(!mobileNavOpen)return;
    const previous=document.body.style.overflow;document.body.style.overflow='hidden';
    const nav=navRef.current!;
    const focusable=()=>Array.from(nav.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),select')).filter(el=>el.getClientRects().length>0);
    focusable()[0]?.focus();
    const key=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){event.preventDefault();setMobileNavOpen(false);}
      if(event.key==='Tab'){const nodes=focusable(),first=nodes[0],last=nodes.at(-1);if(event.shiftKey&&(document.activeElement===first||!nav.contains(document.activeElement))){event.preventDefault();last?.focus();}else if(!event.shiftKey&&(document.activeElement===last||!nav.contains(document.activeElement))){event.preventDefault();first?.focus();}}
    };
    document.addEventListener('keydown',key);
    return()=>{document.removeEventListener('keydown',key);document.body.style.overflow=previous;toggleRef.current?.focus();};
  },[mobileNavOpen]);
  useEffect(()=>{
    if(visiblePanel!=='not-found') {
      const address=pageAddress(visiblePanel);
      saveWorkspaceContext({userId:session.user.id,organizationId:organization.id,warehouseId:selected},address);
    }
  },[visiblePanel,organization.id]);
  useEffect(()=>{
    if(visiblePanel==='stock'&&!selected&&warehouses[0]){
      const address=pageAddress('stock');
      saveWorkspaceContext({userId:session.user.id,organizationId:organization.id,warehouseId:warehouses[0].id},address);setSelected(warehouses[0].id);
    }
  },[visiblePanel,selected,warehouses,organization.id]);
  const load = useCallback(async (signal?: AbortSignal) => {
    const current = ++loadNumber.current;
    const isCurrent = () => !signal?.aborted && current === loadNumber.current;
    setProblem('');
    try {
      const [locations, roster] = await Promise.all([
        api<Warehouse[]>(`${base}/warehouses`, { signal }),
        admin ? api<Team>(`${base}/team`, { signal }) : Promise.resolve(undefined),
      ]);
      if (isCurrent()) { setWarehouses(locations); setTeam(roster); }
    } catch (error) {
      if (!isCurrent()) return;
      if (error instanceof RequestError && [401, 403, 404].includes(error.status)) {
        setWarehouses([]);
        setTeam(undefined);
        void refreshSession();
      }
      setProblem(errorMessage(error));
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [base, admin, refreshSession]);

  useEffect(() => {
    let request: AbortController;
    const reload = () => {
      request?.abort();
      request = new AbortController();
      void load(request.signal);
    };
    reload();
    window.addEventListener('focus', reload);
    return () => { request.abort(); window.removeEventListener('focus', reload); };
  }, [load]);

  function selectWarehouse(id: string) {
    if(id===selected)return;
    setSelected(id);
    saveWorkspaceContext({userId:session.user.id,organizationId:organization.id,warehouseId:id},new URL(location.href),'push');
  }

  async function save(current: Editor, values: FormData) {
    const get = (key: string) => String(values.get(key) ?? '');
    const permissions = { role: get('role'), warehouseIds: values.getAll('warehouses') };
    setMessage('');
    if (current.kind === 'warehouse') {
      const details = { name: get('name'), code: get('code'), city: get('city') };
      let result: Warehouse;
      try {
        result = await api<Warehouse>(current.value ? `${base}/warehouses/${current.value.id}` : `${base}/warehouses`, {
          method: current.value ? 'PATCH' : 'POST', body: current.value ? { ...details, revision: current.value.revision } : { ...details, requestId: current.requestId },
        });
      } catch (error) {
        if (current.value && error instanceof RequestError && (error.status === 0 || error.status === 409)) {
          const saved = await api<Warehouse>(`${base}/warehouses/${current.value.id}`).catch(() => undefined);
          if (saved && saved.revision > current.value.revision && saved.name === details.name.trim() && saved.code === details.code.trim().toUpperCase() && saved.city === details.city.trim()) result = saved;
          else throw error;
        } else throw error;
      }
      setWarehouses((current) => [...current.filter(({ id }) => id !== result.id), result]);
      selectWarehouse(result.id);
      setMessage(`${result.name} saved.`);
    } else if (current.kind === 'archive') {
      await api(`${base}/warehouses/${current.value.id}`, { method: 'DELETE', body: { revision: current.value.revision } });
      selectWarehouse('');
      setMessage(`${current.value.name} removed.`);
    } else if (current.kind === 'invite') {
      const result = await api<{ id: string; delivered: boolean }>(`${base}/invitations`, { method: 'POST', body: { ...permissions, email: get('email'), name: get('name') } });
      setMemberId(result.id);
      setMessage(result.delivered ? 'Invitation sent.' : 'Invitation saved, but the email could not be sent. Select it to resend.');
    } else if (current.kind === 'member') {
      await api(`${base}/members/${current.value.id}`, { method: 'PATCH', body: permissions });
      setMessage('Team access updated.');
      if (current.value.id === session.user.id) await refreshSession();
    } else if (current.kind === 'remove') {
      await api(`${base}/members/${current.value.id}`, { method: 'DELETE' });
      setMemberId('');
      setMessage('Teammate removed.');
      if (current.value.id === session.user.id) await refreshSession();
    } else {
      await api(`${base}/invitations/${current.value.id}`, { method: 'DELETE' });
      setMemberId('');
      setMessage('Invitation cancelled.');
    }
    setEditor(undefined);
    await load();
  }

  async function resend(invite: Invitation) {
    setBusy(true);
    setProblem('');
    setMessage('');
    try {
      const result = await api<{ delivered: boolean }>(`${base}/invitations/${invite.id}/resend`, { method: 'POST' });
      setMessage(result.delivered ? 'New invitation sent. The previous link is invalid.' : 'The email could not be sent. Try resending again.');
      await load();
    } catch (error) { setProblem(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function logout() {
    setBusy(true);
    try { await signOut(); }
    catch (error) { setProblem(errorMessage(error)); }
    finally { setBusy(false); }
  }

  const active = warehouses.find((warehouse) => warehouse.id === selected);
  const term = query.trim().toLowerCase();
  const filtered = warehouses.filter((warehouse) => [warehouse.name, warehouse.code, warehouse.city].some((item) => item.toLowerCase().includes(term)));
  const productPlacements = warehouses.reduce((count, warehouse) => count + (warehouse.skuCount ?? 0), 0);

  const missing = Boolean(selected && !active && !loading && !problem);
  const person = team?.members.find(({ id }) => id === memberId);
  const invitation = team?.invitations.find(({ id }) => id === memberId);
  const currentPerson = person ?? (!invitation ? team?.members[0] : undefined);
  const addWarehouse = () => setEditor({ kind: 'warehouse', requestId: crypto.randomUUID() });

  return <div className={'app-shell'+(mobileNavOpen?' nav-open':'')}>
    {mobileNavOpen&&<button type="button" className="mobile-nav-backdrop" aria-label="Close navigation" onClick={()=>setMobileNavOpen(false)}/>}
    <header className="topbar" inert={mobileNavOpen}><button ref={toggleRef} type="button" className="icon-button mobile-nav-toggle" aria-label={mobileNavOpen?'Close menu':'Open menu'} aria-expanded={mobileNavOpen} aria-controls="workspace-navigation" onClick={()=>setMobileNavOpen(value=>!value)}>{mobileNavOpen?<X size={19}/>:<Menu size={19}/>}</button><strong className="organization-name">{organization.name}</strong>
      <div className="page-actions">
      {session.organizations.length > 1 ? <div className="organization-select"><FilterSelect label="Current business" value={organization.id} onChange={chooseOrganization} options={session.organizations.map(item=>({value:item.id,label:item.name}))}/></div> : null}
      <ThemeSwitch labelled/><span className="role-label">{roleLabels[organization.role]}</span>
    </div></header>
      <nav ref={navRef} id="workspace-navigation" className="app-nav" aria-label="Workspace">
        <div className="sidebar-brand"><div><Brand/><p>{organization.name}</p></div><button type="button" className="icon-button mobile-nav-close" aria-label="Close navigation" onClick={()=>setMobileNavOpen(false)}><X size={18}/></button></div>
        <span className="nav-section">Workspace</span>
        {navigation('warehouses','Warehouses',<WarehouseIcon size={17}/>)}
        {admin&&navigation('team','Team access',<UsersRound size={17}/>)}
        <span className="nav-section">Inventory</span>
        {navigation('products','Inventory Catalog',<PackageSearch size={17}/>)}
        {navigation('stock','Warehouse Stock',<Boxes size={17}/>)}
        {organization.role!=='STAFF'&&<><span className="nav-section">Orders</span>
          {navigation('purchaseOrders','Purchase Orders',<ClipboardList size={17}/>)}
          {navigation('salesOrders','Sales Orders',<Truck size={17}/>)}
        </>}
        {admin&&<><span className="nav-section">Master data</span>
          {navigation('categories','Product Categories',<Tags size={17}/>)}
          {navigation('suppliers','Suppliers',<Factory size={17}/>)}
          {navigation('units','Product Units',<Ruler size={17}/>)}
          {navigation('customers','Customers',<ContactRound size={17}/>)}
        </>}
        <div className="mobile-nav-account"><div className="profile"><span className="avatar">{initials(session.user.name)}</span><div><strong>{session.user.name}</strong><small>Role: {roleLabels[organization.role]}</small></div><button type="button" className="profile-logout" aria-label="Sign out" title="Sign out" disabled={busy} onClick={logout}><LogOut size={17}/></button></div>{session.organizations.length>1&&<div className="form-select-field"><span>Business</span><FilterSelect label="Mobile current business" value={organization.id} onChange={selected=>{setMobileNavOpen(false);chooseOrganization(selected);}} options={session.organizations.map(item=>({value:item.id,label:item.name}))}/></div>}<div className="mobile-nav-tools"><ThemeSwitch labelled/></div></div>
        <div className="profile"><span className="avatar">{initials(session.user.name)}</span>
          <div><strong>{session.user.name}</strong><small>Role: {roleLabels[organization.role]}</small></div>
          <button type="button" className="profile-logout" aria-label="Sign out" title="Sign out" disabled={busy} onClick={logout}><LogOut size={17}/></button>
        </div>
      </nav>
      <main className="workspace" id="main-content" inert={mobileNavOpen}>
        {visiblePanel==='not-found'?<Empty title="Page not found"><p>This page does not exist.</p><button className="button secondary" onClick={()=>navigatePanel('warehouses')}>Go to Warehouses</button></Empty>:visiblePanel==='purchaseOrders'?<PurchaseOrders organization={organization} warehouses={warehouses} openStock={id=>navigatePanel('stock',id)}/>:visiblePanel==='salesOrders'?<SalesOrders organization={organization} warehouses={warehouses} openStock={id=>navigatePanel('stock',id)}/>:visiblePanel==='stock'?<Stock key={selected} organization={organization} warehouses={warehouses} warehouseId={selected} selectWarehouse={selectWarehouse} openOrders={()=>navigatePanel('purchaseOrders')}/>:visiblePanel === 'categories'||visiblePanel==='suppliers'||visiblePanel==='units'||visiblePanel==='customers' ? <Categories key={visiblePanel} kind={visiblePanel} organizationId={organization.id}/> : visiblePanel === 'products' ? <Products organization={organization} warehouses={warehouses} manageCategories={(kind)=>navigatePanel(kind)}/> : <>
        <header className="page-heading"><div><h1>{visiblePanel === 'warehouses' ? 'Warehouses & Collaboration' : 'Team access'}</h1><p>{visiblePanel === 'warehouses' ? 'Manage locations and check warehouse access.' : 'Manage teammates, invitations, and warehouse assignments.'}</p></div>
          <div className={'page-actions'+(visiblePanel==='warehouses'?' warehouse-page-actions':'')}>
            {visiblePanel==='warehouses'&&<label className="search warehouse-search"><Search size={16} aria-hidden="true" /><span className="sr-only">Search locations</span><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search warehouses" /></label>}
            <button className="icon-button" aria-label="Refresh data" title="Refresh data" onClick={() => { setLoading(true); void load(); }}><RefreshCw size={16} /></button>
            {admin && <button className="button primary" onClick={visiblePanel === 'warehouses' ? addWarehouse : () => setEditor({ kind: 'invite' })}><Plus size={16} aria-hidden="true" />{visiblePanel === 'warehouses' ? 'New Warehouse' : 'Invite teammate'}</button>}
          </div></header>
        <Notice>{message || notice}</Notice><Notice error>{problem}</Notice>
        {visiblePanel === 'warehouses' && !loading && !problem && warehouses.length > 0 && <section className="warehouse-summary" aria-label="Warehouse overview">
          <article className="surface warehouse-summary-card"><div><span>Warehouses</span><WarehouseIcon size={17} aria-hidden="true" /></div><strong>{warehouses.length}</strong><small>{warehouses.length === 1 ? 'Active location' : 'Active locations'}</small></article>
          <article className="surface warehouse-summary-card"><div><span>Product placements</span><Boxes size={17} aria-hidden="true" /></div><strong>{productPlacements}</strong><small>Assigned across locations</small></article>
          {admin && <article className="surface warehouse-summary-card"><div><span>Team members</span><UsersRound size={17} aria-hidden="true" /></div><strong>{team?.members.length ?? 0}</strong><small>Active people in this business</small></article>}
        </section>}
        {loading ? <p role="status" className="muted">Loading workspace…</p> : visiblePanel === 'warehouses' ? (
          missing ? <Empty title="Warehouse unavailable"><p>The location may have been removed or your access may have changed.</p><button className="button secondary" onClick={() => selectWarehouse('')}>View my warehouses</button></Empty> :
            !warehouses.length ? <Empty title={admin ? 'No warehouses yet' : 'No warehouses assigned'}><p>{admin ? 'Add your first location to get started.' : 'Ask an Admin to assign you to a warehouse.'}</p></Empty> :
              !filtered.length ? <Empty title="No matching warehouses"><button className="text-button" onClick={() => setQuery('')}>Clear search</button></Empty> :
              <section className="locations" aria-label="Warehouse list">
                {filtered.map(item => {
                  const people = admin ? team?.members.filter(person => person.role === 'ADMIN' || person.warehouseIds.includes(item.id)) : undefined;
                  const chosen = active?.id === item.id;
                  return <article key={item.id} className={'surface location' + (chosen ? ' chosen' : '')}>
                    <header><span className="site-code">{item.code}</span>
                      {admin && <div className="page-actions">
                        <button className="icon-button" aria-label={'Edit ' + item.name} title="Edit warehouse" onClick={() => setEditor({ kind: 'warehouse', value: item, requestId: '' })}><Pencil size={14}/></button>
                        <button className="icon-button danger-text" aria-label={'Remove ' + item.name} title="Remove warehouse" onClick={() => setEditor({ kind: 'archive', value: item })}><Trash2 size={14}/></button>
                      </div>}
                    </header>
                    <h2><button aria-pressed={chosen} onClick={() => selectWarehouse(chosen ? '' : item.id)}>{item.name}</button></h2>
                    <p><MapPin size={14}/>{item.city}</p>
                    {people ? <>
                      <dl className="location-stats"><div><dt>Products</dt><dd>{item.skuCount ?? 0}</dd></div>{(['MANAGER', 'STAFF'] as const).map(role => <div key={role}>
                        <dt>{role === 'MANAGER' ? 'Managers' : 'Staff'}</dt>
                        <dd>{people.filter(person => person.role === role).length}</dd>
                      </div>)}</dl>
                      <footer><div className="avatars">{people.slice(0, 4).map(person => <span className="avatar" key={person.id} title={person.name}>{initials(person.name)}</span>)}{people.length > 4 && <span className="avatar more" aria-label={`${people.length - 4} more collaborators`}>+{people.length - 4}</span>}</div>
                        <span>{people.length} {people.length === 1 ? 'collaborator' : 'collaborators'}</span>
                      </footer>
                    </> : <><dl className="location-stats compact"><div><dt>Products</dt><dd>{item.skuCount ?? 0}</dd></div><div><dt>Your access</dt><dd>{roleLabels[organization.role]}</dd></div></dl><footer>Available in your workspace</footer></>}
                  </article>;
                })}
              </section>
        ) : team && <div className="directory"><section className="surface" aria-label="Team list"><header className="surface-heading"><h2>People <span className="count">{team.members.length + team.invitations.length}</span></h2></header><div className="table-wrap"><table><thead><tr><th scope="col">Name or email</th><th scope="col">Role</th><th scope="col">Status</th></tr></thead><tbody>
          {team.members.map((member) => <tr key={member.id} className={currentPerson?.id === member.id ? 'selected' : ''}><td><button className="row-button" aria-pressed={currentPerson?.id === member.id} onClick={() => setMemberId(member.id)}>{member.name}{member.id === session.user.id && <span className="count">You</span>}</button></td><td>{roleLabels[member.role]}</td><td><span className="status-label success">Active</span></td></tr>)}
          {team.invitations.map((item) => <tr key={item.id} className={invitation?.id === item.id ? 'selected' : ''}><td><button className="row-button" aria-pressed={invitation?.id === item.id} onClick={() => setMemberId(item.id)}>{item.name || item.email}</button></td><td>{roleLabels[item.role]}</td><td><span className="status-label pending">{item.expiresAt > Date.now() ? 'Invited' : 'Expired'}</span></td></tr>)}
        </tbody></table></div></section>
          {(currentPerson || invitation) && <section className="surface detail" aria-label="Team details"><span className="eyebrow">{invitation ? 'Invitation' : 'Team details'}</span><h2>{currentPerson?.name ?? invitation?.name ?? invitation?.email}</h2>{(currentPerson || invitation?.name) && <p>{currentPerson?.email ?? invitation?.email}</p>}
            <dl><div><dt>Role</dt><dd>{roleLabels[(currentPerson ?? invitation)!.role]}</dd></div><div><dt>Warehouse access</dt><dd>{accessLabel((currentPerson ?? invitation)!, warehouses)}</dd></div>{invitation && <div><dt>Expires</dt><dd>{new Date(invitation.expiresAt).toLocaleDateString()}</dd></div>}</dl>
            <div className="detail-actions">{invitation ? <><button className="button secondary" disabled={busy} onClick={() => void resend(invitation)}>Resend</button><button className="text-button danger-text" onClick={() => setEditor({ kind: 'cancel', value: invitation })}>Cancel invite</button></> : currentPerson && <><button className="button secondary" onClick={() => setEditor({ kind: 'member', value: currentPerson })}>Edit access</button><button className="text-button danger-text" onClick={() => setEditor({ kind: 'remove', value: currentPerson })}>Remove</button></>}</div>
          </section>}</div>}
      </>}
      </main>
    {editor && <EditDialog editor={editor} warehouses={warehouses} dismiss={() => setEditor(undefined)} onSave={(values) => save(editor, values)} />}
  </div>;
}

function accessLabel(subject: { role: Role; warehouseIds: string[] }, warehouses: Warehouse[]) {
  return subject.role === 'ADMIN' ? 'All warehouses' : warehouses.filter(({ id }) => subject.warehouseIds.includes(id)).map(({ name }) => name).join(', ') || 'No warehouses assigned';
}

function EditDialog({ editor, warehouses, dismiss, onSave }: { editor: Editor; warehouses: Warehouse[]; dismiss: () => void; onSave: (values: FormData) => Promise<void> }) {
  const [role, setRole] = useState<Role>(editor.kind === 'member' ? editor.value.role : 'STAFF');
  const [checked, setChecked] = useState(() => new Set(editor.kind === 'member' ? editor.value.warehouseIds : []));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const title = editor.kind === 'warehouse' ? editor.value ? 'Edit warehouse' : 'Add warehouse' : {
    archive: 'Remove warehouse', invite: 'Invite teammate', member: 'Edit team access', remove: 'Remove teammate', cancel: 'Cancel invitation',
  }[editor.kind];
  const destructive = editor.kind === 'archive' || editor.kind === 'remove' || editor.kind === 'cancel';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setProblem('');
    try { await onSave(new FormData(event.currentTarget)); }
    catch (error) { setProblem(errorMessage(error)); }
    finally { setBusy(false); }
  }

  return <Dialog title={title} dismiss={dismiss} busy={busy}><form className="fields" onSubmit={submit}>
    <Notice error>{problem}</Notice>
    {editor.kind === 'warehouse' && <>
      <label>Warehouse name<input name="name" maxLength={100} required defaultValue={editor.value?.name} /></label>
      <label>Location code<input name="code" maxLength={16} pattern="[A-Za-z0-9\-]+" required defaultValue={editor.value?.code} placeholder="For example AMD" /></label>
      <label>City<input name="city" maxLength={100} required defaultValue={editor.value?.city} /></label>
    </>}
    {editor.kind === 'archive' && <p>Remove <strong>{editor.value.name}</strong> from the active warehouse list? The warehouse record and its history will be kept.</p>}
    {editor.kind === 'remove' && <p>Remove <strong>{editor.value.name}</strong> from this business? They will immediately lose access to its warehouses.</p>}
    {editor.kind === 'cancel' && <p>Cancel the invitation for <strong>{editor.value.email}</strong>? Its link will stop working.</p>}
    {(editor.kind === 'invite' || editor.kind === 'member') && <>
      {editor.kind === 'invite' ? <><label>Full name<input name="name" required maxLength={80} placeholder="e.g. Rohan Desai" autoComplete="name" /></label><label>Work email<input type="email" name="email" required maxLength={254} placeholder="rohan@company.com" autoComplete="email" /></label></> : <p><strong>{editor.value.name}</strong> · {editor.value.email}</p>}
      <fieldset className="invite-roles"><legend>Role &amp; permissions</legend>{(['STAFF', 'MANAGER', 'ADMIN'] as const).map(value => <label key={value} className="invite-role"><input type="radio" name="role" value={value} checked={role===value} onChange={() => setRole(value)} /><span><strong>{roleLabels[value]}</strong><small>{value==='STAFF' ? 'View stock and record stock in/out at assigned warehouses.' : value==='MANAGER' ? 'Manage stock, purchase and sales orders at assigned warehouses.' : 'Full access to warehouses, team access, and master data.'}</small></span></label>)}</fieldset>
      {role === 'ADMIN' ? <p className="muted">Admins can access all warehouses. No assignment is needed.</p> : <fieldset className="invite-warehouses"><legend>Warehouse assignment</legend>{warehouses.length ? warehouses.map((item) => <label className="invite-warehouse" key={item.id}><input name="warehouses" type="checkbox" value={item.id} checked={checked.has(item.id)} onChange={(event) => {
        const next = new Set(checked);
        if (event.target.checked) next.add(item.id); else next.delete(item.id);
        setChecked(next);
      }} /><strong>{item.name}</strong><small>{item.city}</small></label>) : <p className="muted">No warehouses are available to assign yet. You can invite a teammate now and assign a warehouse later.</p>}</fieldset>}
    </>}
    <div className="dialog-actions"><button type="button" className="button secondary" onClick={dismiss} disabled={busy}>{destructive ? 'Go back' : 'Cancel'}</button><button className={`button ${destructive ? 'danger' : 'primary'}`} disabled={busy}>{busy ? 'Saving…' : editor.kind === 'invite' ? 'Send invitation' : destructive ? title : 'Save'}{!destructive && <ChevronRight size={15} aria-hidden="true" />}</button></div>
  </form></Dialog>;
}
