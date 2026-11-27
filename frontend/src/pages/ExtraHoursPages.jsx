// Person 8 (Sprint 2): extra credit hours. Built only from ../ui.jsx and the styleguide tokens (see FRONTEND-STYLEGUIDE.md).
//   ExtraHoursPanel            Advisor, "Extra hours" tab of an opened advising student   Req 83 request, 95 history, 96 withdraw
//   AdvisorExtraHoursPage      Advisor, the requests I made                               Req 95, 96
//   CoordinatorExtraHoursPage  Coordinator: list, search by student ID, filters, decision  Req 84, 85, 86, 87, 95
//   StudentExtraHoursPage      Advising Student: approved request, choose, pay, defer, retry  Req 88, 90, 91, 92, 93, 95
//   SandboxGatewayPage         the simulated third-party payment page (no card details are ever typed or stored)
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import api, { errorMessage } from '../api/api';
import {
  Alert, Badge, Button, Card, Details, ErrorText, Loading, Muted, Page, Pager, Table, fmtDate, fmtDateTime, inputClass, useApi,
} from '../ui';

const BASE = '/extra-hours';
const money = (egp) => `EGP ${Number(egp).toLocaleString('en-GB', { minimumFractionDigits: 2 })}`;
const STATUS_TONE = {
  PENDING_APPROVAL: 'amber', AWAITING_PAYMENT_CHOICE: 'blue', PAID: 'green', DEFERRED: 'primary', FAILED: 'red',
  CANCELLED: 'gray', REFUNDED: 'purple', REJECTED: 'red', WITHDRAWN: 'gray',
};
export const RequestStatus = ({ request }) => <Badge tone={STATUS_TONE[request.status]}>{request.status_label}</Badge>;

/** Runs an API call, shows what happened, and tells the page to reload. `busy` disables the buttons meanwhile. */
function useAction(onDone) {
  const [state, setState] = useState({ busy: false, ok: '', err: '' });
  const run = useCallback(async (call, okText) => {
    setState({ busy: true, ok: '', err: '' });
    try {
      const { data } = await call();
      setState({ busy: false, ok: okText ?? '', err: '' });
      onDone?.(data, okText);
      return data;
    } catch (error) {
      setState({ busy: false, ok: '', err: errorMessage(error) });
      return null;
    }
  }, [onDone]);
  return [state, run, setState];
}

// ----------------------------------------------------------------------------------------------------- shared pieces

/** Req 83 / 88: every course with hours, price per hour and subtotal, then the total. */
export function CostTable({ request }) {
  return (
    <>
      <Table rowKey={(c) => c.course_code} rows={request.courses} columns={[
        { key: 'course_code', label: 'Course', render: (c) => <>{c.course_code}<div className="text-xs text-gray-500">{c.course_name}</div></> },
        { key: 'credit_hours', label: 'Hours', className: 'text-right' },
        { key: 'type', label: 'Type', render: (c) => <Badge tone={c.repeated ? 'amber' : 'gray'}>{c.repeated ? 'Repeated' : 'New'}</Badge> },
        { key: 'price', label: 'Price per hour', className: 'whitespace-nowrap text-right', render: (c) => money(c.price_per_hour_egp) },
        { key: 'subtotal', label: 'Subtotal', className: 'whitespace-nowrap text-right', render: (c) => money(c.subtotal_egp) },
      ]} />
      <div className="mt-2 flex flex-wrap items-center justify-end gap-x-6 gap-y-1 border-t border-gray-200 pt-2 text-sm">
        <span className="text-gray-600">Total extra hours: <strong className="text-gray-900">{request.total_hours}</strong></span>
        <span className="text-gray-600">Total amount: <strong className="text-base text-gray-900">{money(request.total_amount_egp)}</strong></span>
      </div>
    </>
  );
}

/** Req 83 / 84: the eligibility rules and whether each one is met. The word is shown as well as the colour. */
export function EligibilityChecks({ eligibility, title = 'Eligibility checks' }) {
  if (!eligibility) return null;
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold text-gray-900">{title}</h3>
      <ul className="space-y-1.5 text-sm">
        {eligibility.checks.map((c) => (
          <li key={c.code} className="flex items-start gap-2">
            <Badge tone={c.passed ? 'green' : 'red'}>{c.passed ? 'Met' : 'Not met'}</Badge>
            <span><span className="text-gray-900">{c.label}</span><span className="block text-xs text-gray-500">{c.detail}</span></span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-gray-500">
        Standard allowance {eligibility.standardAllowance} h{eligibility.activeExtraHours ? ` + ${eligibility.activeExtraHours} h already active` : ''} + {eligibility.requestedHours} h requested = {eligibility.totalAfter} h (maximum {eligibility.maxTotal}).
        {eligibility.graduatingWithinYear ? ' Graduating within one year (accepted graduation plan).' : ''}
      </p>
    </div>
  );
}

/** Req 95: the decision and status history, oldest first, with who and why. */
export function HistoryTimeline({ history }) {
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold text-gray-900">Status and decision history</h3>
      <ol className="space-y-2 border-l border-gray-200 pl-4 text-sm">
        {history.map((h, i) => (
          <li key={i} className="relative">
            <span aria-hidden="true" className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-primary-600" />
            <span className="font-medium text-gray-900">{h.status_label}</span>{' '}
            <span className="text-gray-500">· {fmtDateTime(h.at)}{h.by ? ` · ${h.by}` : ''}</span>
            {h.note && <div className="text-gray-700">{h.note}</div>}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** What every role sees about one request. Role-specific actions go in `children`. */
export function RequestDetails({ request: r, showStudent = true, children }) {
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <RequestStatus request={r} />
        <span className="text-sm text-gray-600">{r.next_step}</span>
      </div>
      <div className="mb-4 grid gap-6 lg:grid-cols-2">
        <Details rows={[
          showStudent && ['Student', `${r.student.name} (${r.student.student_id})`],
          showStudent && ['Standing', `${r.student.academic_standing ?? '—'} · semester ${r.student.current_semester ?? '—'}`],
          ['Requested by', r.advisor?.name],
          ['Term', r.term?.name],
          ['Submitted', fmtDateTime(r.submitted_at)],
          r.reason && ['Advisor\'s reason', r.reason],
          ['Coordinator decision', <>{r.decision.label}{r.decision.by ? ` by ${r.decision.by.name}` : ''}{r.decision.at ? ` · ${fmtDateTime(r.decision.at)}` : ''}</>],
          r.decision.note && ['Response note', r.decision.note],
          ['Settlement status', r.settlement.status_label],
          r.settlement.option_label && ['Settlement option', r.settlement.option_label],
          r.settlement.method_label && ['Payment method', r.settlement.method_label],
          r.settlement.installment && ['Installment', `${r.settlement.installment.label}${r.settlement.installment.due_date ? ` (due ${fmtDate(r.settlement.installment.due_date)})` : ''}`],
          ['Extra hours active', r.extra_hours_active ? 'Yes' : 'No'],
        ]} />
        <EligibilityChecks eligibility={r.eligibility} title="Eligibility checks when requested" />
      </div>
      <CostTable request={r} />
      <div className="mt-4"><HistoryTimeline history={r.history} /></div>
      {children}
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------- Advisor

/** The one-line summary table used by the Advisor lists. */
const requestColumns = (withStudent) => [
  { key: 'number', label: 'Request', className: 'whitespace-nowrap', render: (r) => r.request_number ?? r.id.slice(0, 8) },
  ...(withStudent ? [{ key: 'student', label: 'Student', render: (r) => <>{r.student.name}<div className="font-mono text-xs text-gray-500">{r.student.student_id}</div></> }] : []),
  { key: 'courses', label: 'Courses', render: (r) => <>{r.courses.map((c) => c.course_code).join(', ')}<div className="text-xs text-gray-500">{r.total_hours} h</div></> },
  { key: 'amount', label: 'Amount', className: 'whitespace-nowrap text-right', render: (r) => money(r.total_amount_egp) },
  { key: 'submitted', label: 'Submitted', className: 'whitespace-nowrap', render: (r) => fmtDate(r.submitted_at) },
  { key: 'status', label: 'Status', render: (r) => <RequestStatus request={r} /> },
];

/** Req 96: withdraw while the Coordinator has not decided. Needs a confirmation: it cannot be undone. */
function WithdrawBox({ request, onDone }) {
  const [reason, setReason] = useState('');
  const [state, run] = useAction(onDone);
  if (!request.actions.can_withdraw) return null;
  const submit = () => {
    if (!window.confirm(`Withdraw request ${request.request_number}? The Coordinator will no longer see it, and the student's status goes back to where it was.`)) return;
    run(() => api.post(`${BASE}/${request.id}/withdraw`, { reason }), 'Request withdrawn.');
  };
  return (
    <div className="mt-4 border-t border-gray-200 pt-4">
      <h3 className="mb-1 text-sm font-semibold text-gray-900">Withdraw this request</h3>
      <p className="mb-2 text-sm text-gray-500">Possible only until the Coordinator decides. Approved requests use the cancellation or refund flow instead.</p>
      <ErrorText>{state.err}</ErrorText>
      <textarea className={`${inputClass} w-full`} rows={2} maxLength={500} placeholder="Reason (optional)" aria-label="Withdrawal reason" value={reason} onChange={(e) => setReason(e.target.value)} />
      <div className="mt-2"><Button variant="danger" disabled={state.busy} onClick={submit}>{state.busy ? 'Withdrawing…' : 'Withdraw request'}</Button></div>
    </div>
  );
}

/**
 * Person 9 (Req 102, 120): after payment or deferral the request cannot be withdrawn; the Advisor asks for it to be
 * cancelled instead. Every Coordinator is notified and refunds it (or cancels the deferred charge) in Financial records.
 */
function CancellationRequestBox({ request, onDone }) {
  const settled = ['PAID', 'DEFERRED'].includes(request.status);
  const state = useApi(settled ? `/extra-hours-finance/requests/${request.id}/reversal-request` : null);
  const [reason, setReason] = useState('');
  const [action, run] = useAction(() => { state.reload(); onDone?.(); });
  if (!settled || !state.data) return null;
  const s = state.data;
  const refund = s.action === 'REFUND';
  const submit = () => {
    if (!window.confirm(`Ask the Coordinator to cancel ${request.request_number} and ${refund ? `refund ${money(s.amount_egp)} to the student's wallet` : `remove the ${money(s.amount_egp)} deferred charge`}? The extra hours will be revoked.`)) return;
    run(() => api.post(`/extra-hours-finance/requests/${request.id}/reversal-request`, { reason }), 'Cancellation requested. The Coordinator has been notified.');
  };
  return (
    <div className="mt-4 border-t border-gray-200 pt-4">
      <h3 className="mb-1 text-sm font-semibold text-gray-900">Cancel this request</h3>
      {s.pending && <Alert tone="warning">Cancellation requested{s.pending.by ? ` by ${s.pending.by}` : ''} on {fmtDateTime(s.pending.at)}: {s.pending.reason}. Waiting for the Coordinator.</Alert>}
      {s.completed && <Alert tone="info">{s.completed.type === 'REFUND' ? 'Refunded to the student\'s wallet' : 'Deferred charge cancelled'} on {fmtDateTime(s.completed.at)}.</Alert>}
      {action.ok && <Alert tone="success">{action.ok}</Alert>}
      {s.can_request && (
        <>
          <p className="mb-2 text-sm text-gray-500">
            {refund ? `The student paid ${money(s.amount_egp)}. ` : `${money(s.amount_egp)} is deferred to the next installment. `}
            The Coordinator {refund ? 'refunds it to the student\'s wallet' : 'removes it from the installment'} and the extra hours are revoked.
          </p>
          <ErrorText>{action.err}</ErrorText>
          <textarea className={`${inputClass} w-full`} rows={2} maxLength={500} placeholder="Reason (required)" aria-label="Cancellation reason"
            value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="mt-2"><Button variant="danger" disabled={action.busy || reason.trim().length < 3} onClick={submit}>{action.busy ? 'Sending…' : 'Request cancellation'}</Button></div>
        </>
      )}
    </div>
  );
}

/** Opens one request for an Advisor (own request: with the withdraw box). */
function AdvisorRequestCard({ id, onClose, onChanged }) {
  const { data, error, loading, reload } = useApi(`${BASE}/${id}`);
  const changed = () => { reload(); onChanged?.(); };
  return (
    <Card title={data ? `Request ${data.request.request_number}` : 'Request'} actions={<Button variant="ghost" onClick={onClose}>Close</Button>}>
      {loading && !data && <Loading />}
      <ErrorText>{error}</ErrorText>
      {data && (
        <RequestDetails request={data.request}>
          <WithdrawBox request={data.request} onDone={changed} />
          <CancellationRequestBox request={data.request} onDone={changed} />
        </RequestDetails>
      )}
    </Card>
  );
}

/** Req 83: the request form of one advising student, inside the "Extra hours" tab. */
export function ExtraHoursPanel({ studentRef }) {
  const [termId, setTermId] = useState('');
  const ctx = useApi(`${BASE}/student/${studentRef}`, termId ? { termId } : undefined);
  const [picked, setPicked] = useState([]);
  const [reason, setReason] = useState('');
  const [quote, setQuote] = useState(null);
  const [quoteError, setQuoteError] = useState('');
  const [openId, setOpenId] = useState(null);
  const [done, setDone] = useState('');
  const [state, run] = useAction(null);

  useEffect(() => { setPicked([]); setQuote(null); setReason(''); setOpenId(null); setDone(''); setTermId(''); }, [studentRef]);
  // The cost and eligibility are worked out by the server (never by the page) every time the selection changes.
  useEffect(() => {
    let cancelled = false;
    if (!ctx.data || picked.length === 0) { setQuote(null); setQuoteError(''); return undefined; }
    api.post(`${BASE}/student/${studentRef}/quote`, { courseCodes: picked, termId: ctx.data.term.id })
      .then(({ data }) => { if (!cancelled) { setQuote(data); setQuoteError(''); } })
      .catch((e) => { if (!cancelled) setQuoteError(errorMessage(e)); });
    return () => { cancelled = true; };
  }, [picked, studentRef, ctx.data?.term.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const d = ctx.data;
  const toggle = (code) => setPicked((p) => (p.includes(code) ? p.filter((c) => c !== code) : [...p, code]));
  const canSubmit = quote && quote.eligibility.passed && quote.problems.length === 0 && !state.busy;

  const submit = async () => {
    if (!window.confirm(`Send ${quote.total_hours} extra hour${quote.total_hours === 1 ? '' : 's'} (${money(quote.total_amount_egp)}) for ${d.student.name} to the Coordinator?`)) return;
    const result = await run(() => api.post(`${BASE}/student/${studentRef}`, { courseCodes: picked, termId: d.term.id, reason }));
    if (result) { setDone(`Request ${result.request.request_number} was sent to the Coordinator.`); setPicked([]); setReason(''); setOpenId(result.request.id); ctx.reload(); }
  };

  if (ctx.loading && !d) return <Loading />;
  if (ctx.error) return <ErrorText>{ctx.error}</ErrorText>;
  if (!d) return null;
  const e = d.eligibility;
  return (
    <div>
      <Alert tone="success">{done}</Alert>
      <div className="mb-4 grid gap-6 lg:grid-cols-2">
        <Details rows={[
          ['Student', `${d.student.name} (${d.student.student_id})`],
          ['Semester / standing', `${d.student.current_semester} · ${d.student.academic_standing}`],
          ['Term', d.terms.length > 1
            ? <select className={inputClass} aria-label="Term" value={d.term.id} onChange={(ev) => setTermId(ev.target.value)}>{d.terms.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
            : d.term.name],
          ['Standard allowance', `${e.standardAllowance} hours`],
          ['Extra hours already active', `${e.activeExtraHours} hours`],
          ['Extra hours still possible', `${e.remainingExtraHours} hours`],
          ['Prices', `New course ${money(d.prices.new_egp)} per hour · repeated course ${money(d.prices.repeated_egp)} per hour`],
        ]} />
        <EligibilityChecks eligibility={quote?.eligibility ?? e} title={quote ? 'Eligibility for this selection' : 'Eligibility rules'} />
      </div>

      {!d.can_request ? <Alert tone="warning">{d.blocked_reason ?? 'Extra hours cannot be requested for this student right now.'}</Alert> : (
        <>
          <h3 className="mb-2 text-sm font-semibold text-gray-900">1. Choose the courses</h3>
          <div className="max-h-72 overflow-y-auto rounded border border-gray-200 [&_thead_th]:sticky [&_thead_th]:top-0 [&_thead_th]:bg-gray-50">
            <Table rowKey={(c) => c.course_code} rows={d.courses} empty="No course can be added for this student in this term."
              onRowClick={(c) => toggle(c.course_code)} selectedKey={null}
              columns={[
                { key: 'pick', label: '', className: 'w-8', render: (c) => <input type="checkbox" aria-label={`Select ${c.course_code}`} checked={picked.includes(c.course_code)} onChange={() => toggle(c.course_code)} onClick={(ev) => ev.stopPropagation()} /> },
                { key: 'course_code', label: 'Course', className: 'whitespace-nowrap' },
                { key: 'course_name', label: 'Name' },
                { key: 'credit_hours', label: 'Hours', className: 'text-right' },
                { key: 'type', label: 'Type', render: (c) => <Badge tone={c.repeated ? 'amber' : 'gray'}>{c.repeated ? 'Repeated' : 'New'}</Badge> },
                { key: 'price', label: 'Price per hour', className: 'text-right', render: (c) => money(c.price_per_hour_egp) },
              ]} />
          </div>

          <h3 className="mb-2 mt-4 text-sm font-semibold text-gray-900">2. Check the cost</h3>
          {picked.length === 0 && <Muted>Select at least one course to see the total hours and cost.</Muted>}
          <ErrorText>{quoteError}</ErrorText>
          {quote && (
            <>
              {quote.problems.map((p) => <Alert key={p} tone="error">{p}</Alert>)}
              {!quote.eligibility.passed && <Alert tone="error">{quote.eligibility.checks.filter((c) => !c.passed).map((c) => c.detail).join(' ')}</Alert>}
              <CostTable request={{ courses: quote.courses.map((c) => c), total_hours: quote.total_hours, total_amount_egp: quote.total_amount_egp }} />
            </>
          )}

          <h3 className="mb-2 mt-4 text-sm font-semibold text-gray-900">3. Send to the Coordinator</h3>
          <ErrorText>{state.err}</ErrorText>
          <textarea className={`${inputClass} w-full`} rows={2} maxLength={500} placeholder="Reason for the request (optional)" aria-label="Reason" value={reason} onChange={(ev) => setReason(ev.target.value)} />
          <div className="mt-2 flex items-center gap-3">
            <Button disabled={!canSubmit} onClick={submit}>{state.busy ? 'Sending…' : 'Send request'}</Button>
            {!canSubmit && picked.length > 0 && quote && <span className="text-sm text-gray-500">Fix the problems above to send it.</span>}
          </div>
        </>
      )}

      <h3 className="mb-2 mt-6 text-sm font-semibold text-gray-900">Extra-hours requests for this student</h3>
      <Table rowKey={(r) => r.id} rows={d.requests} selectedKey={openId} onRowClick={(r) => setOpenId(r.id)} empty="No extra-hours requests yet."
        columns={requestColumns(false)} />
      {openId && <div className="mt-4"><AdvisorRequestCard id={openId} onClose={() => setOpenId(null)} onChanged={ctx.reload} /></div>}
    </div>
  );
}

/** Req 95, 96: the requests this Advisor made, with their history and a withdraw button. */
export function AdvisorExtraHoursPage() {
  const list = useApi(`${BASE}/mine`);
  const [openId, setOpenId] = useState(null);
  return (
    <Page title="Extra-hours requests" subtitle="The requests you made, their decision and settlement status. To make a new one, open a student under Advising students and choose the Extra hours tab.">
      {openId && <AdvisorRequestCard id={openId} onClose={() => setOpenId(null)} onChanged={list.reload} />}
      <Card>
        <ErrorText>{list.error}</ErrorText>
        {list.loading && !list.data ? <Loading /> : list.data && (
          <Table rowKey={(r) => r.id} rows={list.data.requests} selectedKey={openId} onRowClick={(r) => setOpenId(r.id)}
            empty="You have not requested extra hours for any student yet." columns={requestColumns(true)} />
        )}
      </Card>
    </Page>
  );
}

// ----------------------------------------------------------------------------------------------------- Coordinator

const EMPTY = { q: '', advisor: '', decision: '', settlementOption: '', settlementStatus: '' };

/** Req 87: approve or reject with a response note. A rejection needs the reason. */
function DecisionBox({ request, onDone }) {
  const [note, setNote] = useState('');
  const [state, run] = useAction(onDone);
  useEffect(() => { setNote(''); }, [request.id]);
  if (!request.actions.can_decide) return null;
  const decide = (decision) => {
    const text = decision === 'APPROVE'
      ? `Approve ${request.total_hours} extra hours (${money(request.total_amount_egp)}) for ${request.student.name}? The student can then pay or defer the amount.`
      : `Reject the request of ${request.student.name}? The Advisor and the student will see your note.`;
    if (window.confirm(text)) run(() => api.post(`${BASE}/${request.id}/decision`, { decision, note }), decision === 'APPROVE' ? 'Request approved. The student was notified.' : 'Request rejected. The Advisor and the student were notified.');
  };
  const now = request.eligibility_now;
  return (
    <div className="mt-4 border-t border-gray-200 pt-4">
      <h3 className="mb-1 text-sm font-semibold text-gray-900">Your decision</h3>
      {now && !now.passed && <Alert tone="warning">On today's facts this request no longer meets the rules: {now.checks.filter((c) => !c.passed).map((c) => c.detail).join(' ')} It cannot be approved.</Alert>}
      {now?.passed && <p className="mb-2 text-sm text-gray-500">Checked again just now: the student still meets every rule.</p>}
      <ErrorText>{state.err}</ErrorText>
      <label className="mb-1 block text-xs text-gray-500" htmlFor="eh-note">Response note (required when rejecting)</label>
      <textarea id="eh-note" className={`${inputClass} w-full`} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="mt-2 flex gap-2">
        <Button disabled={state.busy || (now && !now.passed)} onClick={() => decide('APPROVE')}>Approve</Button>
        <Button variant="danger" disabled={state.busy || note.trim().length < 3} onClick={() => decide('REJECT')}>Reject</Button>
      </div>
    </div>
  );
}

export function CoordinatorExtraHoursPage() {
  const [filters, setFilters] = useState(EMPTY);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [query] = useSearchParams();
  const [openId, setOpenId] = useState(() => query.get('open')); // ?open=<id>: a link from the Pending work dashboard
  const [message, setMessage] = useState('');
  const options = useApi(`${BASE}/options`);
  const active = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
  const list = useApi(BASE, { ...active, page, limit: 20 });
  const detail = useApi(openId ? `${BASE}/${openId}` : null);

  const set = (k) => (e) => { setFilters((f) => ({ ...f, [k]: e.target.value })); setPage(1); };
  // A plain function (not a component), so the drop-downs keep keyboard focus between renders.
  const select = (k, label, items) => (
    <select className={inputClass} value={filters[k]} onChange={set(k)} aria-label={label}>
      <option value="">{label}: all</option>
      {items?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
  const decided = (data) => { setMessage(data.request.status === 'REJECTED' ? 'Request rejected. The Advisor and the student were notified.' : 'Request approved. The student was notified.'); detail.reload(); list.reload(); };
  const d = list.data;
  return (
    <Page title="Extra-hours requests" subtitle="Requests from Advisors for extra credit hours. Select a request to see its checks and cost, then approve or reject it.">
      {d && d.pending > 0 && <Alert tone="info"><strong>{d.pending}</strong> request{d.pending === 1 ? '' : 's'} waiting for your decision. Filter by decision “Pending” to see them.</Alert>}
      <Card>
        <form className="mb-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); setFilters((f) => ({ ...f, q: search.trim() })); setPage(1); }}>
          <input className={`${inputClass} min-w-[260px] flex-1`} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by student ID, e.g. 53-1001" aria-label="Search by student ID" />
          <Button type="submit">Search</Button>
        </form>
        <div className="flex flex-wrap gap-2">
          {select('advisor', 'Advisor', options.data?.advisors)}
          {select('decision', 'Decision', options.data?.decisions)}
          {select('settlementOption', 'Settlement option', options.data?.settlementOptions)}
          {select('settlementStatus', 'Settlement status', options.data?.settlementStatuses)}
          <Button variant="ghost" disabled={!Object.keys(active).length} onClick={() => { setFilters(EMPTY); setSearch(''); setPage(1); }}>Clear{Object.keys(active).length ? ` (${Object.keys(active).length})` : ''}</Button>
        </div>
      </Card>

      {openId && (
        <Card title={detail.data ? `Request ${detail.data.request.request_number}` : 'Request'} actions={<Button variant="ghost" onClick={() => { setOpenId(null); setMessage(''); }}>Back to the list</Button>}>
          {detail.loading && !detail.data && <Loading />}
          <ErrorText>{detail.error}</ErrorText>
          <Alert tone="success">{message}</Alert>
          {detail.data && <RequestDetails request={detail.data.request}><DecisionBox request={detail.data.request} onDone={decided} /></RequestDetails>}
        </Card>
      )}

      <Card>
        <ErrorText>{list.error}</ErrorText>
        {list.loading && !d ? <Loading /> : d && (
          <>
            <Table rowKey={(r) => r.id} rows={d.requests} selectedKey={openId} onRowClick={(r) => { setOpenId(r.id); setMessage(''); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
              empty="No extra-hours requests match your search or filters."
              columns={[
                ...requestColumns(true).slice(0, 2),
                { key: 'advisor', label: 'Advisor', render: (r) => r.advisor?.name ?? '—' },
                ...requestColumns(true).slice(2, 5),
                { key: 'decision', label: 'Decision', render: (r) => r.decision.label },
                { key: 'settlement', label: 'Settlement', render: (r) => <>{r.settlement.status_label ?? '—'}<div className="text-xs text-gray-500">{r.settlement.option_label}</div></> },
              ]} />
            <Pager page={d.page} totalPages={d.totalPages} total={d.total} onPage={setPage} />
          </>
        )}
      </Card>
    </Page>
  );
}

// -------------------------------------------------------------------------------------------------------- Student

function ChoiceCard({ selected, onSelect, title, text, disabled }) {
  return (
    <button type="button" disabled={disabled} onClick={onSelect} aria-pressed={selected}
      className={`rounded-lg border p-4 text-left shadow-elev-1 transition-colors disabled:opacity-50 ${selected ? 'border-primary-600 bg-primary-50' : 'border-gray-200 bg-white hover:border-gray-400'}`}>
      <span className="flex items-center gap-2 text-sm font-semibold text-gray-900">
        <span aria-hidden="true" className={`grid h-4 w-4 place-items-center rounded-full border ${selected ? 'border-primary-600' : 'border-gray-400'}`}>{selected && <span className="h-2 w-2 rounded-full bg-primary-600" />}</span>
        {title}
      </span>
      <span className="mt-1 block text-sm text-gray-600">{text}</span>
    </button>
  );
}

/** Req 90-93 for one approved request. */
function PayPanel({ request: r, onChanged }) {
  const navigate = useNavigate();
  const [choice, setChoice] = useState(r.settlement.chosen);
  const [method, setMethod] = useState(null);
  const [state, run] = useAction(onChanged);
  useEffect(() => { setChoice(r.settlement.chosen); }, [r.id, r.settlement.chosen]);
  const a = r.actions;
  if (!a.can_choose) return null;

  const pick = (option) => { setChoice(option); setMethod(null); api.post(`${BASE}/me/${r.id}/choice`, { option }).catch(() => {}); }; // Req 90: remembered, not confirmed
  const goGateway = async (path, okText) => {
    const data = await run(() => api.post(path), okText);
    if (data?.session) navigate(data.session.checkout_path);
  };
  const walletOk = r.wallet.sufficient;
  return (
    <div className="mt-5 border-t border-gray-200 pt-4">
      <h3 className="mb-1 text-base font-semibold text-gray-900">How would you like to pay {money(r.total_amount_egp)}?</h3>
      <p className="mb-3 text-sm text-gray-500">Adding the amount to your next installment activates your extra hours straight away; paying now activates them once the payment succeeds. Until then this request stays “Awaiting Payment Choice”.</p>
      {r.status !== 'AWAITING_PAYMENT_CHOICE' && (
        <Alert tone="warning">Your last gateway payment {r.status === 'FAILED' ? 'failed' : 'was cancelled'}. Nothing was charged. You can retry, pay from your wallet, or add it to your next installment.</Alert>
      )}
      <ErrorText>{state.err}</ErrorText>
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <ChoiceCard selected={choice === 'PAY_NOW'} onSelect={() => pick('PAY_NOW')} title="Pay now" text="Pay the full amount from your wallet or through the payment gateway." />
        <ChoiceCard selected={choice === 'NEXT_INSTALLMENT'} onSelect={() => pick('NEXT_INSTALLMENT')} title="Add to my next installment" text="Nothing is charged today. The amount is added to your next university installment." />
      </div>

      {choice === 'PAY_NOW' && (
        <div className="rounded-lg border border-gray-200 bg-gray-50 p-4">
          <h4 className="mb-2 text-sm font-semibold text-gray-900">Payment method</h4>
          <div className="mb-3 grid gap-3 sm:grid-cols-2">
            <ChoiceCard selected={method === 'WALLET'} disabled={!walletOk} onSelect={() => setMethod('WALLET')} title="Wallet"
              text={walletOk ? `Balance ${money(r.wallet.balance_egp)}. The full amount is taken from it.` : `Balance ${money(r.wallet.balance_egp)} is not enough. Wallet payments cannot be split.`} />
            <ChoiceCard selected={method === 'GATEWAY'} onSelect={() => setMethod('GATEWAY')} title="Payment gateway (sandbox)" text="You are sent to the gateway's page to pay. Card details are never entered or stored here." />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {method === 'WALLET' && (
              <Button disabled={state.busy} onClick={() => { if (window.confirm(`Pay ${money(r.total_amount_egp)} from your wallet now?`)) run(() => api.post(`${BASE}/me/${r.id}/pay/wallet`), 'Payment successful. Your extra hours are now active.'); }}>
                {state.busy ? 'Paying…' : `Pay ${money(r.total_amount_egp)} from wallet`}
              </Button>
            )}
            {method === 'GATEWAY' && !a.can_retry && <Button disabled={state.busy} onClick={() => goGateway(`${BASE}/me/${r.id}/pay/gateway`)}>{state.busy ? 'Opening…' : 'Continue to the payment gateway'}</Button>}
            {a.can_retry && <Button disabled={state.busy} onClick={() => goGateway(`${BASE}/me/${r.id}/pay/retry`)}>Retry gateway payment</Button>}
            {!method && !a.can_retry && <span className="text-sm text-gray-500">Choose a payment method to continue.</span>}
          </div>
        </div>
      )}

      {choice === 'NEXT_INSTALLMENT' && (
        <div className="rounded-lg border border-gray-200 bg-gray-50 p-4">
          <p className="mb-3 text-sm text-gray-800">
            {money(r.total_amount_egp)} will be added to your <strong>{r.next_installment?.label ?? 'next installment'}</strong>{r.next_installment?.due_date ? `, due ${fmtDate(r.next_installment.due_date)}` : ''}.
            Your wallet and card are not charged now.
          </p>
          <Button disabled={state.busy} onClick={() => { if (window.confirm(`Add ${money(r.total_amount_egp)} to your ${r.next_installment?.label ?? 'next installment'}?`)) run(() => api.post(`${BASE}/me/${r.id}/defer`, { confirm: true }), 'Done. The amount was added to your next installment and your extra hours are active.'); }}>
            {state.busy ? 'Confirming…' : 'Confirm and add to next installment'}
          </Button>
        </div>
      )}
      {a.can_retry && choice !== 'PAY_NOW' && <div className="mt-3"><Button variant="secondary" onClick={() => pick('PAY_NOW')}>Pay now instead</Button></div>}
    </div>
  );
}

/** Req 88: one request as the student sees it. */
function StudentRequestCard({ id, onClose, notice }) {
  const { data, error, loading, reload } = useApi(`${BASE}/me/${id}`);
  const [done, setDone] = useState('');
  return (
    <Card title={data ? `Request ${data.request.request_number}` : 'Request'} actions={<Button variant="ghost" onClick={onClose}>Back to my requests</Button>}>
      {loading && !data && <Loading />}
      <ErrorText>{error}</ErrorText>
      <Alert tone={notice?.tone ?? 'success'}>{notice?.text}</Alert>
      <Alert tone="success">{done}</Alert>
      {data && (
        <RequestDetails request={data.request} showStudent={false}>
          <PayPanel request={data.request} onChanged={(_, text) => { if (text) setDone(text); reload(); }} />
        </RequestDetails>
      )}
    </Card>
  );
}

export function StudentExtraHoursPage() {
  const list = useApi(`${BASE}/me`);
  const [params, setParams] = useSearchParams();
  const openId = params.get('open');
  const [notice, setNotice] = useState(null);
  useEffect(() => {
    const result = params.get('result');
    if (result) setNotice({ SUCCESS: { tone: 'success', text: 'Payment successful. Your extra hours are now active.' }, DECLINED: { tone: 'error', text: 'The payment was declined. Nothing was charged. You can retry below.' }, CANCELLED: { tone: 'warning', text: 'You cancelled the payment. Nothing was charged. You can retry below.' } }[result] ?? null);
  }, [params]);
  const close = () => { setParams({}); setNotice(null); list.reload(); };
  const waiting = list.data?.requests.filter((r) => r.actions.can_choose).length ?? 0;
  return (
    <Page title="Extra credit hours" subtitle="Extra hours your advisor requested for you. Once the Coordinator approves a request, choose how to pay for it.">
      {!openId && waiting > 0 && <Alert tone="warning"><strong>{waiting}</strong> approved request{waiting === 1 ? ' needs' : 's need'} your payment choice. Select it below.</Alert>}
      {openId && <StudentRequestCard id={openId} onClose={close} notice={notice} />}
      {!openId && (
        <Card>
          <ErrorText>{list.error}</ErrorText>
          {list.loading && !list.data ? <Loading /> : list.data && (
            <Table rowKey={(r) => r.id} rows={list.data.requests} onRowClick={(r) => setParams({ open: r.id })} empty="Nobody has requested extra hours for you."
              columns={[
                ...requestColumns(false).slice(0, 4),
                { key: 'status', label: 'Status', render: (r) => <><RequestStatus request={r} /><div className="mt-1 max-w-xs text-xs text-gray-500">{r.next_step}</div></> },
              ]} />
          )}
        </Card>
      )}
    </Page>
  );
}

// ------------------------------------------------------------------------------------------------------- sandbox gateway

/**
 * The SIMULATED third-party gateway page (Req 91, 93). It stands in for the page a real gateway would host: the card
 * details would be typed THERE, so this platform never sees them. Here there is nothing to type: pick an outcome.
 */
export function SandboxGatewayPage() {
  const { requestId, sessionId } = useParams();
  const navigate = useNavigate();
  const { data, error, loading } = useApi(`${BASE}/me/${requestId}`);
  const [state, run] = useAction(null);
  const session = useMemo(() => data?.request.open_gateway_session, [data]);
  const finish = async (outcome) => {
    const result = await run(() => api.post(`${BASE}/me/${requestId}/gateway/${sessionId}/complete`, { outcome }));
    if (result) navigate(`/extra-hours?open=${requestId}&result=${outcome === 'SUCCESS' ? 'SUCCESS' : outcome}`);
  };
  const r = data?.request;
  const valid = session?.session_id === sessionId;
  return (
    <Page wide={false} title="Payment gateway" subtitle="Sandbox environment: this is a test page, no real money moves.">
      <Card>
        {loading && <Loading />}
        <ErrorText>{error}</ErrorText>
        {r && !valid && (
          <>
            <Alert tone="warning">This payment session is no longer open. It may have expired, been completed already, or the request was settled another way.</Alert>
            <Button onClick={() => navigate(`/extra-hours?open=${requestId}`)}>Back to my request</Button>
          </>
        )}
        {r && valid && (
          <>
            <Details rows={[['Merchant', 'GUC Scheduling — extra credit hours'], ['Request', r.request_number], ['Amount', <strong key="a">{money(r.total_amount_egp)}</strong>], ['Gateway reference', <span key="r" className="font-mono">{session.reference}</span>]]} />
            <div className="mt-4" />
            <Alert tone="info">A real gateway would ask for your card details on its own page. In this sandbox there is nothing to type: choose the result you want to test. No card number, CVV or password is ever sent to or stored by GUC Scheduling.</Alert>
            <ErrorText>{state.err}</ErrorText>
            <div className="flex flex-wrap gap-2">
              <Button disabled={state.busy} onClick={() => finish('SUCCESS')}>Simulate successful payment</Button>
              <Button variant="secondary" disabled={state.busy} onClick={() => finish('DECLINED')}>Simulate declined payment</Button>
              <Button variant="tertiary" disabled={state.busy} onClick={() => finish('CANCELLED')}>Cancel payment</Button>
            </div>
          </>
        )}
      </Card>
    </Page>
  );
}
