// STUB so Person 8 can test alone. Delete on merge - Person 1's login page replaces it.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { errorMessage } from '../api/client';

export default function DevLoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('seed.advisor1@guc.edu.eg');
  const [password, setPassword] = useState('Password123!');
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    try { await login(email, password); navigate('/'); } catch (err) { setError(errorMessage(err)); }
  };

  return (
    <main className="page narrow">
      <h1>Log in</h1>
      <form onSubmit={submit} className="panel stack">
        <div className="field"><label htmlFor="email">GUC email</label><input id="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <div className="field"><label htmlFor="pw">Password</label><input id="pw" type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
        {error && <p role="alert" className="notice notice-error">{error}</p>}
        <button className="btn btn-primary" type="submit">Log in</button>
      </form>
    </main>
  );
}
