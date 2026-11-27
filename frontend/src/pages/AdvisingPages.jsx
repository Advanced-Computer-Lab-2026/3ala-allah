// Pages that combine the shared advisor-management components (../../components/AdvisorManagement).
import { useState } from 'react';
import AdvisorList from '../../../components/AdvisorManagement/AdvisorList';
import AssignAdvisor from '../../../components/AdvisorManagement/AssignAdvisor';
import MyAdvisor from '../../../components/AdvisorManagement/MyAdvisor';
import StudentPreferences from '../../../components/AdvisorManagement/StudentPreferences';
import { Page } from '../ui';
import './advising.css';

// Coordinator — Req 11, 12, 13 (add/remove advisors) and Req 14 (assign or reassign).
export function AdvisorsPage() {
  // Bumped whenever the advisor list changes, so the Assign form only offers advisors who are still in the system.
  const [version, setVersion] = useState(0);
  return (
    <Page title="Advisor management" subtitle="Add or remove advisors from the advising system, and assign an advisor to an advising student.">
      <div className="adv-page">
        <AdvisorList onChanged={() => setVersion((v) => v + 1)} />
        <AssignAdvisor version={version} />
      </div>
    </Page>
  );
}

// Advising Student — Req 15 (my advisor) and Req 57 (submit or update my preferences).
export function MyAdvisingPage() {
  return (
    <Page title="My advising" subtitle="Your assigned advisor, and the scheduling preferences your advisor sees while building your schedule.">
      <div className="adv-page">
        <MyAdvisor />
        <StudentPreferences />
      </div>
    </Page>
  );
}
