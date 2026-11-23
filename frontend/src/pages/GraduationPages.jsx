// Person 7 (Sprint 2): exit exams and graduation plans.
//   ExitExamPanel            Advisor (request) / Coordinator (view)   Req 108  inside an opened advising student
//   AdvisorExitExamsPage     Advisor                                  Req 108  the requests I submitted
//   ExitExamReviewPage       Coordinator                              Req 109  list, search, filter, approve / reject
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import api, { errorMessage } from '../api/api';
import {
  Alert, Badge, Button, Card, Details, ErrorText, Loading, Muted, OkText, Page, Pager, Table, fmtDate, fmtDateTime, inputClass, useApi,
} from '../ui';
import { AcademicHistory } from './records';

export const EXIT_TONE = { PENDING: 'amber', APPROVED: 'green', REJECTED: 'red' };
export const ExitStatus = ({ request }) => <Badge tone={EXIT_TONE[request.status]}>{request.statusLabel}</Badge>;

/** One exit-exam request: what was asked and, once decided, the Coordinator's response. */
export function ExitExamSummary({ request: r }) {
  return (
    <div className="rounded border border-gray-200 p-3 text-sm">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="font-mono text-xs text-gray-600">{r.requestNumber}</span>
        <span className="font-medium text-gray-900">{r.course.code} · {r.course.name}</span>
        <ExitStatus request={r} />
      </div>
      <Details rows={[
        ['Reason', r.reasonLabel],
        r.explanation && ['Explanation', r.explanation],
        ['Requested', `${fmtDateTime(r.requestedAt)}${r.requestedBy ? ` by ${r.requestedBy.fullName}` : ''}`],
        r.decidedAt && ['Decision', `${r.statusLabel} on ${fmtDateTime(r.decidedAt)}${r.decidedBy ? ` by ${r.decidedBy.fullName}` : ''}`],
        r.decidedAt && ['Coordinator note', r.coordinatorNote],
      ]} />
    </div>
  );
}

const MIN_EXPLANATION = 10;

/** Req 108: the exit-exam section of one advising student. `canRequest` = the Advisor may submit a request. */
export function ExitExamPanel({ studentRef, canRequest }) {
  const { data, error, loading, reload } = useApi(`/exit-exams/student/${studentRef}`);
  const [reasonType, setReasonType] = useState('');
  const [explanation, setExplanation] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState({ ok: '', error: '', fields: {} });
  // Req 108: the listed reasons explain themselves; "Other reason" needs a written explanation.
  const explanationRequired = reasonType === 'OTHER';
  const typed = explanation.trim().length;
  const missing = [
    !reasonType && 'choose a reason',
    explanationRequired && typed < MIN_EXPLANATION && `write an explanation of at least ${MIN_EXPLANATION} characters (${typed}/${MIN_EXPLANATION})`,
  ].filter(Boolean);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setResult({ ok: '', error: '', fields: {} });
    try {
      const { data: res } = await api.post(`/exit-exams/student/${studentRef}`, { courseCode: data.failedCourse.courseCode, reasonType, explanation });
      setResult({ ok: `Request ${res.request.requestNumber} was sent to the Coordinator.`, error: '', fields: {} });
      setReasonType('');
      setExplanation('');
      reload();
    } catch (err) {
      setResult({ ok: '', error: errorMessage(err), fields: err?.response?.data?.errors ?? {} });
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) return <Loading />;
  if (error) return <ErrorText>{error}</ErrorText>;
  if (!data) return null;
  const f = data.failedCourse;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section>
        <h3 className="mb-1 text-sm font-semibold text-gray-900">Request an exit exam</h3>
        <p className="mb-3 text-sm text-gray-600">
          Possible only when the student has exactly one remaining failed course that cannot be repeated before graduation.
          Once the Coordinator approves, the graduation plan can leave that course unassigned.
        </p>
        <OkText>{result.ok}</OkText>
        <ErrorText>{result.error}</ErrorText>
        {!data.eligible && <Alert tone="info">{data.reason}</Alert>}
        {data.eligible && f && !canRequest && <Muted>The student can have an exit exam for {f.courseCode}. Only an Advisor can request it.</Muted>}
        {data.eligible && f && canRequest && (
          <form onSubmit={submit} className="space-y-4">
            <div>
              <span className="mb-1 block text-xs font-medium text-gray-600">Failed course</span>
              <p className="text-sm text-gray-900">{f.courseCode} · {f.courseName} <span className="text-gray-500">({f.creditHours} credit hours, offered {String(f.offeringSeason ?? '—').toLowerCase()})</span></p>
            </div>
            <fieldset>
              <legend className="mb-1 text-xs font-medium text-gray-600">Why it cannot be placed in the next Winter, Spring or Summer term</legend>
              <div className="space-y-1.5">
                {data.reasonTypes.map((r) => (
                  <label key={r.value} className="flex items-start gap-2 text-sm text-gray-800">
                    <input type="radio" name="reasonType" value={r.value} checked={reasonType === r.value} onChange={() => setReasonType(r.value)} className="mt-0.5 accent-primary-600" />
                    {r.label}
                  </label>
                ))}
              </div>
              {result.fields.reasonType && <p className="mt-1 text-xs text-error-text">{result.fields.reasonType}</p>}
            </fieldset>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-gray-600">Explanation{explanationRequired ? '' : ' (optional)'}</span>
              <textarea className={`${inputClass} w-full`} rows={3} maxLength={1000} value={explanation} onChange={(e) => setExplanation(e.target.value)}
                placeholder="e.g., CSEN 701 is only offered in Winter, and the student's last term is Summer." />
              {result.fields.explanation && <span className="mt-1 block text-xs text-error-text">{result.fields.explanation}</span>}
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={busy || missing.length > 0}>{busy ? 'Sending…' : 'Request exit exam'}</Button>
              {missing.length > 0 && <span className="text-xs text-gray-600">To send the request, {missing.join(' and ')}.</span>}
            </div>
          </form>
        )}
      </section>
      <section>
        <h3 className="mb-2 text-sm font-semibold text-gray-900">Requests for this student</h3>
        {data.requests.length === 0 ? <Muted>No exit-exam requests yet.</Muted> : (
          <div className="space-y-2">{data.requests.map((r) => <ExitExamSummary key={r.id} request={r} />)}</div>
        )}
      </section>
    </div>
  );
}

/** Req 108: the exit-exam requests this Advisor submitted. */
export function AdvisorExitExamsPage() {
  const { data, error, loading } = useApi('/exit-exams/mine');
  const [open, setOpen] = useState(null);
  const navigate = useNavigate();
  const selected = data?.requests.find((r) => r.id === open);
  return (
    <Page title="Exit-exam requests" subtitle="Exit exams you requested and the Coordinator's decisions. To request a new one, open the student from Advising students and choose the Exit exam tab."
      actions={<Button variant="secondary" onClick={() => navigate('/advising-students')}>Open advising students</Button>}>
      {selected && (
        <Card title={`${selected.student.fullName} (${selected.student.studentId})`} actions={<Button variant="ghost" onClick={() => setOpen(null)}>Close</Button>}>
          <ExitExamSummary request={selected} />
        </Card>
      )}
      <Card>
        {loading && <Loading />}
        <ErrorText>{error}</ErrorText>
        {data && (
          <Table rowKey={(r) => r.id} rows={data.requests} selectedKey={open} onRowClick={(r) => setOpen(r.id)}
            empty="You have not requested any exit exams yet."
            columns={[
              { key: 'requestNumber', label: 'Request', className: 'font-mono text-xs whitespace-nowrap' },
              { key: 'student', label: 'Student', render: (r) => <>{r.student.fullName}<div className="text-xs text-gray-500">{r.student.studentId}</div></> },
              { key: 'course', label: 'Course', render: (r) => <>{r.course.code}<div className="text-xs text-gray-500">{r.course.name}</div></> },
              { key: 'reason', label: 'Reason', className: 'text-xs', render: (r) => r.reasonLabel },
              { key: 'status', label: 'Status', render: (r) => <ExitStatus request={r} /> },
              { key: 'requestedAt', label: 'Requested', className: 'whitespace-nowrap text-xs text-gray-600', render: (r) => fmtDate(r.requestedAt) },
            ]} />
        )}
      </Card>
    </Page>
  );
}

// ------------------------------------------------------------------------------------------ Req 109 (Coordinator)
const EXIT_FILTERS = [
  { value: '', label: 'All' }, { value: 'PENDING', label: 'Pending' }, { value: 'APPROVED', label: 'Approved' }, { value: 'REJECTED', label: 'Rejected' },
];

/** Styleguide chips used as a single-choice filter (the active one is the solid teal chip). */
export function FilterChips({ options, value, onChange, label }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}
          className={`rounded-full px-3 py-1 text-xs font-medium ${value === o.value ? 'bg-primary-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Req 109: one request with the approve / reject form. */
function ExitExamDecision({ id, onClose, onDecided }) {
  const { data, error, loading, reload } = useApi(`/exit-exams/${id}`);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [result, setResult] = useState({ ok: '', error: '' });
  const [showHistory, setShowHistory] = useState(false);
  const r = data?.request;

  const decide = async (decision) => {
    setBusy(decision);
    setResult({ ok: '', error: '' });
    try {
      const { data: res } = await api.post(`/exit-exams/${id}/decision`, { decision, note });
      setResult({ ok: `Request ${res.request.requestNumber} was ${res.request.statusLabel.toLowerCase()}. The Advisor and the student were notified.`, error: '' });
      setNote('');
      reload();
      onDecided();
    } catch (err) {
      setResult({ ok: '', error: errorMessage(err) });
    } finally {
      setBusy('');
    }
  };

  return (
    <Card title={r ? `${r.student.fullName} (${r.student.studentId}) · ${r.course.code}` : 'Exit-exam request'}
      actions={<Button variant="ghost" onClick={onClose}>Close</Button>}>
      {loading && !data && <Loading />}
      <ErrorText>{error}</ErrorText>
      {r && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div>
            <ExitExamSummary request={r} />
            <Button variant="tertiary" className="mt-2" onClick={() => setShowHistory((s) => !s)}>
              {showHistory ? 'Hide academic history' : 'Show academic history'}
            </Button>
          </div>
          <div>
            <OkText>{result.ok}</OkText>
            <ErrorText>{result.error}</ErrorText>
            {r.status === 'PENDING' ? (
              <form onSubmit={(e) => e.preventDefault()} className="space-y-3">
                <h3 className="text-sm font-semibold text-gray-900">Your decision</h3>
                <p className="text-sm text-gray-600">
                  Approving lets the graduation plan represent {r.course.code} by an exit exam. Rejecting means the Advisor must place it in a valid term before submitting the plan.
                </p>
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-gray-600">Response note (required)</span>
                  <textarea className={`${inputClass} w-full`} rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)}
                    placeholder="e.g., Approved: the exit exam will be held in the Summer exam period." />
                </label>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" disabled={Boolean(busy) || !note.trim()} onClick={() => decide('APPROVE')}>{busy === 'APPROVE' ? 'Approving…' : 'Approve'}</Button>
                  <Button type="button" variant="secondary" disabled={Boolean(busy) || !note.trim()} onClick={() => decide('REJECT')}>{busy === 'REJECT' ? 'Rejecting…' : 'Reject'}</Button>
                </div>
              </form>
            ) : !result.ok && <Alert tone="info">This request was {r.statusLabel.toLowerCase()} on {fmtDateTime(r.decidedAt)}. Decisions are final.</Alert>}
          </div>
          {showHistory && <div className="lg:col-span-2"><AcademicHistory studentRef={r.student.id} /></div>}
        </div>
      )}
    </Card>
  );
}

/** Req 109: the Coordinator's list of exit-exam requests, with search, status filter and the decision form. */
export function ExitExamReviewPage() {
  const [status, setStatus] = useState('PENDING');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [query] = useSearchParams();
  const [open, setOpen] = useState(() => query.get('open')); // ?open=<id>: a link from the Pending work dashboard
  const list = useApi('/exit-exams', { status, q, page, limit: 20 });

  return (
    <Page title="Exit-exam requests" subtitle="Advisors ask for an exit exam when a student's only remaining failed course cannot be repeated before graduation. Approve or reject each request with a note.">
      <Card>
        <form className="mb-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); setQ(search.trim()); setPage(1); }}>
          <input className={`${inputClass} min-w-[260px] flex-1`} value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by student ID or name, course code, request number or Advisor" aria-label="Search exit-exam requests" />
          <Button type="submit">Search</Button>
          {q && <Button variant="ghost" onClick={() => { setSearch(''); setQ(''); setPage(1); }}>Clear search</Button>}
        </form>
        <FilterChips label="Status" value={status} onChange={(v) => { setStatus(v); setPage(1); }}
          options={EXIT_FILTERS.map((o) => (o.value === 'PENDING' && list.data ? { ...o, label: `Pending (${list.data.pending})` } : o))} />
      </Card>

      {open && <ExitExamDecision key={open} id={open} onClose={() => setOpen(null)} onDecided={list.reload} />}

      <Card>
        <ErrorText>{list.error}</ErrorText>
        {list.loading && !list.data ? <Loading /> : list.data && (
          <>
            <Table rowKey={(r) => r.id} rows={list.data.requests} selectedKey={open}
              onRowClick={(r) => { setOpen(r.id); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
              empty={status === 'PENDING' && !q ? 'No exit-exam requests are waiting for a decision.' : 'No exit-exam requests match your search or filter.'}
              columns={[
                { key: 'requestNumber', label: 'Request', className: 'font-mono text-xs whitespace-nowrap' },
                { key: 'student', label: 'Student', render: (r) => <>{r.student.fullName}<div className="text-xs text-gray-500">{r.student.studentId} · {r.student.major}</div></> },
                { key: 'course', label: 'Course', render: (r) => <>{r.course.code}<div className="text-xs text-gray-500">{r.course.name}</div></> },
                { key: 'advisor', label: 'Advisor', render: (r) => r.requestedBy?.fullName ?? '—' },
                { key: 'status', label: 'Status', render: (r) => <ExitStatus request={r} /> },
                { key: 'requestedAt', label: 'Requested', className: 'whitespace-nowrap text-xs text-gray-600', render: (r) => fmtDate(r.requestedAt) },
                { key: 'action', label: '', render: (r) => <span className="text-xs font-medium text-primary-700">{r.status === 'PENDING' ? 'Review' : 'View'}</span> },
              ]} />
            <Pager page={list.data.page} totalPages={list.data.totalPages} total={list.data.total} onPage={setPage} />
          </>
        )}
      </Card>
    </Page>
  );
}
