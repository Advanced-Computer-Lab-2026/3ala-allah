// App shell: sign-in (Req 1), sign-out (Req 3) and a role-based menu over the shared pages in ../components.
import { useCallback, useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import api from './api/api';
import Login from './pages/Login';
import { AdvisorsPage, MyAdvisingPage } from './pages/AdvisingPages';
import { AdvisorDirectoryPage, StudentDirectoryPage } from './pages/StaffPages';
import { MyRecordPage, MySchedulePage, SwapGroupsPage, WalletPage } from './pages/StudentPages';
import Profile from '../../components/Account/Profile';
import Notifications from '../../components/Account/Notifications';
import AdminUserManagement from '../../components/Account/AdminUserManagement';
import TermsPage from '../../components/Catalogue/TermsPage';
import CourseCataloguePage from '../../components/Catalogue/CourseCataloguePage';
import CourseOfferingsPage from '../../components/Offerings/CourseOfferingsPage';
import StandardSchedulesPage from '../../components/Offerings/StandardSchedulesPage';

const ROLE_LABEL = { ADMIN: 'Administrator', COORDINATOR: 'Coordinator', ADVISOR: 'Advisor', STUDENT: 'Student' };

/** The pages each role can open. `element` receives the signed-in user. */
function pagesFor(user) {
  const common = [
    { path: '/profile', label: 'Profile', element: <Profile /> },
    { path: '/notifications', label: 'Notifications', element: <Notifications /> },
  ];
  switch (user.role) {
    case 'ADMIN':
      return [...common,
        { path: '/students', label: 'Students', element: <StudentDirectoryPage role="ADMIN" /> },
        { path: '/admin/users', label: 'Users', element: <AdminUserManagement /> },
        { path: '/terms', label: 'Terms', element: <TermsPage /> },
        { path: '/catalogue', label: 'Catalogue', element: <CourseCataloguePage /> },
        { path: '/offerings', label: 'Offerings', element: <CourseOfferingsPage role="ADMIN" /> },
        { path: '/schedules', label: 'Standard schedules', element: <StandardSchedulesPage role="ADMIN" /> },
      ];
    case 'COORDINATOR':
      return [...common,
        { path: '/students', label: 'Students', element: <StudentDirectoryPage role="COORDINATOR" /> },
        { path: '/advisors', label: 'Advisors', element: <AdvisorsPage /> },
        { path: '/schedules', label: 'Standard schedules', element: <StandardSchedulesPage role="COORDINATOR" /> },
        { path: '/offerings', label: 'Offerings', element: <CourseOfferingsPage role="COORDINATOR" /> },
      ];
    case 'ADVISOR':
      return [...common,
        { path: '/advising-students', label: 'Advising students', element: <AdvisorDirectoryPage /> },
        { path: '/offerings', label: 'Offerings', element: <CourseOfferingsPage role="ADVISOR" /> },
        { path: '/schedules', label: 'Standard schedules', element: <StandardSchedulesPage role="ADVISOR" /> },
      ];
    default: // STUDENT
      return user.studentType === 'ADVISING'
        ? [...common,
          { path: '/schedule', label: 'My schedule', element: <MySchedulePage /> },
          { path: '/record', label: 'Academic record', element: <MyRecordPage /> },
          { path: '/my-advising', label: 'My advising', element: <MyAdvisingPage /> },
          { path: '/wallet', label: 'Wallet', element: <WalletPage /> },
        ]
        : [...common,
          { path: '/schedule', label: 'My schedule', element: <MySchedulePage /> },
          { path: '/swap-groups', label: 'Swap groups', element: <SwapGroupsPage /> },
        ];
  }
}

export default function App() {
  const [user, setUser] = useState(undefined); // undefined = checking the session, null = signed out

  const loadSession = useCallback(async () => {
    try {
      const { data } = await api.get('/users/profile');
      setUser({ name: data.full_name, email: data.guc_email, role: data.role, studentType: data.student_profile?.student_type ?? null });
    } catch {
      setUser(null);
    }
  }, []);

  useEffect(() => { loadSession(); }, [loadSession]);

  const signOut = async () => {
    try { await api.post('/auth/logout', {}); } catch { /* the session may already be gone */ }
    setUser(null);
  };

  if (user === undefined) return <p className="p-6 text-gray-500">Loading…</p>;
  if (user === null) return <Login onSignedIn={loadSession} />;

  const pages = pagesFor(user);
  return (
    <>
      <nav className="flex flex-wrap items-center gap-x-5 gap-y-2 bg-gray-900 px-6 py-3 text-sm text-gray-300">
        <span className="font-semibold text-white">GUC Scheduling</span>
        {pages.map((p) => (
          <NavLink key={p.path} to={p.path}
            className={({ isActive }) => (isActive ? 'font-medium text-white underline underline-offset-4' : 'hover:text-white')}>
            {p.label}
          </NavLink>
        ))}
        <span className="ml-auto text-xs text-gray-400">{user.name} · {ROLE_LABEL[user.role] ?? user.role}</span>
        <button onClick={signOut} className="rounded bg-gray-700 px-3 py-1 text-xs font-medium text-white hover:bg-gray-600">Log out</button>
      </nav>
      <Routes>
        {pages.map((p) => <Route key={p.path} path={p.path} element={p.element} />)}
        <Route path="*" element={<Navigate to="/profile" replace />} />
      </Routes>
    </>
  );
}
