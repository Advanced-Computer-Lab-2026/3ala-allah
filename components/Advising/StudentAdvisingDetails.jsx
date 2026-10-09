// Req 53: the advising details of a student selected from the list (any Advisor may open any
// advising student). The tabs show the information the other requirements allow:
//   Academic history (54) · Transcript (55-56) · Preferences (58) · Mandatory courses (61) · Advising info (59)
import React, { useState } from 'react';
import useApi from './useApi';
import { formatDate, formatGpa } from './api';
import { Badge, ErrorBox, Loading, Stat, Tabs } from './ui';
import AcademicHistory from './AcademicHistory';
import Transcript from './Transcript';
import PreferencesView from './PreferencesView';
import MandatoryCourses from './MandatoryCourses';
import AdvisingInfo from './AdvisingInfo';
import './advising.css';

const TABS = [
  { key: 'history', label: 'Academic history' },
  { key: 'transcript', label: 'Transcript' },
  { key: 'preferences', label: 'Preferences' },
  { key: 'mandatory', label: 'Mandatory courses' },
  { key: 'info', label: 'Advising info' },
];

export default function StudentAdvisingDetails({ studentId, onBack }) {
  const { data, error, loading, reload } = useApi(`/advising/students/${studentId}`);
  const [tab, setTab] = useState('history');

  return (
    <div className="adv-page">
      {onBack && <button className="adv-btn adv-btn-ghost adv-back" onClick={onBack}>← Back to advising students</button>}
      {loading && <Loading text="Loading student…" />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && (
        <>
          <div className="adv-header">
            <div>
              <h2>{data.student.fullName} {data.student.isMine && <Badge value="My student" tone="blue" />}</h2>
              <p className="adv-muted">
                <span className="adv-mono">{data.student.studentId}</span> · {data.student.email} · {data.student.major} · Semester {data.student.currentSemester ?? '—'}
              </p>
            </div>
            <div className="adv-header-status">
              <Badge value={data.student.workflowStatus} />
              <div className="adv-muted adv-small">Waiting on: {data.student.blockingStep}</div>
              <div className="adv-muted adv-small">Updated {formatDate(data.student.lastUpdated)}</div>
            </div>
          </div>
          <div className="adv-stats">
            <Stat label="Assigned advisor" value={data.student.assignedAdvisor?.fullName || 'Not assigned'} hint={data.student.assignedAdvisor?.email} />
            <Stat label="GPA" value={formatGpa(data.summary.gpa)} />
            <Stat label="Completed hours" value={data.summary.completedHours} />
            <Stat label="Major / semester" value={`${data.student.major} · ${data.student.currentSemester ?? '—'}`} />
            <Stat label="Allowed hours" value={data.summary.creditHourAllowance.allowed} />
            <Stat label="Advising reason" value={data.student.advisingReasonLabels.join(', ') || '—'} />
          </div>
          <Tabs tabs={TABS} active={tab} onChange={setTab} />
          {tab === 'history' && <AcademicHistory studentId={studentId} showSummary={false} />}
          {tab === 'transcript' && <Transcript studentId={studentId} />}
          {tab === 'preferences' && <PreferencesView studentId={studentId} />}
          {tab === 'mandatory' && <MandatoryCourses studentId={studentId} />}
          {tab === 'info' && <AdvisingInfo studentId={studentId} />}
        </>
      )}
    </div>
  );
}
