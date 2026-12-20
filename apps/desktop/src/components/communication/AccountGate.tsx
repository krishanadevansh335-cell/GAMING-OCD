import { useState, type FormEvent } from 'react';
import { useCommunicationStore } from '../../stores/useCommunicationStore';

export function AccountGate() {
  const [register, setRegister] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const busy = useCommunicationStore(s => s.loading);
  const login = useCommunicationStore(s => s.login);
  const create = useCommunicationStore(s => s.register);
  const error = useCommunicationStore(s => s.error);
  const clearError = useCommunicationStore(s => s.clearError);
  async function submit(e: FormEvent) { e.preventDefault(); clearError(); try { if (register) await create(username, password); else await login(username, password); } catch { /* Store retains the useful API error. */ } }
  return <div className="gcc-account-gate"><form className="gcc-account-card" onSubmit={submit}>
    <div className="gcc-brand-mark">G</div><p className="gcc-eyebrow">GAMING-OCD ACCOUNT</p>
    <h1>{register ? 'Create your account' : 'Welcome back'}</h1>
    <p className="gcc-muted">Sign in to connect to the communication service.</p>
    <label>Username<input autoComplete="username" minLength={3} maxLength={32} value={username} onChange={e => setUsername(e.target.value)} required /></label>
    <label>Password<input autoComplete={register ? 'new-password' : 'current-password'} type="password" minLength={register ? 12 : 1} maxLength={128} value={password} onChange={e => setPassword(e.target.value)} required /></label>
    {error && <p role="alert" className="gcc-account-error">{error}</p>}
    <button className="gcc-primary-button" disabled={busy}>{busy ? 'Connecting…' : register ? 'Create account' : 'Sign in'}</button>
    <button type="button" className="gcc-link-button" onClick={() => { clearError(); setRegister(v => !v); }}>{register ? 'Already have an account? Sign in' : 'New here? Create an account'}</button>
  </form></div>;
}
