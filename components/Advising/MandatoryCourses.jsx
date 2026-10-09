// Req 61: failed and unattended courses shown as mandatory-course candidates (Advisor / Coordinator).
import React from 'react';
import useApi from './useApi';
import { Badge, Empty, ErrorBox, Loading } from './ui';
import './advising.css';

export default function MandatoryCourses({ studentId }) {
  const { data, error, loading, reload } = useApi(`/academic/${studentId}/mandatory-courses`);
  if (loading) return <Loading text="Loading mandatory courses…" />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!data) return null;

  return (
    <div className="adv-card">
      <h3>Mandatory-course candidates <span className="adv-muted adv-small">{data.totalMandatoryHours} mandatory hours</span></h3>
      <p className="adv-muted adv-small">Failed and unattended courses are mandatory in the next schedule unless a removal has been approved.</p>
      {data.courses.length === 0 ? <Empty text="No failed or unattended courses." /> : (
        <div className="adv-table-wrap"><table className="adv-table">
          <thead><tr><th>Code</th><th>Course</th><th>Hours</th><th>Reason</th><th>Last attempt</th><th>Failed attempts</th><th>Offered in</th><th>Prerequisites</th><th>Status</th></tr></thead>
          <tbody>{data.courses.map((c) => (
            <tr key={c.code}>
              <td className="adv-mono">{c.code}</td><td>{c.name}</td><td>{c.creditHours}</td>
              <td><Badge value={c.reason} /></td>
              <td>{c.lastAttempt.seasonLabel} {c.lastAttempt.academicYear} · {c.lastAttempt.attemptLabel}{c.lastAttempt.grade && ` (${c.lastAttempt.grade})`}</td>
              <td>{c.failedAttempts}</td>
              <td>{c.offeringSeasonLabel}</td>
              <td>{c.prerequisites.length ? c.prerequisites.join(', ') : <span className="adv-muted">None</span>}</td>
              <td>{c.mandatory ? <Badge value="Mandatory" tone="red" /> : <Badge value="Removal approved" tone="grey" />}</td>
            </tr>))}
          </tbody>
        </table></div>
      )}
    </div>
  );
}
