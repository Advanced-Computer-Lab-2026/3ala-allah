// Advising-student slot-change requests, for staff.
//   SlotChangeRequestsPage   Req 43 the list. An Advisor sees the requests of their assigned advising students,
//                            a Coordinator sees every advising student's requests.
import { useState } from 'react';
import { Badge, Card, ErrorText, Loading, Page, Pager, Table, fmtDate, titleCase, useApi } from '../ui';

const STATUS_TONE = { PENDING: 'amber', APPROVED: 'green', REJECTED: 'red', WITHDRAWN: 'gray' };
const STATUSES = [['PENDING', 'Pending'], ['APPROVED', 'Approved'], ['REJECTED', 'Rejected'], ['WITHDRAWN', 'Withdrawn']];

/** "Group T2 · Sunday 08:15–09:45" with the room underneath. */
function Slot({ slot }) {
  if (!slot) return <span className="text-gray-400">—</span>;
  const time = slot.startTime && slot.endTime ? ` ${slot.startTime}–${slot.endTime}` : '';
  return (
    <>
      <span className="whitespace-nowrap">{slot.day ? `${titleCase(slot.day)}${time}` : '—'}</span>
      <div className="text-xs text-gray-500">{[slot.groupNumber && `Group ${slot.groupNumber}`, slot.room].filter(Boolean).join(' · ')}</div>
    </>
  );
}

/** One number per status, in the styleguide's card look. */
function StatusSummary({ counts }) {
  return (
    <div className="mb-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
      {STATUSES.map(([value, label]) => (
        <div key={value} className="rounded-lg border border-gray-200 bg-white px-4 py-3 shadow-elev-1">
          <div className="text-2xl font-bold leading-tight tracking-tight text-gray-900">{counts[value] ?? 0}</div>
          <div className="mt-1"><Badge tone={STATUS_TONE[value]}>{label}</Badge></div>
        </div>
      ))}
    </div>
  );
}

/** Req 43. `role` is ADVISOR or COORDINATOR; the server decides which requests each may see. */
export function SlotChangeRequestsPage({ role }) {
  const [page, setPage] = useState(1);
  const list = useApi('/slot-change-requests', { page, limit: 20 });
  const isCoordinator = role === 'COORDINATOR';

  const columns = [
    { key: 'requestNumber', label: 'Request', className: 'whitespace-nowrap', render: (r) => <><span className="font-mono text-xs">{r.requestNumber}</span><div className="text-xs text-gray-500">Submitted {fmtDate(r.submittedAt)}</div></> },
    { key: 'student', label: 'Student', render: (r) => <><span className="whitespace-nowrap">{r.student.fullName}</span><div className="whitespace-nowrap text-xs text-gray-500">{[r.student.studentId, r.student.major, r.student.currentSemester && `sem ${r.student.currentSemester}`].filter(Boolean).join(' · ')}</div></> },
    isCoordinator && { key: 'advisor', label: 'Advisor', render: (r) => (r.advisor ? <>{r.advisor.fullName}<div className="text-xs text-gray-500">{r.advisor.email}</div></> : <span className="text-gray-400">Not assigned</span>) },
    { key: 'course', label: 'Course', render: (r) => <><span className="whitespace-nowrap">{r.course.code} <span className="text-xs text-gray-500">· {r.componentLabel}</span></span><div className="text-xs text-gray-500">{r.course.name}</div></> },
    { key: 'currentSlot', label: 'Current slot', render: (r) => <Slot slot={r.currentSlot} /> },
    { key: 'preferenceNote', label: 'Preference note', className: 'min-w-[120px] max-w-[200px] text-xs text-gray-600', render: (r) => r.preferenceNote ?? <span className="text-gray-400">—</span> },
    { key: 'status', label: 'Status', render: (r) => <Badge tone={STATUS_TONE[r.status]}>{r.statusLabel}</Badge> },
  ].filter(Boolean);

  return (
    <Page title="Slot-change requests"
      subtitle={isCoordinator
        ? 'Every advising student\'s request to change one lecture, tutorial or lab slot of their schedule. Pending requests are listed first.'
        : 'Requests from your assigned advising students to change one lecture, tutorial or lab slot of their schedule. Pending requests are listed first.'}>
      <ErrorText>{list.error}</ErrorText>
      {list.loading && !list.data ? <Loading /> : list.data && (
        <>
          <StatusSummary counts={list.data.counts} />
          <Card>
            <Table rowKey={(r) => r.id} rows={list.data.requests} columns={columns}
              empty={isCoordinator ? 'No advising student has submitted a slot-change request yet.' : 'None of your assigned advising students has submitted a slot-change request yet.'} />
            <Pager page={list.data.page} totalPages={list.data.totalPages} total={list.data.total} onPage={setPage} />
          </Card>
        </>
      )}
    </Page>
  );
}
