// Req 58: Advisor / Coordinator views the student's latest submitted scheduling preferences,
// their priority order and last update time, while creating or updating the draft schedule.
import React from 'react';
import useApi from './useApi';
import { formatDate } from './api';
import { Empty, ErrorBox, Loading } from './ui';
import './advising.css';

export default function PreferencesView({ studentId }) {
  const { data, error, loading, reload } = useApi(`/preferences/${studentId}`);
  if (loading) return <Loading text="Loading preferences…" />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!data) return null;

  return (
    <div className="adv-card">
      <h3>Scheduling preferences {data.submitted && <span className="adv-muted adv-small">Last updated {formatDate(data.updatedAt)}</span>}</h3>
      {!data.submitted ? (
        <Empty text="This student has not submitted any preferences. A schedule can still be created." />
      ) : (
        <>
          {data.items.length === 0 ? <Empty text="The student submitted no specific preferences." /> : (
            <ol className="adv-ranked">
              {data.items.map((it) => <li key={it.priority}><span className="adv-rank">{it.priority}</span>{it.label}</li>)}
            </ol>
          )}
          {data.note && <p className="adv-note"><strong>Note from student:</strong> {data.note}</p>}
        </>
      )}
      <p className="adv-muted adv-small">{data.reminder}</p>
    </div>
  );
}
