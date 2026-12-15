import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Session } from '../shared/types.ts';
import { AccountScreen, readAuthLink } from './features/accounts/accounts.tsx';
import { api, errorMessage, RequestError } from './api.ts';
import { Brand, Empty, Notice } from './components/common.tsx';
import { readWorkspaceContext, rememberedWarehouse, saveWorkspaceContext } from './workspace/workspace-context.ts';
import { Workspace } from './workspace/workspace.tsx';
import '@fontsource-variable/plus-jakarta-sans/index.css';
import './styles/canvas.css';
import './styles/styles.css';

let theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
try {
  const saved = localStorage.getItem('stockroom.theme');
  if (saved === 'light' || saved === 'dark') theme = saved;
} catch { /* Use the device preference if storage is disabled. */ }
document.documentElement.dataset.theme = theme;

function App() {
  const [session, setSession] = useState<Session>();
  const [link, setLink] = useState(readAuthLink);
  const [organizationId, setOrganizationId] = useState('');
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');

  const refreshSession = useCallback(async (preferred?: string) => {
    try {
      const next=await api<Session>('/session');
      const context=readWorkspaceContext(next,preferred);
      saveWorkspaceContext(context,new URL(location.href));
      setOrganizationId(context.organizationId);setSession(next);
      return true;
    } catch (error) {
      if (error instanceof RequestError && error.status === 401) setSession(undefined);
      else setProblem(errorMessage(error));
      return false;
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void refreshSession(); }, [refreshSession]);
  useEffect(()=>{
    const restore=()=>{
      if(session){
        const context=readWorkspaceContext(session);
        saveWorkspaceContext(context,new URL(location.href));
        setOrganizationId(context.organizationId);
      }
      setLink(readAuthLink());
    };
    window.addEventListener('popstate',restore);
    return()=>window.removeEventListener('popstate',restore);
  },[session]);
  useEffect(() => {
    const handleHash = () => setLink(readAuthLink());
    window.addEventListener('hashchange', handleHash);
    return () => window.removeEventListener('hashchange', handleHash);
  }, []);

  function clearLink() {
    setLink(undefined);
    const address=new URL(location.href);address.hash='';
    history.replaceState(history.state,'',address);
  }

  async function ready(preferred?: string) {
    if (!await refreshSession(preferred==='keep-invitation'?undefined:preferred)) throw new Error('Sign-in was saved, but the workspace could not load. Refresh the page to continue.');
    if (preferred === 'keep-invitation') return;
    if (link?.type === 'invite') setNotice('Invitation accepted. Welcome to your workspace.');
    clearLink();
  }

  async function signOut() {
    await api('/auth/logout', { method: 'POST' });
    setSession(undefined);
    setNotice('');
  }

  function chooseOrganization(id: string) {
    if(!session?.organizations.some(o=>o.id===id))return;
    saveWorkspaceContext({userId:session.user.id,organizationId:id,warehouseId:rememberedWarehouse(session.user.id,id)},new URL(location.href),'push');
    setOrganizationId(id);setNotice('');clearLink();
  }

  if (loading) return <main className="app-loading"><Brand /><p role="status">Opening Stockroom…</p></main>;
  if (!session || link) return <><Notice error>{problem}</Notice><AccountScreen key={link?.token ?? 'account'} link={link} session={session} onReady={ready} onBack={() => clearLink()} onSwitch={signOut} /></>;

  const organization = session.organizations.find(({ id }) => id === organizationId) ?? session.organizations[0];
  if (!organization) return <main className="app-loading"><Brand /><Empty title="No business access"><p>Ask a business Admin to invite you back to the workspace.</p><button className="button secondary" onClick={() => void signOut().catch((error) => setProblem(errorMessage(error)))}>Sign out</button></Empty><Notice error>{problem}</Notice></main>;
  if (organizationId && organizationId !== organization.id) return <main className="app-loading"><Brand /><Empty title="Workspace unavailable"><p>This business is no longer available to this account.</p><button className="button secondary" onClick={() => chooseOrganization(organization.id)}>Go to my workspace</button></Empty></main>;
  return <Workspace key={organization.id} session={session} organization={organization} chooseOrganization={chooseOrganization} refreshSession={refreshSession} signOut={signOut} notice={notice} />;
}

createRoot(document.getElementById('root')!).render(<App />);
