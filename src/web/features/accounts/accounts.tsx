import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowRight, ShieldCheck, MailCheck, Eye, EyeOff, Check, Circle } from 'lucide-react';
import { maximumPasswordLength, minimumPasswordLength, newPasswordProblem, passwordChecks, passwordStrength } from '../../../shared/password.ts';
import type { InvitationPreview, Session } from '../../../shared/types.ts';
import { roleLabels } from '../../../shared/types.ts';
import { api, errorMessage, RequestError } from '../../api.ts';
import { Brand, Notice, ThemeSwitch } from '../../components/common.tsx';

type AuthLink = { type: 'verify' | 'invite' | 'reset'; token: string };
type Registration = { email: string; organization: string };
type ResetPreview = { email: string; reset: true };

export function readAuthLink(): AuthLink | undefined {
  const data = new URLSearchParams(window.location.hash.slice(1));
  const verify = data.get('verify');
  const invite = data.get('invite');
  const reset = data.get('reset');
  if (verify !== null) return { type: 'verify', token: verify };
  if (invite !== null) return { type: 'invite', token: invite };
  if (reset !== null) return { type: 'reset', token: reset };
}

function Frame({ children }: { children: ReactNode }) {
  return <div className="auth-frame">
    <header className="account-header"><Brand/><ThemeSwitch labelled/></header>
    <main className="auth-content"><div className="auth-panel">
      <div className="auth-brand"><Brand/><p>Warehouse operations</p></div>
      {children}
    </div></main>
    <aside className="auth-art" aria-hidden="true">
      <svg viewBox="0 0 600 440" fill="none">
        <defs>
          <linearGradient id="crate" x2="1" y2="1"><stop stopColor="#34d6ee"/><stop offset="1" stopColor="#5643db"/></linearGradient>
          <g id="box" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round">
            <path d="M0 0 80 -40 160 0V90L80 130 0 90Z" fill="url(#crate)" fillOpacity=".65"/>
            <path d="M0 0 80 40 160 0 80 -40Z" fill="white" fillOpacity=".28"/>
            <path d="M80 40 160 0V90L80 130Z" fill="#252570" fillOpacity=".42"/>
            <path d="M32 -16 112 24V52L128 44V16L48 -24Z" fill="white" fillOpacity=".42"/>
            <path d="M14 65 42 79M14 72 33 81" strokeWidth="3"/>
          </g>
        </defs>
        <path d="M300 98 590 243 300 388 10 243Z M10 255 300 400 590 255" stroke="currentColor" opacity=".45"/>
        <use href="#box" x="125" y="195"/><use href="#box" x="315" y="195"/>
        <use href="#box" x="220" y="242"/><use href="#box" x="220" y="80"/>
      </svg>
    </aside>
  </div>;
}

function PasswordFields({ creating }: { creating: boolean }) {
  const [visible, setVisible] = useState(false);
  const [value, setValue] = useState('');
  const [repeat, setRepeat] = useState('');
  const [touched, setTouched] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const problem = creating ? newPasswordProblem(value) : value ? '' : 'Enter your password.';
  const mismatch = repeat !== value || !repeat;
  const showError = touched && Boolean(problem);
  const checks = passwordChecks(value);
  const strength = passwordStrength(value);
  const hints = [
    {done:checks.length,label:`At least ${minimumPasswordLength} characters`},
    {done:checks.maximum,label:`No more than ${maximumPasswordLength} characters`},
    {done:checks.content,label:'Contains more than spaces'},
    {done:checks.predictable,label:'Avoids common or easy-to-guess patterns'},
  ];

  return <div className="password-fields">
    <label htmlFor="account-password">Password</label>
    <div className="password-input">
      <input id="account-password" type={visible ? 'text' : 'password'} name="password"
        required autoComplete={creating ? 'new-password' : 'current-password'}
        aria-invalid={showError} aria-describedby={creating?'password-help password-checks':'password-help'}
        onChange={event => setValue(event.target.value)} onBlur={() => setTouched(true)}
        onInvalid={() => setTouched(true)} />
      <button type="button" aria-label={visible ? 'Hide password' : 'Show password'}
        onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={18}/> : <Eye size={18}/>}</button>
    </div>
    <small id="password-help" aria-live="polite" className={showError ? 'danger-text' : creating && value && !problem ? 'valid' : ''}>
      {creating ? value ? problem || 'Password is ready to use.' : 'A longer, unique phrase is easiest to remember.' : touched && problem}
    </small>
    {creating && <>
      <div className="password-guidance" id="password-checks">
        <div className="password-strength" aria-label={value ? `Password strength: ${['','Needs work','Good','Strong','Very strong'][strength]}` : 'Password strength: not entered'}>
          <span>Strength</span><div className="password-strength-bars" aria-hidden="true">{[1,2,3,4].map(level=><i key={level} className={value&&level<=strength?`filled level-${strength}`:''}/>)}</div><strong>{value ? ['','Needs work','Good','Strong','Very strong'][strength] : '—'}</strong>
        </div>
        <ul>{hints.map(hint=><li key={hint.label} className={value&&hint.done?'met':''}>{value&&hint.done?<Check size={14} aria-hidden="true"/>:<Circle size={13} aria-hidden="true"/>}{hint.label}</li>)}</ul>
      </div>
      <label htmlFor="repeat-password">Confirm password</label>
      <input id="repeat-password" type={visible ? 'text' : 'password'} name="confirmation"
        required autoComplete="new-password" aria-describedby="match-help"
        aria-invalid={confirmed && mismatch} onChange={event => setRepeat(event.target.value)}
        onBlur={() => setConfirmed(true)} onInvalid={() => setConfirmed(true)} />
      <small id="match-help" aria-live="polite" className={mismatch ? 'danger-text' : 'valid'}>
        {!mismatch ? 'Passwords match.' : confirmed || repeat.length >= value.length && repeat ? 'Enter the same password in both fields.' : ''}
      </small>
    </>}
  </div>;
}
const field = (data: FormData, key: string) => String(data.get(key) ?? '');

export function AccountScreen({ link, session, onReady, onBack, onSwitch }: {
  link?: AuthLink; session?: Session; onReady: (organization?: string) => Promise<void>; onBack: () => void; onSwitch: () => Promise<void>;
}) {
  const [mode, setMode] = useState<'login' | 'signup' | 'inbox' | 'forgot' | 'reset-done'>('login');
  const [pending, setPending] = useState<InvitationPreview | Registration | ResetPreview>();
  const [problem, setProblem] = useState('');
  const [note, setNote] = useState('');
  const [existingAccount, setExistingAccount] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(Boolean(link));

  useEffect(() => {
    if (!link) return;
    const abort = new AbortController();
    const path = link.type === 'invite' ? '/invitations/preview' : link.type === 'reset' ? '/auth/password/preview' : '/auth/signup/preview';
    api<InvitationPreview | Registration | ResetPreview>(path, { method: 'POST', body: { token: link.token }, signal: abort.signal })
      .then(setPending)
      .catch((error: unknown) => { if (!abort.signal.aborted) setProblem(errorMessage(error)); })
      .finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, [link]);

  const invite = pending && 'role' in pending ? pending : undefined;
  const wrongAccount = Boolean(invite && session && session.user.email !== invite.email);
  const createInvitedAccount = Boolean(invite && !invite.accountExists && !session);
  const needsInviteLogin = Boolean(invite?.accountExists && !session);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setProblem('');
    setExistingAccount(false);
    const data = new FormData(event.currentTarget);
    try {
      if (link?.type === 'verify' || link?.type === 'reset' || createInvitedAccount) {
        const value = field(data, 'password');
        const issue = newPasswordProblem(value);
        if (issue || value !== field(data, 'confirmation')) {
          setProblem(issue || 'Enter the same password in both fields.');
          event.currentTarget.querySelector<HTMLInputElement>(issue ? '#account-password' : '#repeat-password')?.focus();
          return;
        }
      }
      if (link?.type === 'reset') {
        await api('/auth/password/reset', { method: 'POST', body: { token: link.token, password: field(data, 'password') } });
        if (session) await onSwitch();
        setMode('reset-done');
      } else if (link?.type === 'verify') {
        const result = await api<{ organizationId: string }>('/auth/signup/verify', { method: 'POST', body: { token: link.token, password: field(data, 'password') } });
        await onReady(result.organizationId);
      } else if (link?.type === 'invite') {
        if (needsInviteLogin) {
          await api('/auth/login', { method: 'POST', body: { email: invite!.email, password: field(data, 'password') } });
          await onReady('keep-invitation');
        } else {
          const credentials = createInvitedAccount ? { name: field(data, 'name'), password: field(data, 'password') } : {};
          const result = await api<{ organizationId: string }>('/invitations/accept', { method: 'POST', body: { token: link.token, ...credentials } });
          await onReady(result.organizationId);
        }
      } else if (mode === 'forgot') {
        const result = await api<{ message: string }>('/auth/password/forgot', { method: 'POST', body: { email: field(data, 'email') } });
        setNote(result.message);
        setMode('inbox');
      } else if (mode === 'signup') {
        const result = await api<{ message: string }>('/auth/signup', { method: 'POST', body: { name: field(data, 'name'), email: field(data, 'email'), organization: field(data, 'organization') } });
        setNote(result.message);
        setMode('inbox');
      } else {
        await api('/auth/login', { method: 'POST', body: { email: field(data, 'email'), password: field(data, 'password') } });
        await onReady();
      }
    } catch (error) { setProblem(errorMessage(error));setExistingAccount(mode==='signup'&&error instanceof RequestError&&error.status===409); }
    finally { setBusy(false); }
  }

  async function switchAccount() {
    setBusy(true);
    setProblem('');
    try { await onSwitch(); }
    catch (error) { setProblem(errorMessage(error)); }
    finally { setBusy(false); }
  }

  if (loading) return <Frame><p role="status">Checking your link…</p></Frame>;
  if (link && !pending) return <Frame><h1>Link unavailable</h1><Notice error>{problem}</Notice><button className="button secondary" onClick={onBack}>Back to Stockroom</button></Frame>;
  if (link?.type === 'reset' && mode === 'reset-done') return <Frame><MailCheck className="auth-accent" size={28} aria-hidden="true"/><h1>Password updated</h1><p>Your old sessions have ended. Sign in with your new password.</p><button className="button primary" onClick={onBack}>Go to sign in</button></Frame>;
  if (!link && mode === 'inbox') return <Frame><MailCheck className="auth-accent" size={28} aria-hidden="true" /><h1>Check your email</h1><p>{note}</p><button className="button secondary" onClick={() => setMode('login')}>Back to sign in</button></Frame>;

  const signup = !link && mode === 'signup';
  const forgot = !link && mode === 'forgot';
  const verify = link?.type === 'verify';
  const reset = link?.type === 'reset';
  const title = invite ? `Join ${invite.organization}` : reset ? 'Set a new password' : verify ? 'Set your password' : forgot ? 'Reset your password' : signup ? 'Create a business account' : 'Sign in';
  const submitLabel = invite ? needsInviteLogin ? 'Sign in to continue' : createInvitedAccount ? 'Create account and join' : 'Accept invitation' : reset ? 'Save new password' : verify ? 'Create account' : forgot ? 'Send reset link' : signup ? 'Send setup link' : 'Sign in';

  return <Frame>
    {link || forgot ? <h1>{title}</h1> : <div className="account-tabs" role="group" aria-label="Account">
      <button aria-pressed={!signup} disabled={busy} onClick={() => { setProblem(''); setMode('login'); }}>Sign in</button>
      <button aria-pressed={signup} disabled={busy} onClick={() => { setProblem(''); setMode('signup'); }}>Sign up</button>
    </div>}
    {invite && <div className="invite-summary"><strong>{roleLabels[invite.role]}</strong><span>{invite.role === 'ADMIN' ? 'All warehouses' : invite.warehouses.map(({ name }) => name).join(', ') || 'No warehouses assigned'}</span></div>}
    {pending && <p>{reset ? `Choose a new password for ${pending.email}.` : verify ? `Finish setting up ${'organization' in pending ? pending.organization : ''} for ${pending.email}.` : `Invitation for ${pending.email}`}</p>}
    <Notice error>{problem || (wrongAccount ? `You are signed in as ${session?.user.email}. Sign out to use the invited account.` : '')}</Notice>
    {signup&&existingAccount&&<div className="account-existing-actions"><button className="button secondary" type="button" onClick={()=>{setProblem('');setExistingAccount(false);setMode('login');}}>Sign in</button><button className="text-button" type="button" onClick={()=>{setProblem('');setExistingAccount(false);setMode('forgot');}}>Reset password</button></div>}
    {wrongAccount ? <button className="button primary" disabled={busy} onClick={switchAccount}>Switch account</button> :
      <form className="fields" onSubmit={submit} onInput={() => {setProblem('');setExistingAccount(false);}}>
        {(signup || createInvitedAccount) && <label>Full name<input name="name" required maxLength={80} autoComplete="name" defaultValue={createInvitedAccount ? invite?.name ?? '' : ''} /></label>}
        {signup && <label>Business name<input name="organization" required maxLength={100} autoComplete="organization" /></label>}
        {!link && <label>Work email<input type="email" name="email" required maxLength={254} placeholder="you@company.com" autoComplete="email" /></label>}
        {(!signup && !forgot && (!invite || needsInviteLogin || createInvitedAccount)) && <PasswordFields creating={verify || reset || createInvitedAccount} />}
        <button className="button primary" disabled={busy}>{busy ? 'Please wait…' : submitLabel}<ArrowRight size={15} aria-hidden="true" /></button>
      </form>}
    {link ? <button className="text-button" onClick={onBack}>Back to Stockroom</button> : forgot ? <button className="text-button" onClick={() => { setProblem(''); setMode('login'); }}>Back to sign in</button> :
      <><p className="auth-note"><ShieldCheck size={16} aria-hidden="true"/>{signup ? 'We’ll send a private link to set your password.' : 'Joining a team? Open the invitation in your email.'}</p>{!signup && <button className="text-button" type="button" onClick={() => { setProblem(''); setMode('forgot'); }}>Forgot password?</button>}</>}
  </Frame>;
}
