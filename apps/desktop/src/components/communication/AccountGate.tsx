import { useState, type FormEvent } from 'react';
import { useCommunicationStore } from '../../stores/useCommunicationStore';

export function AccountGate({ onClose }: { onClose: () => void }) {
  const [register, setRegister] = useState(false);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [loginIdentity, setLoginIdentity] = useState('');
  const [password, setPassword] = useState('');
  const busy = useCommunicationStore(s => s.loading);
  const login = useCommunicationStore(s => s.login);
  const create = useCommunicationStore(s => s.register);
  const error = useCommunicationStore(s => s.error);
  const clearError = useCommunicationStore(s => s.clearError);
  async function submit(e: FormEvent) { e.preventDefault(); clearError(); try { if (register) await create(username, email, password); else await login(loginIdentity, password); onClose(); } catch { /* Store retains the useful API error. */ } }
  return <div className="gcc-account-gate gcc-account-overlay" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><form className="gcc-account-card" onSubmit={submit}>
    <button type="button" className="gcc-account-close" onClick={onClose} aria-label="Close account sign in">×</button>
    <div className="gcc-brand-mark">O</div><p className="gcc-eyebrow">ONYX LUNCHER ACCOUNT</p>
    <h1>{register ? 'Create your account' : 'Welcome back'}</h1>
    <p className="gcc-muted">Sign in to connect to the communication service.</p>
    <p className="gcc-muted">You can close this and keep using the launcher without signing in.</p>
    {register && <label>Username<input autoComplete="username" minLength={3} maxLength={32} value={username} onChange={e => setUsername(e.target.value)} required /></label>}
    {register ? <label>Email<input type="email" autoComplete="email" maxLength={254} value={email} onChange={e => setEmail(e.target.value)} required /></label> : <label>Email or username<input autoComplete="username" maxLength={254} value={loginIdentity} onChange={e => setLoginIdentity(e.target.value)} required /></label>}
    <label>Password<input autoComplete={register ? 'new-password' : 'current-password'} type="password" minLength={register ? 8 : 1} maxLength={128} value={password} onChange={e => setPassword(e.target.value)} required /></label>
    {register && <p className="gcc-muted">Use at least 8 characters.</p>}
    {error && <p role="alert" className="gcc-account-error">{error}</p>}
    <button className="gcc-primary-button" disabled={busy}>{busy ? 'Connecting…' : register ? 'Create account' : 'Sign in'}</button>
    <button type="button" className="gcc-link-button" onClick={() => { clearError(); setRegister(v => !v); }}>{register ? 'Already have an account? Sign in' : 'New here? Create an account'}</button>
  </form></div>;
}
