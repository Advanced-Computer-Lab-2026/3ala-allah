import ScheduleActivityPage from './pages/ScheduleActivityPage';
import SemesterStandingPage from './pages/SemesterStandingPage';
// App shell: sign-in (Req 1), sign-out (Req 3) and a role-based menu over the shared pages in ../components.
import { useCallback, useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import api from './api/api';
import Login from './pages/Login';
import { AdvisorsPage, MyAdvisingPage } from './pages/AdvisingPages';
import { AdvisorDirectoryPage, StudentDirectoryPage } from './pages/StaffPages';
import { MyRecordPage, MySchedulePage, SwapGroupsPage, WalletPage } from './pages/StudentPages';
import GradeCalculatorPage from './pages/GradeCalculatorPage';
import { FinancialRecordsPage, MyPaymentsPage } from './pages/FinancePages';
import { AdvisorExtraHoursPage, CoordinatorExtraHoursPage, SandboxGatewayPage, StudentExtraHoursPage } from './pages/ExtraHoursPages';
import { AdvisorExitExamsPage, ExitExamReviewPage } from './pages/GraduationPages';
import { AdvisorGraduationPlansPage } from './pages/GraduationPlanPages';
import { CoordinatorPlansPage } from './pages/GraduationReviewPages';
import { StudentGraduationPage } from './pages/StudentGraduationPage';
import { SlotChangeRequestsPage } from './pages/SlotChangePages';
import { PendingWorkPage } from './pages/DashboardPages';
import { StudyCoachPage } from './pages/StudyCoachPages';
import Profile from '../../components/Account/Profile';
import Notifications from '../../components/Account/Notifications';
import AdminUserManagement from '../../components/Account/AdminUserManagement';
import TermsPage from '../../components/Catalogue/TermsPage';
import CourseCataloguePage from '../../components/Catalogue/CourseCataloguePage';
import CourseOfferingsPage from '../../components/Offerings/CourseOfferingsPage';
import StandardSchedulesPage from '../../components/Offerings/StandardSchedulesPage';
import {AdvisingWorkspaceHomePage,StudentAdvisingPage,} from './pages/AdvisingWorkspacePages';
import {RemovalRequestsPage,RemovalRequestDetailsPage,} from './pages/MandatoryRemovalPages';
import { StudyPartnersPage } from './pages/StudyPartnersPage'; // Sprint 3, Feature 4
import { ConflictReviewPage, StudentConflictsPage } from './pages/ConflictRequestPages'; // Sprint 3, Feature 5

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
        { path: '/semester-standing', label: 'Semester standing', element: <SemesterStandingPage /> },
        { path: '/admin/users', label: 'Users', element: <AdminUserManagement /> },
        { path: '/terms', label: 'Terms', element: <TermsPage /> },
        { path: '/catalogue', label: 'Catalogue', element: <CourseCataloguePage /> },
        { path: '/offerings', label: 'Offerings', element: <CourseOfferingsPage role="ADMIN" /> },
        { path: '/schedules', label: 'Standard schedules', element: <StandardSchedulesPage role="ADMIN" /> },
        { path: '/financial-records', label: 'Financial records', element: <FinancialRecordsPage /> },
        { path: '/schedule-activity', label: 'Schedule activity', element: <ScheduleActivityPage /> },
        { path: '/advising-workspace', label: 'Advising workspace', element: <AdvisingWorkspaceHomePage /> },
{ path: '/advising-workspace/:studentId', label: 'Student advising', element: <StudentAdvisingPage role="ADMIN" /> },
      ];
    case 'COORDINATOR':
      return [...common,
        { path: '/pending-work', label: 'Pending work', element: <PendingWorkPage /> },
        { path: '/students', label: 'Students', element: <StudentDirectoryPage role="COORDINATOR" /> },
        { path: '/advisors', label: 'Advisors', element: <AdvisorsPage /> },
        { path: '/slot-changes', label: 'Slot changes', element: <SlotChangeRequestsPage role="COORDINATOR" /> },
        { path: '/conflict-requests', label: 'Class conflicts', element: <ConflictReviewPage /> }, // Sprint 3, Feature 5
        { path: '/schedules', label: 'Standard schedules', element: <StandardSchedulesPage role="COORDINATOR" /> },
        { path: '/offerings', label: 'Offerings', element: <CourseOfferingsPage role="COORDINATOR" /> },
        { path: '/extra-hours', label: 'Extra-hours requests', element: <CoordinatorExtraHoursPage /> },
        { path: '/financial-records', label: 'Financial records', element: <FinancialRecordsPage /> },
        { path: '/schedule-activity', label: 'Schedule activity', element: <ScheduleActivityPage /> },
        { path: '/graduation-plans', label: 'Graduation plans', element: <CoordinatorPlansPage /> },
        { path: '/exit-exams', label: 'Exit exams', element: <ExitExamReviewPage /> },
        { path: '/removal-requests', label: 'Removal requests', element: <RemovalRequestsPage role="COORDINATOR" /> },
        { path: '/removal-requests/:id', label: 'Request details', element: <RemovalRequestDetailsPage role="COORDINATOR" /> },
        // Req 60, 63, 70 are Advisor / Coordinator actions; the backend (routes/advisingRoutes.js) already allows both.
        { path: '/advising-workspace', label: 'Advising workspace', element: <AdvisingWorkspaceHomePage /> },
        { path: '/advising-workspace/:studentId', label: 'Student advising', element: <StudentAdvisingPage role="COORDINATOR" /> },
      ];

    case 'ADVISOR':
      return [...common,
        { path: '/advising-students', label: 'Advising students', element: <AdvisorDirectoryPage /> },
        { path: '/slot-changes', label: 'Slot changes', element: <SlotChangeRequestsPage role="ADVISOR" /> },
        { path: '/conflict-requests', label: 'Class conflicts', element: <ConflictReviewPage /> }, // Sprint 3, Feature 5
        { path: '/extra-hours', label: 'Extra-hours requests', element: <AdvisorExtraHoursPage /> },
        { path: '/graduation-plans', label: 'Graduation plans', element: <AdvisorGraduationPlansPage /> },
        { path: '/exit-exams', label: 'Exit exams', element: <AdvisorExitExamsPage /> },
        { path: '/offerings', label: 'Offerings', element: <CourseOfferingsPage role="ADVISOR" /> },
        { path: '/schedules', label: 'Standard schedules', element: <StandardSchedulesPage role="ADVISOR" /> },
        { path: '/advising-workspace', label: 'Advising workspace', element: <AdvisingWorkspaceHomePage /> },
        { path: '/advising-workspace/:studentId', label: 'Student advising', element: <StudentAdvisingPage role="ADVISOR" /> },
        { path: '/removal-requests', label: 'Removal requests', element: <RemovalRequestsPage role="ADVISOR" /> },
        { path: '/removal-requests/:id', label: 'Request details', element: <RemovalRequestDetailsPage role="ADVISOR" /> },
      ];

    default: // STUDENT
      return user.studentType === 'ADVISING'
        ? [...common,
          { path: '/schedule', label: 'My schedule', element: <MySchedulePage /> },
          { path: '/grade-calculator', label: 'Grade calculator', element: <GradeCalculatorPage /> },
          { path: '/record', label: 'Academic record', element: <MyRecordPage /> },
          { path: '/my-advising', label: 'My advising', element: <MyAdvisingPage /> },
          { path: '/study-coach', label: 'Study coach', element: <StudyCoachPage /> }, // Sprint 3, Feature 2
          { path: '/graduation', label: 'Graduation plan', element: <StudentGraduationPage /> },
          { path: '/extra-hours', label: 'Extra hours', element: <StudentExtraHoursPage /> },
          // The simulated payment-gateway page (Req 91, 93): reachable only through "Continue to the payment gateway", not in the menu.
          { path: '/gateway/:requestId/:sessionId', label: 'Payment gateway', hidden: true, element: <SandboxGatewayPage /> },
          { path: '/wallet', label: 'Wallet', element: <WalletPage /> },
          { path: '/payments', label: 'Extra-hours payments', element: <MyPaymentsPage /> },
          { path: '/study-partners', label: 'Study partners', element: <StudyPartnersPage /> }, // Sprint 3, Feature 4
          { path: '/conflicts', label: 'Class conflicts', element: <StudentConflictsPage /> }, // Sprint 3, Feature 5
        ]
        : [...common,
          { path: '/schedule', label: 'My schedule', element: <MySchedulePage /> },
          { path: '/grade-calculator', label: 'Grade calculator', element: <GradeCalculatorPage /> },
          { path: '/swap-groups', label: 'Swap groups', element: <SwapGroupsPage /> },
          { path: '/conflicts', label: 'Class conflicts', element: <StudentConflictsPage /> }, // Sprint 3, Feature 5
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
      {/* Styleguide "Tabs": white bar, active page underlined in the teal primary. */}
      <header className="sticky top-0 z-10 border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-1 px-4 sm:px-6">
          <span className="flex items-center gap-2 py-3 text-[15px] font-bold tracking-tight text-gray-900">
            <span aria-hidden="true" className="grid h-7 w-7 place-items-center rounded bg-primary-600 text-xs font-bold text-white">G</span>
            GUC Scheduling
          </span>
          <div className="ml-auto flex items-center gap-3 py-2">
            <span className="text-right text-xs leading-tight text-gray-600">
              <span className="block font-medium text-gray-900">{user.name}</span>
              {ROLE_LABEL[user.role] ?? user.role}
            </span>
            <button onClick={signOut} className="rounded border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-800 hover:bg-gray-100">Log out</button>
          </div>
<nav className="-mb-px flex w-full flex-wrap gap-x-5 text-sm">
  {pages.filter((p) => !p.hidden && !p.path.includes('/:')).map((p) => (
    <NavLink
      key={p.path}
      to={p.path}
      className={({ isActive }) =>
        `border-b-2 py-3 ${isActive
          ? 'border-primary-600 font-medium text-primary-700'
          : 'border-transparent text-gray-600 hover:text-gray-900'}`
      }
    >
      {p.label}
    </NavLink>
  ))}
</nav>

        </div>
      </header>
      <Routes>
        {pages.map((p) => <Route key={p.path} path={p.path} element={p.element} />)}
        <Route path="*" element={<Navigate to="/profile" replace />} />
      </Routes>
    </>
  );
}
