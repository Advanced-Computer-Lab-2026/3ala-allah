// STUB - Person 1 owns login (Req 1-3). Person 8's pages only need this CONTRACT:
//   useAuth() -> { user: { id, role, fullName } | null, token: string | null, login(email, password), logout() }
// On merge, delete this file and change the import path in the files that use it to Person 1's AuthContext.
import { createContext, useContext, useState } from 'react';
import axios from 'axios';

const AuthContext = createContext(null);
const KEY = 'guc-auth';

export function AuthProvider({ children }) {
  const [auth, setAuth] = useState(() => {
    try { return JSON.parse(localStorage.getItem(KEY)) || { token: null, user: null }; } catch { return { token: null, user: null }; }
  });

  const login = async (email, password) => {
    // Assumed shape of Person 1's endpoint: POST /api/auth/login -> { token, user: { id, role, fullName } }
    const { data } = await axios.post('/api/auth/login', { email, password });
    localStorage.setItem(KEY, JSON.stringify(data));
    setAuth(data);
  };
  const logout = () => { localStorage.removeItem(KEY); setAuth({ token: null, user: null }); };

  return <AuthContext.Provider value={{ ...auth, login, logout }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
