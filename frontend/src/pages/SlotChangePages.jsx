// Advising-student slot-change requests, for staff.
//   SlotChangeRequestsPage   Req 43 the list. An Advisor sees the requests of their assigned advising students,
//                            a Coordinator sees every advising student's requests.
//                            Req 44 search by student ID, student name or course code.
//                            Req 45 filter by request status, Advisor, course and submission date.
//                            Req 46 select a request from the results to open its details.
//                            Req 47 compare the current slot with the alternatives, seats and clashes.
//                            Req 48 approve (choosing the replacement slot) or reject, with an optional note.
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import api, { errorMessage } from '../api/api';
import {
  Alert, Badge, Button, Card, Details, ErrorText, Loading, OkText, Page, Pager, StatusBadge, Table, fmtDate, fmtDateTime, inputClass, titleCase, useApi,
} from '../ui';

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

/** One number per status, in the styleguide's card look. Each card is also the status filter (Req 45). */
function StatusSummary({ counts, value, onChange }) {
  return (
    <div role="group" aria-label="Filter by status" className="mb-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
      {STATUSES.map(([status, label]) => {
        const active = value === status;
        return (
          <button key={status} type="button" aria-pressed={active} onClick={() => onChange(active ? '' : status)}
            className={`rounded-lg border px-4 py-3 text-left shadow-elev-1 transition-colors ${active ? 'border-primary-600 bg-primary-50 ring-1 ring-primary-600' : 'border-gray-200 bg-white hover:border-gray-400'}`}>
            <div className="text-2xl font-bold leading-tight tracking-tight text-gray-900">{counts[status] ?? 0}</div>
            <div className="mt-1"><Badge tone={STATUS_TONE[status]}>{label}</Badge></div>
          </button>
        );
      })}
    </div>
  );
}

const slotText = (slot) => (slot
  ? [slot.day && `${titleCase(slot.day)}${slot.startTime && slot.endTime ? ` ${slot.startTime}–${slot.endTime}` : ''}`, slot.groupNumber && `Group ${slot.groupNumber}`, slot.room].filter(Boolean).join(' · ')
  : null);

const Section = ({ title, children }) => (
  <div>
    <h3 className="mb-2 text-sm font-semibold text-gray-700">{title}</h3>
    {children}
  </div>
);

const Seats = ({ slot }) => (
  <>
    <span className={slot.isFull ? 'font-medium text-error-text' : 'text-gray-900'}>{slot.isFull ? 'Full' : `${slot.remainingSeats} left`}</span>
    <div className="text-xs text-gray-500">{slot.assignedCount} of {slot.maxCapacity} taken</div>
  </>
);

const Clashes = ({ slot }) => (slot.clashes.length === 0
  ? <span className="text-gray-500">No clash</span>
  : (
    <ul className="space-y-0.5">
      {slot.clashes.map((c) => (
        <li key={`${c.courseCode}${c.componentType}${c.groupNumber}`} className="text-warning-text">
          {c.courseCode} {c.componentLabel.toLowerCase()} <span className="text-xs">· {c.startTime}–{c.endTime}</span>
        </li>
      ))}
    </ul>
  ));

function Verdict({ slot, isCurrent }) {
  if (isCurrent) return <Badge tone="primary">Current slot</Badge>;
  if (slot.available) return <Badge tone="green">Available</Badge>;
  if (slot.isFull && slot.clashes.length) return <Badge tone="red">Full · clash</Badge>;
  return slot.isFull ? <Badge tone="red">No seats</Badge> : <Badge tone="amber">Timetable clash</Badge>;
}

/**
 * Req 47: the student's current slot beside every other slot of the same component.
 * Req 48: an available alternative can be picked as the replacement slot (`selected` / `onSelect`).
 */
function SlotComparison({ comparison, selected, onSelect }) {
  const { data, error, loading } = comparison;
  if (loading && !data) return <Loading />;
  if (error) return <ErrorText>{error}</ErrorText>;
  if (!data) return null;
  const rows = [data.currentSlot && { ...data.currentSlot, isCurrent: true }, ...data.alternatives].filter(Boolean);
  const n = data.alternatives.length;
  return (
    <>
      <p className="mb-2 text-sm text-gray-600">
        {n === 0
          ? `${data.course.code} has no other ${data.componentLabel.toLowerCase()} slot this term.`
          : `${data.availableCount} of ${n} alternative ${data.componentLabel.toLowerCase()} slot${n === 1 ? '' : 's'} ${data.availableCount === 1 ? 'has' : 'have'} a free seat and no clash with the rest of the student's timetable.`}
      </p>
      {!data.hasSchedule && <Alert tone="warning">No stored schedule was found for this student, so timetable clashes could not be checked.</Alert>}
      <Table rowKey={(g) => g.slotId} rows={rows} selectedKey={data.currentSlot?.slotId} empty="This offering has no slot of this component."
        columns={[
          { key: 'pick', label: <span className="sr-only">Replacement</span>, className: 'w-8', render: (g) => (g.isCurrent ? null : (
            <input type="radio" name="replacement-slot" className="h-4 w-4 accent-primary-600 disabled:cursor-not-allowed" checked={selected === g.slotId} disabled={!g.available}
              onChange={() => onSelect(g.slotId)} aria-label={`Use ${data.componentLabel} ${g.groupNumber} as the replacement slot`}
              title={g.available ? undefined : 'This slot is full or clashes with the student\'s timetable.'} />
          )) },
          { key: 'group', label: 'Group', className: 'whitespace-nowrap', render: (g) => `${data.componentLabel} ${g.groupNumber}` },
          { key: 'time', label: 'Day and time', className: 'whitespace-nowrap', render: (g) => `${titleCase(g.day)} ${g.startTime}–${g.endTime}` },
          { key: 'room', label: 'Room' },
          { key: 'seats', label: 'Remaining seats', className: 'whitespace-nowrap', render: (g) => <Seats slot={g} /> },
          { key: 'clashes', label: 'Timetable clashes', render: (g) => <Clashes slot={g} /> },
          { key: 'verdict', label: '', render: (g) => <Verdict slot={g} isCurrent={g.isCurrent} /> },
        ]} />
    </>
  );
}

/** Req 46: the request picked from the list. Req 47 and 48: a pending one can be compared and decided here. */
function RequestDetails({ id, onClose, onDecided }) {
  const { data, error, loading, reload } = useApi(`/slot-change-requests/${id}`);
  const ref = useRef(null);
  useEffect(() => { ref.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }); }, [id]);
  const r = data?.request;
  const pending = r?.status === 'PENDING';
  const comparison = useApi(pending ? `/slot-change-requests/${id}/alternatives` : null);
  const [slotId, setSlotId] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [result, setResult] = useState({ ok: '', error: '' });
  const chosen = comparison.data?.alternatives.find((a) => a.slotId === slotId && a.available);

  const decide = async (decision) => {
    setBusy(decision);
    setResult({ ok: '', error: '' });
    try {
      await api.post(`/slot-change-requests/${id}/decision`, { decision, note, replacementSlotId: decision === 'APPROVE' ? slotId : undefined });
      setResult({
        ok: decision === 'APPROVE'
          ? 'The request was approved. The student\'s schedule and both slots\' seats were updated, and the student was notified.'
          : 'The request was rejected. The student\'s schedule was not changed, and the student was notified.',
        error: '',
      });
      setNote('');
      reload();
      onDecided();
    } catch (err) {
      // Seats or the timetable may have changed since the table was loaded: show the latest picture.
      setResult({ ok: '', error: errorMessage(err) });
      setSlotId('');
      comparison.reload();
      reload();
    } finally {
      setBusy('');
    }
  };

  return (
    <div ref={ref} className="scroll-mt-28">
      <Card title={r ? `Slot-change request · ${r.student.fullName} (${r.student.studentId ?? '—'})` : 'Slot-change request'}
        actions={<Button variant="ghost" onClick={onClose}>Close</Button>}>
        {loading && !data && <Loading />}
        <ErrorText>{error}</ErrorText>
        <OkText>{result.ok}</OkText>
        {r && (
          <>
            <div className="grid gap-x-8 gap-y-5 lg:grid-cols-2">
              <Section title="Request">
                <Details rows={[
                  ['Request', <span key="n" className="font-mono text-xs">{r.requestNumber}</span>],
                  ['Status', <Badge key="s" tone={STATUS_TONE[r.status]}>{r.statusLabel}</Badge>],
                  ['Submitted', fmtDateTime(r.submittedAt)],
                  ['Term', r.term?.name],
                  ['Course', `${r.course.code}${r.course.name ? ` · ${r.course.name}` : ''}`],
                  ['Component', r.componentLabel],
                  ['Current slot', slotText(r.currentSlot)],
                  ['Preference note', r.preferenceNote ?? <span key="p" className="text-gray-400">None given</span>],
                ]} />
              </Section>
              <Section title="Student">
                <Details rows={[
                  ['Name', r.student.fullName],
                  ['Student ID', r.student.studentId],
                  ['GUC email', r.student.email],
                  ['Major', [r.student.major, r.student.currentSemester && `semester ${r.student.currentSemester}`].filter(Boolean).join(' · ') || null],
                  ['Academic standing', r.student.academicStanding],
                  r.student.workflowStatus && ['Schedule status', <StatusBadge key="w" status={r.student.workflowStatus} />],
                  ['Advisor', r.advisor ? `${r.advisor.fullName} (${r.advisor.email})` : 'Not assigned'],
                ]} />
              </Section>
            </div>
            {r.status === 'PENDING' && (
              <div className="mt-5 border-t border-gray-100 pt-4">
                <Section title="Current slot and alternatives">
                  <SlotComparison comparison={comparison} selected={chosen?.slotId ?? ''} onSelect={setSlotId} />
                </Section>
              </div>
            )}
            <div className="mt-5 border-t border-gray-100 pt-4">
              <Section title="Response">
                {pending && (
                  <>
                    <p className="mb-2 text-sm text-gray-600">
                      To approve, pick the replacement slot in the table above. Seats and timetable clashes are checked again when you approve.
                      The schedule stays with the student for review. Rejecting leaves the schedule as it is.
                    </p>
                    <ErrorText>{result.error}</ErrorText>
                    <label className="block max-w-2xl">
                      <span className="mb-1 block text-xs font-medium text-gray-600">Response note (optional)</span>
                      <textarea className={`${inputClass} w-full`} rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)}
                        placeholder="e.g., Moved you to the Monday group; it still had seats." />
                    </label>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <Button disabled={Boolean(busy) || !chosen} onClick={() => decide('APPROVE')}>
                        {busy === 'APPROVE' ? 'Approving…' : chosen ? `Approve · move to ${comparison.data.componentLabel} ${chosen.groupNumber}` : 'Approve'}
                      </Button>
                      <Button variant="secondary" disabled={Boolean(busy)} onClick={() => decide('REJECT')}>{busy === 'REJECT' ? 'Rejecting…' : 'Reject'}</Button>
                      {!chosen && <span className="text-xs text-gray-500">Pick a replacement slot to approve.</span>}
                    </div>
                  </>
                )}
                {r.status === 'WITHDRAWN' && <p className="text-sm text-gray-600">The student withdrew this request{r.withdrawnAt ? ` on ${fmtDateTime(r.withdrawnAt)}` : ''}. No response is needed.</p>}
                {(r.status === 'APPROVED' || r.status === 'REJECTED') && (
                  <Details rows={[
                    ['Decision', `${r.statusLabel}${r.decidedAt ? ` on ${fmtDateTime(r.decidedAt)}` : ''}${r.decidedBy ? ` by ${r.decidedBy.fullName}` : ''}`],
                    r.status === 'APPROVED' && ['Replacement slot', slotText(r.replacementSlot)],
                    ['Response note', r.responseNote ?? <span key="rn" className="text-gray-400">None given</span>],
                  ]} />
                )}
              </Section>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

const NO_FILTERS = { status: '', advisorId: '', course: '', from: '', to: '' };

/** Req 43, 44 and 45. `role` is ADVISOR or COORDINATOR; the server decides which requests each may see. */
export function SlotChangeRequestsPage({ role }) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [filters, setFilters] = useState(NO_FILTERS);
  const [query] = useSearchParams();
  // id of the request whose details are shown; ?open=<id> (a link from the Pending work dashboard) opens one on arrival
  const [open, setOpen] = useState(() => query.get('open'));
  const params = { ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)), q: q || undefined, page, limit: 20 };
  const list = useApi('/slot-change-requests', params);
  const clear = () => { setSearch(''); setQ(''); setPage(1); };
  const set = (k) => (v) => { setFilters((f) => ({ ...f, [k]: v })); setPage(1); };
  const filtered = Object.values(filters).some(Boolean);
  // The menus keep their choices while a new page of results loads.
  const [options, setOptions] = useState({ advisors: [], courses: [] });
  if (list.data?.filterOptions && list.data.filterOptions !== options) setOptions(list.data.filterOptions);
  const isCoordinator = role === 'COORDINATOR';

  const columns = [
    { key: 'requestNumber', label: 'Request', className: 'whitespace-nowrap', render: (r) => <><span className="font-mono text-xs">{r.requestNumber}</span><div className="text-xs text-gray-500">Submitted {fmtDate(r.submittedAt)}</div></> },
    { key: 'student', label: 'Student', render: (r) => <><span className="whitespace-nowrap">{r.student.fullName}</span><div className="whitespace-nowrap text-xs text-gray-500">{[r.student.studentId, r.student.major, r.student.currentSemester && `sem ${r.student.currentSemester}`].filter(Boolean).join(' · ')}</div></> },
    isCoordinator && { key: 'advisor', label: 'Advisor', render: (r) => (r.advisor ? <>{r.advisor.fullName}<div className="text-xs text-gray-500">{r.advisor.email}</div></> : <span className="text-gray-400">Not assigned</span>) },
    { key: 'course', label: 'Course', render: (r) => <><span className="whitespace-nowrap">{r.course.code} <span className="text-xs text-gray-500">· {r.componentLabel}</span></span><div className="text-xs text-gray-500">{r.course.name}</div></> },
    { key: 'currentSlot', label: 'Current slot', render: (r) => <Slot slot={r.currentSlot} /> },
    { key: 'preferenceNote', label: 'Preference note', className: 'min-w-[120px] max-w-[200px] text-xs text-gray-600', render: (r) => r.preferenceNote ?? <span className="text-gray-400">—</span> },
    { key: 'status', label: 'Status', render: (r) => <Badge tone={STATUS_TONE[r.status]}>{r.statusLabel}</Badge> },
    { key: 'open', label: '', render: () => <span className="text-xs font-medium text-primary-700">View</span> },
  ].filter(Boolean);

  return (
    <Page title="Slot-change requests"
      subtitle={isCoordinator
        ? 'Every advising student\'s request to change one lecture, tutorial or lab slot of their schedule. Pending requests are listed first. Select a request to open its details.'
        : 'Requests from your assigned advising students to change one lecture, tutorial or lab slot of their schedule. Pending requests are listed first. Select a request to open its details.'}>
      <Card>
        <form className="mb-3 flex flex-wrap gap-2" role="search" onSubmit={(e) => { e.preventDefault(); setQ(search.trim()); setPage(1); }}>
          <input type="search" className={`${inputClass} min-w-[260px] flex-1`} value={search} maxLength={100} onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by student ID, student name or course code" aria-label="Search slot-change requests" />
          <Button type="submit">Search</Button>
          {q && <Button type="button" variant="ghost" onClick={clear}>Clear search</Button>}
        </form>
        <div className="flex flex-wrap items-center gap-3">
          <select className={inputClass} value={filters.status} onChange={(e) => set('status')(e.target.value)} aria-label="Status">
            <option value="">Status: all</option>
            {STATUSES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          {isCoordinator && (
            <select className={inputClass} value={filters.advisorId} onChange={(e) => set('advisorId')(e.target.value)} aria-label="Advisor">
              <option value="">Advisor: all</option>
              {options.advisors.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
            </select>
          )}
          <select className={`${inputClass} max-w-[260px]`} value={filters.course} onChange={(e) => set('course')(e.target.value)} aria-label="Course">
            <option value="">Course: all</option>
            {options.courses.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
          <label className="flex items-center gap-1.5 text-xs text-gray-600">Submitted from
            <input type="date" className={inputClass} value={filters.from} max={filters.to || undefined} onChange={(e) => set('from')(e.target.value)} />
          </label>
          <label className="flex items-center gap-1.5 text-xs text-gray-600">to
            <input type="date" className={inputClass} value={filters.to} min={filters.from || undefined} onChange={(e) => set('to')(e.target.value)} />
          </label>
          <Button variant="ghost" disabled={!filtered && !q} onClick={() => { setFilters(NO_FILTERS); clear(); }}>Reset</Button>
        </div>
      </Card>
      {open && <RequestDetails key={open} id={open} onClose={() => setOpen(null)} onDecided={list.reload} />}
      <ErrorText>{list.error}</ErrorText>
      {list.loading && !list.data ? <Loading /> : list.data && (
        <>
          <StatusSummary counts={list.data.counts} value={filters.status} onChange={set('status')} />
          <Card>
            {q && <p className="mb-3 text-sm text-gray-600">{list.data.total} request{list.data.total === 1 ? '' : 's'} matching <span className="font-medium text-gray-900">“{q}”</span></p>}
            <Table rowKey={(r) => r.id} rows={list.data.requests} columns={columns} selectedKey={open} onRowClick={(r) => setOpen(r.id)}
              empty={filtered ? 'No slot-change request matches your search or filters.'
                : q ? 'No slot-change request matches your search. Try a student ID, a student name or a course code.' : isCoordinator ? 'No advising student has submitted a slot-change request yet.' : 'None of your assigned advising students has submitted a slot-change request yet.'} />
            <Pager page={list.data.page} totalPages={list.data.totalPages} total={list.data.total} onPage={setPage} />
          </Card>
        </>
      )}
    </Page>
  );
}
