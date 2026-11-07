// Req 1: sign in with a GUC email and password (the API sets an HttpOnly session cookie).
// Req 2: reset a forgotten password with a one-time code sent to the GUC email.
import { useState } from 'react';
import api, { errorMessage } from '../api/api';

const input = 'mb-4 w-full rounded border border-gray-300 bg-white px-3 py-2 text-sm placeholder:text-gray-400 hover:border-gray-400';
const label = 'mb-1 block text-sm font-medium text-gray-700';
const primary = 'w-full rounded bg-primary-600 py-2.5 text-sm font-medium text-white hover:bg-primary-500 active:bg-primary-700 disabled:opacity-50';
const link = 'text-sm font-medium text-primary-700 hover:underline';

export default function Login({ onSignedIn }) {
  const [mode, setMode] = useState('login'); // 'login' | 'forgot' | 'reset'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const go = (next) => { setMode(next); setError(''); setNotice(''); };
  const run = async (fn) => {
    setBusy(true); setError('');
    try { await fn(); } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };

  const signIn = (e) => { e.preventDefault(); run(async () => {
    await api.post('/auth/login', { email: email.trim(), password });
    await onSignedIn();
  }); };

  const sendCode = (e) => { e.preventDefault(); run(async () => {
    const { data } = await api.post('/auth/forgot-password', { email: email.trim() });
    setMode('reset'); setNotice(data.message);
  }); };

  const reset = (e) => {
    e.preventDefault();
    if (newPassword !== confirm) { setError('The two passwords do not match.'); return; }
    run(async () => {
      const { data } = await api.post('/auth/reset-password', { email: email.trim(), code: code.trim(), newPassword });
      setPassword(''); setCode(''); setNewPassword(''); setConfirm('');
      setMode('login'); setNotice(data.message);
    });
  };

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm rounded-lg border border-gray-200 bg-white p-7 shadow-elev-3">
        <div aria-hidden="true" className="mb-4 grid h-10 w-10 place-items-center rounded bg-primary-600 text-base font-bold text-white">G</div>
        <h1 className="mb-1 text-2xl font-bold tracking-tight text-gray-900">GUC Scheduling & Advising</h1>

        {notice && <p role="status" className="mb-4 rounded border border-success-border bg-success-bg px-3 py-2 text-sm text-success-text">{notice}</p>}

        {mode === 'login' && (
          <form onSubmit={signIn}>
            <p className="mb-5 text-sm text-gray-500">Sign in with your existing GUC account.</p>
            <label className={label} htmlFor="email">GUC email</label>
            <input id="email" type="email" autoComplete="username" required value={email}
              onChange={(e) => setEmail(e.target.value)} placeholder="you@student.guc.edu.eg" className={input} />
            <label className={label} htmlFor="password">Password</label>
            <input id="password" type="password" autoComplete="current-password" required value={password}
              onChange={(e) => setPassword(e.target.value)} className={input} />
            {error && <p className="mb-3 text-sm text-error-text" role="alert">{error}</p>}
            <button disabled={busy} className={primary}>{busy ? 'Signing in…' : 'Sign in'}</button>
            <div className="mt-4 text-center"><button type="button" className={link} onClick={() => go('forgot')}>Forgot your password?</button></div>
          </form>
        )}

        {mode === 'forgot' && (
          <form onSubmit={sendCode}>
            <p className="mb-5 text-sm text-gray-500">We will send a one-time code to your GUC email. It expires after 10 minutes.</p>
            <label className={label} htmlFor="reset-email">GUC email</label>
            <input id="reset-email" type="email" autoComplete="username" required value={email}
              onChange={(e) => setEmail(e.target.value)} className={input} />
            {error && <p className="mb-3 text-sm text-error-text" role="alert">{error}</p>}
            <button disabled={busy} className={primary}>{busy ? 'Sending…' : 'Send reset code'}</button>
            <div className="mt-4 flex justify-between">
              <button type="button" className={link} onClick={() => go('login')}>Back to sign in</button>
              <button type="button" className={link} onClick={() => go('reset')}>I already have a code</button>
            </div>
          </form>
        )}

        {mode === 'reset' && (
          <form onSubmit={reset}>
            <p className="mb-5 text-sm text-gray-500">Enter the six-digit code from your email and choose a new password.</p>
            <label className={label} htmlFor="verify-email">GUC email</label>
            <input id="verify-email" type="email" autoComplete="username" required value={email}
              onChange={(e) => setEmail(e.target.value)} className={input} />
            <label className={label} htmlFor="code">Six-digit code</label>
            <input id="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code}
              onChange={(e) => setCode(e.target.value)} className={input} />
            <label className={label} htmlFor="new-password">New password</label>
            <input id="new-password" type="password" autoComplete="new-password" minLength={12} required value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)} className={`${input} mb-1`} />
            <p className="mb-4 text-xs text-gray-500">At least 12 characters.</p>
            <label className={label} htmlFor="confirm-password">Confirm new password</label>
            <input id="confirm-password" type="password" autoComplete="new-password" minLength={12} required value={confirm}
              onChange={(e) => setConfirm(e.target.value)} className={input} />
            {error && <p className="mb-3 text-sm text-error-text" role="alert">{error}</p>}
            <button disabled={busy} className={primary}>{busy ? 'Saving…' : 'Reset password'}</button>
            <div className="mt-4 flex justify-between">
              <button type="button" className={link} onClick={() => go('login')}>Back to sign in</button>
              <button type="button" className={link} onClick={() => go('forgot')}>Send a new code</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
