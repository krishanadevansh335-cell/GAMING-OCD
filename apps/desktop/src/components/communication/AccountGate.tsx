import { useState, type FormEvent } from 'react';
import { useCommunicationStore } from '../../stores/useCommunicationStore';

export function AccountGate({ onClose, required = false, desktopOnly = false }: { onClose?: () => void; required?: boolean; desktopOnly?: boolean }) {
  const [register, setRegister] = useState(false);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [loginIdentity, setLoginIdentity] = useState('');
  const [password, setPassword] = useState('');
  const busy = useCommunicationStore(s => s.loading);
  const login = useCommunicationStore(s => s.login);
  const create = useCommunicationStore(s => s.register);
  const googleLogin = useCommunicationStore(s => s.googleLogin);
  const error = useCommunicationStore(s => s.error);
  const accountStatus = useCommunicationStore(s => s.status);
  const clearError = useCommunicationStore(s => s.clearError);
  async function submit(e: FormEvent) { e.preventDefault(); if (desktopOnly) return; clearError(); try { if (register) await create(username, email, password); else await login(loginIdentity, password); onClose?.(); } catch { /* Store retains the useful API error. */ } }
  return <div className="gcc-account-gate gcc-account-overlay" onMouseDown={event => { if (!required && event.target === event.currentTarget) onClose?.(); }}><form className="gcc-account-card" onSubmit={submit}>
    {!required && onClose && <button type="button" className="gcc-account-close" onClick={onClose} aria-label="Close account sign in">×</button>}
    <div className="gcc-brand-mark">O</div><p className="gcc-eyebrow">ONYX LUNCHER ACCOUNT</p>
    <h1>{required ? 'Sign in to continue' : register ? 'Create your account' : 'Welcome back'}</h1>
    <p className="gcc-muted">{desktopOnly ? 'This browser preview is locked. Sign in from the installed desktop app to use the launcher and shared social features.' : required && accountStatus === 'unauthorized' ? 'Your saved session is no longer valid. Sign in again to continue.' : required ? 'Sign in or create an account to unlock your launcher and shared social features.' : 'Sign in to connect to the communication service.'}</p>
    {register && <label>Username<input disabled={desktopOnly} autoComplete="username" minLength={3} maxLength={32} value={username} onChange={e => setUsername(e.target.value)} required /></label>}
    {register ? <label>Email<input disabled={desktopOnly} type="email" autoComplete="email" maxLength={254} value={email} onChange={e => setEmail(e.target.value)} required /></label> : <label>Email or username<input disabled={desktopOnly} autoComplete="username" maxLength={254} value={loginIdentity} onChange={e => setLoginIdentity(e.target.value)} required /></label>}
    <label>Password<input disabled={desktopOnly} autoComplete={register ? 'new-password' : 'current-password'} type="password" minLength={register ? 8 : 1} maxLength={128} value={password} onChange={e => setPassword(e.target.value)} required /></label>
    {register && <p className="gcc-muted">Use at least 8 characters.</p>}
    {error && <p role="alert" className="gcc-account-error">{error}</p>}
    <button className="gcc-primary-button" disabled={busy || desktopOnly}>{desktopOnly ? 'Open the desktop app to sign in' : busy ? 'Connecting…' : register ? 'Create account' : 'Sign in'}</button>
    {!register && <>
      <div className="gcc-account-divider" aria-hidden="true"><span>or</span></div>
      <button type="button" className="gcc-google-button" disabled={busy || desktopOnly} onClick={async () => { clearError(); try { await googleLogin(); onClose?.(); } catch { /* Store retains the useful API error. */ } }}>
        <span className="gcc-google-mark" aria-hidden="true">G</span>{busy ? 'Connecting…' : 'Continue with Google'}
      </button>
    </>}
    <button type="button" className="gcc-link-button" disabled={desktopOnly} onClick={() => { clearError(); setRegister(v => !v); }}>{register ? 'Already have an account? Sign in' : 'New here? Create an account'}</button>
  </form></div>;
}

export function UsernameSetup() {
  const [username, setUsername] = useState('');
  const busy = useCommunicationStore(s => s.loading);
  const chooseUsername = useCommunicationStore(s => s.chooseUsername);
  const error = useCommunicationStore(s => s.error);
  const clearError = useCommunicationStore(s => s.clearError);
  async function submit(event: FormEvent) {
    event.preventDefault();
    clearError();
    try { await chooseUsername(username); } catch { /* Store keeps the API validation or conflict message. */ }
  }
  return <main className="gcc-account-gate gcc-account-overlay">
    <form className="gcc-account-card" onSubmit={submit}>
      <div className="gcc-brand-mark">O</div><p className="gcc-eyebrow">PROFILE SETUP</p>
      <h1>Choose your unique username</h1>
      <p className="gcc-muted">This is your unique ID for friend requests and shared social features.</p>
      <label>Username<input autoFocus autoComplete="username" minLength={3} maxLength={32} pattern="[A-Za-z0-9_-]+" placeholder="your_gamer_id" value={username} onChange={event => setUsername(event.target.value)} required /></label>
      <p className="gcc-muted">Use 3–32 letters, numbers, underscores, or hyphens. Usernames are unique.</p>
      {error && <p role="alert" className="gcc-account-error">{error}</p>}
      <button className="gcc-primary-button" disabled={busy || username.trim().length < 3}>{busy ? 'Saving…' : 'Save username and continue'}</button>
    </form>
  </main>;
}
