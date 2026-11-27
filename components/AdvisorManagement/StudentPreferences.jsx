// Advising Student — Req 57: submit or update scheduling preferences (until the advising deadline).
// Advisor / Coordinator — Req 58: pass `studentId` to see a student's latest preferences, in priority order.
import React, { useEffect, useState } from 'react';
import api, { errorMessage, fieldErrors, formatDateTime } from '../Catalogue/api';

const TYPES = {
  PREFERRED_DAY: 'Preferred day', AVOIDED_DAY: 'Avoided day', DAY_OFF: 'Desired day off',
  PREFERRED_TIME_RANGE: 'Preferred time range', AVOIDED_TIME_RANGE: 'Avoided time range',
  PREFERRED_GROUP: 'Preferred group', NOTE: 'Note',
};
const DAY_TYPES = ['PREFERRED_DAY', 'AVOIDED_DAY', 'DAY_OFF'];
const RANGE_TYPES = ['PREFERRED_TIME_RANGE', 'AVOIDED_TIME_RANGE'];
const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];

// The value a freshly chosen type starts with, so every row is valid until the student changes it.
const defaultValue = (type) => (DAY_TYPES.includes(type) ? 'Saturday' : RANGE_TYPES.includes(type) ? '09:00-12:00' : '');

/** The input for one preference value: a day list, two times, or text, depending on the type. */
function ValueInput({ type, value, onChange }) {
  if (DAY_TYPES.includes(type)) {
    return (
      <select aria-label="Day" value={value} onChange={(e) => onChange(e.target.value)}>
        {DAYS.map((d) => <option key={d} value={d}>{d}</option>)}
      </select>
    );
  }
  if (RANGE_TYPES.includes(type)) {
    const [from = '', to = ''] = String(value).split('-');
    return (
      <span className="pref-value">
        <input type="time" aria-label="From" value={from} onChange={(e) => onChange(`${e.target.value}-${to}`)} />
        <span aria-hidden="true">to</span>
        <input type="time" aria-label="To" value={to} onChange={(e) => onChange(`${from}-${e.target.value}`)} />
      </span>
    );
  }
  return (
    <input
      aria-label={type === 'NOTE' ? 'Note' : 'Group'}
      value={value}
      maxLength={type === 'NOTE' ? 500 : 50}
      placeholder={type === 'NOTE' ? 'Anything else your advisor should know' : 'e.g. Tutorial 2, or group 3'}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

export default function StudentPreferences({ studentId }) {
  const readOnly = Boolean(studentId); // an advisor/coordinator looks, the student edits
  const [rows, setRows] = useState([]);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [rowErrors, setRowErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const apply = (data) => { setRows(data.preferences); setLastUpdated(data.last_updated); };
  useEffect(() => {
    api.get(readOnly ? `/academic/preferences/${studentId}` : '/academic/preferences').then((r) => apply(r.data))
      .catch((err) => setError(errorMessage(err)));
  }, [studentId]);

  const change = (i, patch) => {
    setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
    setRowErrors(({ [i]: _, ...rest }) => rest);
  };
  const remove = (i) => { setRows(rows.filter((_, j) => j !== i)); setRowErrors({}); };
  const add = () => setRows([...rows, { type: 'PREFERRED_DAY', value: defaultValue('PREFERRED_DAY'), priority: rows.length + 1 }]);

  const save = async () => {
    setMessage(''); setError(''); setRowErrors({}); setSaving(true);
    try {
      const { data } = await api.put('/academic/preferences', {
        preferences: rows.map((r, i) => ({ type: r.type, value: r.value, priority: Number(r.priority) || i + 1 })),
      });
      apply(data);
      setMessage('Preferences saved. They are not guaranteed and cannot override academic or scheduling rules.');
    } catch (err) {
      const perRow = fieldErrors(err);
      setRowErrors(perRow);
      setError(Object.keys(perRow).length ? 'Some preferences need fixing — see the highlighted rows.' : errorMessage(err));
    } finally { setSaving(false); }
  };

  if (readOnly) {
    return (
      <div className="student-preferences">
        <h3>Scheduling preferences</h3>
        {lastUpdated && <p className="adv-muted">Last updated {formatDateTime(lastUpdated)}</p>}
        {rows.length === 0 && !error && <p className="adv-muted">This student has not submitted any preferences. That does not block the schedule.</p>}
        {rows.length > 0 && (
          <table>
            <thead><tr><th>Priority</th><th>Preference</th><th>Value</th></tr></thead>
            <tbody>
              {[...rows].sort((a, b) => a.priority - b.priority).map((r, i) => (
                <tr key={i}><td>{r.priority}</td><td>{TYPES[r.type] ?? r.type}</td><td>{r.value}</td></tr>
              ))}
            </tbody>
          </table>
        )}
        {error && <p className="error">{error}</p>}
      </div>
    );
  }

  return (
    <div className="student-preferences">
      <h3>Scheduling preferences</h3>
      <p className="adv-hint">
        Tell your advisor which days, times or groups you prefer, ranked by priority (1 = most important).
        Preferences are not guaranteed: mandatory courses, prerequisites, capacity and timetable clashes come first.
        {lastUpdated && <> Last updated {formatDateTime(lastUpdated)}.</>}
      </p>
      {rows.length === 0 && <p className="adv-muted">You have not added any preferences yet.</p>}
      <div className="pref-list">
        {rows.map((r, i) => (
          <div key={i} className={`pref-row${rowErrors[i] ? ' pref-invalid' : ''}`}>
            <label>Priority
              <input type="number" min="1" value={r.priority} onChange={(e) => change(i, { priority: e.target.value })} />
            </label>
            <label>Preference
              <select value={r.type} onChange={(e) => change(i, { type: e.target.value, value: defaultValue(e.target.value) })}>
                {Object.entries(TYPES).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select>
            </label>
            <label>Value
              <ValueInput type={r.type} value={r.value} onChange={(value) => change(i, { value })} />
            </label>
            <button type="button" className="danger" onClick={() => remove(i)}>Remove</button>
            {rowErrors[i] && <p className="pref-error">{rowErrors[i]}</p>}
          </div>
        ))}
      </div>
      <div className="pref-actions">
        <button type="button" className="secondary" onClick={add}>Add preference</button>
        <button type="button" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save preferences'}</button>
      </div>
      {message && <p className="ok">{message}</p>}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
