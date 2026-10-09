// Req 54: academic history — completed courses with grades, current courses, remaining courses,
// plus Advisor, major, GPA, completed hours and current semester.
// studentId = "me" for the logged-in Advising Student, or a student id for Advisors/Coordinators.
// showSummary=false hides the summary cards (the details page already shows them in its header).
import React from 'react';
import useApi from './useApi';
import { formatGpa } from './api';
import { Badge, Empty, ErrorBox, Loading, Stat } from './ui';
import './advising.css';

export default function AcademicHistory({ studentId = 'me', showSummary = true }) {
  const { data, error, loading, reload } = useApi(`/academic/${studentId}/history`);
  if (loading) return <Loading text="Loading academic history…" />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!data) return null;
  const { student, summary, completed, current, remaining } = data;

  return (
    <div className="adv-section">
      {showSummary && <div className="adv-stats">
        <Stat label="Advisor" value={student.advisor ? student.advisor.fullName : 'Not assigned'} hint={student.advisor?.email} />
        <Stat label="Major" value={student.major} />
        <Stat label="Current semester" value={student.currentSemester} />
        <Stat label="GPA" value={formatGpa(summary.gpa)} hint={summary.onProbation ? 'Probation (GPA ≥ 3.70)' : 'GUC scale: 0.7 best'} />
        <Stat label="Completed hours" value={summary.completedHours} />
        <Stat label="Remaining hours" value={summary.remainingHours} />
      </div>}

      <div className="adv-card">
        <h3>Completed courses <span className="adv-count">{completed.length}</span></h3>
        {completed.length === 0 ? <Empty text="No completed courses yet." /> : (
          <div className="adv-table-wrap"><table className="adv-table">
            <thead><tr><th>Code</th><th>Course</th><th>Hours</th><th>Grade</th><th>Points</th><th>Taken</th></tr></thead>
            <tbody>{completed.map((c) => (
              <tr key={c.code}>
                <td className="adv-mono">{c.code}</td><td>{c.name}</td><td>{c.creditHours}</td>
                <td className="adv-strong">{c.grade}</td><td>{formatGpa(c.gradePoints)}</td>
                <td>{c.seasonLabel} {c.academicYear}{c.attempt !== 'REGULAR' && <span className="adv-muted"> · {c.attemptLabel}</span>}</td>
              </tr>))}
            </tbody>
          </table></div>
        )}
      </div>

      <div className="adv-card">
        <h3>Current courses <span className="adv-count">{current.length}</span> <span className="adv-muted adv-small">{summary.currentHours} hours</span></h3>
        {current.length === 0 ? <Empty text="No courses in progress." /> : (
          <div className="adv-table-wrap"><table className="adv-table">
            <thead><tr><th>Code</th><th>Course</th><th>Hours</th><th>Term</th><th></th></tr></thead>
            <tbody>{current.map((c) => (
              <tr key={c.code}>
                <td className="adv-mono">{c.code}</td><td>{c.name}</td><td>{c.creditHours}</td>
                <td>{c.seasonLabel} {c.academicYear}</td><td>{c.isRetake && <Badge value="Retake" tone="amber" />}</td>
              </tr>))}
            </tbody>
          </table></div>
        )}
      </div>

      <div className="adv-card">
        <h3>Remaining courses <span className="adv-count">{remaining.length}</span></h3>
        {remaining.length === 0 ? <Empty text="All study-plan courses are completed or in progress." /> : (
          <div className="adv-table-wrap"><table className="adv-table">
            <thead><tr><th>Code</th><th>Course</th><th>Hours</th><th>Plan sem.</th><th>Prerequisites</th><th>Offered in</th><th>Previous result</th></tr></thead>
            <tbody>{remaining.map((c, i) => (
              <tr key={c.code || `elective-${i}`}>
                <td className="adv-mono">{c.code || '—'}</td><td>{c.name}</td><td>{c.creditHours}</td><td>{c.semester}</td>
                <td>{c.prerequisites.length === 0 ? <span className="adv-muted">None</span> : c.prerequisites.map((p) => (
                  <span key={p.code} className={`adv-prereq ${p.met ? 'adv-prereq-met' : 'adv-prereq-missing'}`}
                    title={p.met ? 'Completed' : 'Not completed yet'}>{p.code}</span>))}
                </td>
                <td>{c.offeringSeasonLabel}</td>
                <td>{c.previousResult ? <Badge value={c.previousResult} /> : <span className="adv-muted">Not taken</span>}</td>
              </tr>))}
            </tbody>
          </table></div>
        )}
      </div>
    </div>
  );
}
