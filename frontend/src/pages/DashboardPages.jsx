// The Coordinator's dashboard.
//   PendingWorkPage   Req 122 every student's workflow status, blocking step and requests awaiting action,
//                     grouped by student type, request type and Advisor. Read-only: statuses are calculated
//                     by the system from completed actions.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, Card, ErrorText, Loading, Muted, Page, StatusBadge, Table, Tabs, fmtDate, fmtDateTime, useApi } from '../ui';

const TABS = [
  { id: 'studentType', label: 'By student type' },
  { id: 'requestType', label: 'By request type' },
  { id: 'advisor', label: 'By Advisor' },
];
const REQUEST_TONE = { SLOT_CHANGE: 'amber', EXTRA_HOURS: 'purple', MANDATORY_COURSE_REMOVAL: 'red', GRADUATION_PLAN: 'blue', EXIT_EXAM: 'blue', FINANCIAL_REVERSAL: 'red', SWAP: 'gray' };

// Where the Coordinator handles each request type. Group swaps have no Coordinator screen (another student completes
// them). Mandatory-course removal requests open the removal list: the dashboard only knows the student's flag, not the
// request id.
const ACTION_PAGE = {
  SLOT_CHANGE: { path: '/slot-changes', verb: 'Review' },
  EXTRA_HOURS: { path: '/extra-hours', verb: 'Review' },
  GRADUATION_PLAN: { path: '/graduation-plans', verb: 'Review' },
  EXIT_EXAM: { path: '/exit-exams', verb: 'Review' },
  FINANCIAL_REVERSAL: { path: '/financial-records', verb: 'Review' },
  MANDATORY_COURSE_REMOVAL: { path: '/removal-requests', verb: 'Review', noId: true },
};
const actionLink = (r) => {
  const page = ACTION_PAGE[r.type];
  if (!page) return null;
  if (page.noId) return page.path;
  return r.id ? `${page.path}?open=${encodeURIComponent(r.id)}` : null;
};

const Tile = ({ value, label, hint }) => (
  <div className="rounded-lg border border-gray-200 bg-white px-4 py-3 shadow-elev-1">
    <div className="text-2xl font-bold leading-tight tracking-tight text-gray-900">{value}</div>
    <div className="mt-0.5 text-sm text-gray-700">{label}</div>
    {hint && <div className="text-xs text-gray-500">{hint}</div>}
  </div>
);

const StudentCell = ({ s }) => (
  <>
    <span className="whitespace-nowrap">{s.fullName}</span>
    <div className="whitespace-nowrap text-xs text-gray-500">{[s.studentId, s.major, s.currentSemester && `sem ${s.currentSemester}`].filter(Boolean).join(' · ')}</div>
  </>
);

/** The requests of one student that are waiting for someone. `only` keeps a single request type. */
function Requests({ requests, only }) {
  const shown = only ? requests.filter((r) => r.type === only) : requests;
  if (!shown.length) return <span className="text-gray-400">None</span>;
  return (
    <ul className="space-y-1.5">
      {shown.map((r, i) => {
        const to = actionLink(r);
        const body = (
          <>
            <Badge tone={REQUEST_TONE[r.type]}>{r.label}</Badge>
            {to && <span className="ml-1.5 text-xs font-medium text-primary-700 group-hover:underline">{ACTION_PAGE[r.type].verb} →</span>}
            <div className="mt-0.5 text-xs text-gray-600">
              {[r.reference, r.detail, r.since && `since ${fmtDate(r.since)}`].filter(Boolean).join(' · ') || 'Requested'}
            </div>
            <div className="text-xs text-gray-500">Waiting on: {r.waitingOn}</div>
          </>
        );
        return (
          <li key={`${r.type}${r.id ?? r.reference ?? i}`}>
            {to
              ? <Link to={to} className="group -mx-1.5 block rounded px-1.5 py-1 hover:bg-primary-50" aria-label={`${ACTION_PAGE[r.type].verb} ${r.label.toLowerCase()} request${r.reference ? ` ${r.reference}` : ''}`}>{body}</Link>
              : <div className="py-1">{body}</div>}
          </li>
        );
      })}
    </ul>
  );
}

function StudentTable({ students, showType, showAdvisor, only, empty }) {
  const columns = [
    { key: 'student', label: 'Student', render: (s) => <StudentCell s={s} /> },
    showType && { key: 'studentType', label: 'Type', className: 'whitespace-nowrap text-xs text-gray-600', render: (s) => (s.studentType === 'NORMAL' ? 'Normal' : 'Advising') },
    showAdvisor && { key: 'advisor', label: 'Advisor', className: 'text-xs text-gray-600', render: (s) => (s.studentType === 'NORMAL' ? '—' : s.advisor?.fullName ?? <span className="text-gray-400">Not assigned</span>) },
    { key: 'workflowStatus', label: 'Workflow status', render: (s) => <StatusBadge status={s.workflowStatus} /> },
    { key: 'blockingStep', label: 'Blocking step', className: 'text-xs text-gray-600', render: (s) => (s.blockingStep === 'None' ? <span className="text-gray-400">Nothing pending</span> : s.blockingStep) },
    { key: 'requests', label: only ? 'Request awaiting action' : 'Requests awaiting action', className: 'min-w-[200px]', render: (s) => <Requests requests={s.requests} only={only} /> },
    { key: 'lastUpdated', label: 'Status since', className: 'whitespace-nowrap text-xs text-gray-600', render: (s) => fmtDate(s.lastUpdated) },
  ].filter(Boolean);
  return <Table rowKey={(s) => s.id} rows={students} columns={columns} empty={empty} />;
}

/** Counts per workflow status as chips; a status nobody is in is shown faded so every state stays visible. */
const StatusChips = ({ statuses }) => (
  <div className="mb-3 flex flex-wrap gap-x-3 gap-y-1.5">
    {statuses.map((s) => (
      <span key={s.status} className={`inline-flex items-center gap-1.5 text-xs ${s.count ? 'text-gray-700' : 'text-gray-400 opacity-60'}`} title={`Blocking step: ${s.blockingStep}`}>
        <StatusBadge status={s.status} /> {s.count}
      </span>
    ))}
  </div>
);

const GroupHeading = ({ g }) => (
  <p className="mb-3 text-sm text-gray-600">
    {g.total} student{g.total === 1 ? '' : 's'} · {g.blocked} waiting on a step · {g.awaitingRequests} request{g.awaitingRequests === 1 ? '' : 's'} awaiting action
  </p>
);

/** Req 122 for the Coordinator. */
export function PendingWorkPage() {
  const { data, error, loading, reload } = useApi('/dashboard/pending-work');
  const [tab, setTab] = useState('studentType');
  const byId = new Map((data?.students ?? []).map((s) => [s.id, s]));
  const pick = (ids) => ids.map((id) => byId.get(id)).filter(Boolean);

  return (
    <Page title="Pending work"
      subtitle="Every student's workflow status, the step it is blocked on and the requests awaiting action. Statuses are calculated by the system from completed actions and cannot be edited."
      actions={<Button variant="secondary" disabled={loading} onClick={reload}>{loading ? 'Refreshing…' : 'Refresh'}</Button>}>
      <ErrorText>{error}</ErrorText>
      {loading && !data ? <Loading /> : data && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Tile value={data.summary.students} label="Students" hint={data.groups.studentType.map((g) => `${g.total} ${g.key === 'NORMAL' ? 'normal' : 'advising'}`).join(' · ')} />
            <Tile value={data.summary.blocked} label="Waiting on a step" hint="A blocking step is still open" />
            <Tile value={data.summary.awaitingRequests} label="Requests awaiting action" hint="Across every request type" />
            <Tile value={data.summary.swaps.open} label="Open group swaps" hint={`${data.summary.swaps.completed} completed`} />
          </div>

          <Tabs tabs={TABS} active={tab} onChange={setTab} />

          {tab === 'studentType' && data.groups.studentType.map((g) => (
            <Card key={g.key} title={g.label}>
              <GroupHeading g={g} />
              <StatusChips statuses={g.statuses} />
              <StudentTable students={pick(g.studentIds)} showAdvisor={g.key === 'ADVISING'} empty={`There are no ${g.label.toLowerCase()}.`} />
            </Card>
          ))}

          {tab === 'requestType' && data.groups.requestType.map((g) => (
            <Card key={g.key} title={g.label} actions={<Badge tone={g.count ? REQUEST_TONE[g.key] : 'gray'}>{g.count} awaiting</Badge>}>
              <p className="mb-3 text-sm text-gray-600">
                Waiting on: {g.waitingOn}{g.key === 'SWAP' ? ` · ${g.completed} completed swap${g.completed === 1 ? '' : 's'}` : ''}
              </p>
              {g.studentIds.length === 0
                ? <Muted>No {g.label.toLowerCase()} request is awaiting action.</Muted>
                : <StudentTable students={pick(g.studentIds)} showType showAdvisor only={g.key} />}
            </Card>
          ))}

          {tab === 'advisor' && data.groups.advisor.map((g) => (
            <Card key={g.key} title={g.label} actions={g.email && <span className="text-xs text-gray-500">{g.email}</span>}>
              <GroupHeading g={g} />
              {g.total === 0
                ? <Muted>No advising student is assigned to this Advisor.</Muted>
                : <><StatusChips statuses={g.statuses} /><StudentTable students={pick(g.studentIds)} /></>}
            </Card>
          ))}

          <p className="text-xs text-gray-500">Updated {fmtDateTime(data.generatedAt)}</p>
        </>
      )}
    </Page>
  );
}
