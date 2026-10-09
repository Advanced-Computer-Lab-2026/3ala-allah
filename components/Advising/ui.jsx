// Small shared UI pieces so every Person 5 page looks the same.
import React from 'react';

export const Loading = ({ text = 'Loading…' }) => <div className="adv-state">{text}</div>;

export const ErrorBox = ({ message, onRetry }) => (
  <div className="adv-error" role="alert">
    <span>{message}</span>
    {onRetry && <button className="adv-btn adv-btn-small" onClick={onRetry}>Try again</button>}
  </div>
);

export const Empty = ({ text }) => <div className="adv-state adv-empty">{text}</div>;

const STATUS_TONE = {
  'Not Started': 'grey', Draft: 'blue', 'Ready for Student Review': 'blue', 'Change Request Pending': 'amber',
  'Pending Approval': 'amber', 'Awaiting Payment Choice': 'amber', 'Deferred to Next Installment': 'amber',
  'Ready to Process': 'green', Processed: 'green', Reopened: 'red',
  COMPLETED: 'green', FAILED: 'red', UNATTENDED: 'red', IN_PROGRESS: 'blue',
};
const STATUS_TEXT = { COMPLETED: 'Passed', FAILED: 'Failed', UNATTENDED: 'Unattended', IN_PROGRESS: 'In progress' };

export const Badge = ({ value, tone }) => (
  <span className={`adv-badge adv-badge-${tone || STATUS_TONE[value] || 'grey'}`}>{STATUS_TEXT[value] || value}</span>
);

export const Stat = ({ label, value, hint }) => (
  <div className="adv-stat">
    <div className="adv-stat-label">{label}</div>
    <div className="adv-stat-value">{value ?? '—'}</div>
    {hint && <div className="adv-stat-hint">{hint}</div>}
  </div>
);

export const Tabs = ({ tabs, active, onChange }) => (
  <div className="adv-tabs" role="tablist">
    {tabs.map((t) => (
      <button key={t.key} role="tab" aria-selected={active === t.key}
        className={`adv-tab ${active === t.key ? 'adv-tab-active' : ''}`} onClick={() => onChange(t.key)}>
        {t.label}
      </button>
    ))}
  </div>
);
