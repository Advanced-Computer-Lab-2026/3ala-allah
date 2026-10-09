const TONE = {
  'Not Started': 'neutral',
  Draft: 'info',
  'Ready for Student Review': 'info',
  'Change Request Pending': 'warn',
  'Pending Approval': 'warn',
  'Awaiting Payment Choice': 'warn',
  'Deferred to Next Installment': 'neutral',
  'Ready to Process': 'good',
  Processed: 'good',
  Reopened: 'bad',
};

export default function StatusBadge({ status }) {
  return <span className={`badge badge-${TONE[status] || 'neutral'}`}>{status}</span>;
}
