// Pages that combine the shared advisor-management components (../../components/AdvisorManagement).
import AdvisorList from '../../../components/AdvisorManagement/AdvisorList';
import AssignAdvisor from '../../../components/AdvisorManagement/AssignAdvisor';
import MyAdvisor from '../../../components/AdvisorManagement/MyAdvisor';
import StudentPreferences from '../../../components/AdvisorManagement/StudentPreferences';
import './advising.css';

// Coordinator — Req 11, 12, 13 (add/remove advisors) and Req 14 (assign or reassign).
export function AdvisorsPage() {
  return (
    <div className="adv-page">
      <h1>Advisor management</h1>
      <AdvisorList />
      <AssignAdvisor />
    </div>
  );
}

// Advising Student — Req 15 (my advisor) and Req 57 (submit or update my preferences).
export function MyAdvisingPage() {
  return (
    <div className="adv-page">
      <h1>My advising</h1>
      <MyAdvisor />
      <StudentPreferences />
    </div>
  );
}
