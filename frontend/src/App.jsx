// Person 9 owns the real router/layout. This minimal one exists so Person 8's pages run on their own.
import { Navigate, Route, Routes, Link } from 'react-router-dom';
import { useAuth } from './auth/AuthContext';
import AdvisingStudentsPage from './pages/AdvisingStudentsPage';
import StudentDetailsPage from './pages/StudentDetailsPage';
import MyAcademicRecordPage from './pages/MyAcademicRecordPage';
import DevLoginPage from './pages/DevLoginPage';

function Protected({ roles, children }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (!roles.includes(user.role)) return <main className="page"><p role="alert" className="notice notice-error">You do not have access to this page.</p></main>;
  return children;
}

export default function App() {
  const { user, logout } = useAuth();
  const home = user?.role === 'ADVISOR' ? '/advisor/students' : user?.role === 'STUDENT' ? '/my-academic-record' : '/login';
  return (
    <>
      <header className="topbar">
        <Link to="/" className="brand">GUC Advising</Link>
        {user && (
          <nav aria-label="Main">
            {user.role === 'ADVISOR' && <Link to="/advisor/students">Advising students</Link>}
            {user.role === 'STUDENT' && <Link to="/my-academic-record">My academic record</Link>}
            <span className="who">{user.fullName}</span>
            <button type="button" className="btn btn-quiet" onClick={logout}>Log out</button>
          </nav>
        )}
      </header>
      <Routes>
        <Route path="/login" element={<DevLoginPage />} />
        <Route path="/advisor/students" element={<Protected roles={['ADVISOR']}><AdvisingStudentsPage /></Protected>} />
        <Route path="/advisor/students/:id" element={<Protected roles={['ADVISOR']}><StudentDetailsPage /></Protected>} />
        <Route path="/my-academic-record" element={<Protected roles={['STUDENT']}><MyAcademicRecordPage /></Protected>} />
        <Route path="*" element={<Navigate to={home} replace />} />
      </Routes>
    </>
  );
}
