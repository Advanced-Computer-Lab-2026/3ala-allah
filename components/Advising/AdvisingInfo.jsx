// Req 59: advising reason, system-calculated credit-hour allowance, schedule status and
// bachelor-project eligibility (Advisor / Coordinator / Administrator).
import React from 'react';
import useApi from './useApi';
import { formatGpa } from './api';
import { Badge, ErrorBox, Loading, Stat } from './ui';
import './advising.css';

export default function AdvisingInfo({ studentId }) {
  const { data, error, loading, reload } = useApi(`/academic/${studentId}/advising-info`);
  if (loading) return <Loading text="Loading advising information…" />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!data) return null;
  const a = data.creditHourAllowance;
  const b = data.bachelorProject;

  return (
    <div className="adv-section">
      <div className="adv-stats">
        <Stat label="GPA" value={formatGpa(data.gpa)} />
        <Stat label="Allowed credit hours" value={a.allowed}
          hint={a.onProbation ? `Probation: 25% less than ${a.standard} (rounded up), no increase` : `Standard allowance`} />
        <Stat label="Schedule status" value={<Badge value={data.scheduleStatus} />} hint={`Waiting on: ${data.blockingStep}`} />
      </div>
      <div className="adv-card">
        <h3>Advising reason</h3>
        {data.advisingReasonLabels.length
          ? <ul className="adv-list">{data.advisingReasonLabels.map((l) => <li key={l}>{l}</li>)}</ul>
          : <p className="adv-muted">No advising reason was found in the academic record.</p>}
      </div>
      <div className="adv-card">
        <h3>Bachelor-project eligibility {b.eligible ? <Badge value="Eligible" tone="green" /> : <Badge value="Not eligible" tone="red" />}</h3>
        <p>{b.explanation}</p>
        {b.missingCourses.length > 0 && (
          <div className="adv-table-wrap"><table className="adv-table">
            <thead><tr><th>Code</th><th>Course</th><th>Semester</th><th>Status</th></tr></thead>
            <tbody>{b.missingCourses.map((m) => (
              <tr key={m.code}><td className="adv-mono">{m.code}</td><td>{m.name}</td><td>{m.semester}</td>
                <td>{m.status === 'NOT_TAKEN' ? <Badge value="Not taken" tone="grey" /> : <Badge value={m.status} />}</td></tr>))}
            </tbody>
          </table></div>
        )}
      </div>
    </div>
  );
}
