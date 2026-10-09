import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { getStudentDetails } from '../api/students';
import { errorMessage } from '../api/client';
import StatusBadge from '../components/StatusBadge';
import AcademicHistoryView from '../components/record/AcademicHistoryView';
import TranscriptView from '../components/record/TranscriptView';
import { REASON, REQUEST_TYPE, formatDateTime } from '../utils/format';

const TABS = [
  { id: 'overview', label: 'Advising details' },
  { id: 'history', label: 'Academic history' },
  { id: 'transcript', label: 'Transcript' },
];

// Req 53 (open the student) + hosts Req 54-56 for advisors.
export default function StudentDetailsPage() {
  const { id } = useParams();
  const { state } = useLocation();
  const [tab, setTab] = useState('overview');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setData(null); setError('');
    getStudentDetails(id).then((d) => alive && setData(d)).catch((e) => alive && setError(errorMessage(e)));
    return () => { alive = false; };
  }, [id]);

  const back = `/advisor/students${state?.from || ''}`;

  return (
    <main className="page">
      <Link to={back} className="back-link">Back to advising students</Link>

      {error && <p role="alert" className="notice notice-error">{error}</p>}
      {!data && !error && <p className="muted" aria-live="polite">Loading student...</p>}

      {data && (
        <>
          <header className="student-head">
            <div>
              <h1>{data.student.fullName}</h1>
              <p>{data.student.studentId} - {data.student.email}</p>
            </div>
            <StatusBadge status={data.advising.workflowStatus} />
          </header>

          <div role="tablist" aria-label="Student sections" className="tabs">
            {TABS.map((t) => (
              <button key={t.id} role="tab" id={`tab-${t.id}`} aria-selected={tab === t.id} aria-controls={`panel-${t.id}`}
                className={tab === t.id ? 'tab on' : 'tab'} onClick={() => setTab(t.id)}>{t.label}</button>
            ))}
          </div>

          <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="panel">
            {tab === 'overview' && (
              <dl className="facts wide">
                <div><dt>Major</dt><dd>{data.student.major}</dd></div>
                <div><dt>Current semester</dt><dd>{data.student.currentSemester}</dd></div>
                <div><dt>Academic standing</dt><dd>{data.student.academicStanding}</dd></div>
                <div><dt>Assigned advisor</dt><dd>{data.student.advisor ? <>{data.student.advisor.fullName}<small>{data.student.advisor.email}</small></> : 'Not assigned'}</dd></div>
                <div><dt>Advising reasons</dt><dd>{data.advising.reasons.length ? data.advising.reasons.map((r) => REASON[r]).join(', ') : 'None recorded'}</dd></div>
                <div><dt>Blocking step</dt><dd>{data.advising.blockingStep || 'Nothing blocking'}</dd></div>
                <div><dt>Pending requests</dt><dd>{data.advising.pendingRequestTypes.length ? data.advising.pendingRequestTypes.map((t) => REQUEST_TYPE[t]).join(', ') : 'None'}</dd></div>
                <div><dt>Last update</dt><dd>{formatDateTime(data.advising.lastUpdate)}</dd></div>
                <div><dt>GPA</dt><dd className="big">{data.academicSummary.gpa ?? '-'}<small>1.0 is the best grade</small></dd></div>
                <div><dt>Completed hours</dt><dd className="big">{data.academicSummary.completedHours}</dd></div>
                <div><dt>Failed courses</dt><dd className="big">{data.academicSummary.failedCourses}</dd></div>
                <div><dt>Unattended courses</dt><dd className="big">{data.academicSummary.unattendedCourses}</dd></div>
              </dl>
            )}
            {tab === 'history' && <AcademicHistoryView studentRef={id} />}
            {tab === 'transcript' && <TranscriptView studentRef={id} />}
          </div>
        </>
      )}
    </main>
  );
}
