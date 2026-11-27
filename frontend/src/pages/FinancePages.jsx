// Person 9: extra-hours financial records.
//   MyPaymentsPage         Advising Student             Req 97 payment + deferred-charge history, Req 94 receipt / confirmation
//   FinancialRecordsPage   Coordinator / Administrator  Req 98 list, 99 search, 100 filters, 101 details, 102 refund / cancel, 127 export
//                                                       + the Advisor cancellation requests waiting for action (Req 120)
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import api, { errorMessage } from '../api/api';
import {
  Alert, Badge, Button, Card, Details, ErrorText, Loading, Muted, OkText, Page, Pager, Table, fmtDate, fmtDateTime, inputClass, useApi,
} from '../ui';

const BASE = '/extra-hours-finance';
const STATUS_TONE = { PAID: 'green', FAILED: 'red', CANCELLED: 'gray', DEFERRED: 'amber', REFUNDED: 'purple', CHARGE_CANCELLED: 'purple' };
const FinanceStatus = ({ record }) => <Badge tone={STATUS_TONE[record.status]}>{record.status_label}</Badge>;
const money = (egp) => `EGP ${Number(egp).toLocaleString('en-GB', { minimumFractionDigits: 2 })}`;

function CourseTable({ courses }) {
  return (
    <Table rowKey={(c) => c.course_code} rows={courses} columns={[
      { key: 'course_code', label: 'Course', render: (c) => <>{c.course_code}<div className="text-xs text-gray-500">{c.course_name}</div></> },
      { key: 'credit_hours', label: 'Hours', className: 'text-right' },
      { key: 'type', label: 'Type', render: (c) => (c.repeated ? 'Repeated' : 'New') },
      { key: 'price', label: 'Price / hour', className: 'text-right', render: (c) => money(c.price_per_hour_egp) },
      { key: 'subtotal', label: 'Subtotal', className: 'text-right', render: (c) => money(c.subtotal_egp) },
      { key: 'schedule_addition', label: 'Schedule', render: (c) => (c.schedule_addition ? <Badge tone={c.schedule_addition === 'REVOKED' ? 'red' : 'gray'}>{c.schedule_addition.toLowerCase()}</Badge> : '—') },
    ]} />
  );
}

function ReversalNote({ reversal, by }) {
  if (!reversal) return null;
  return (
    <p className="mt-3 rounded border border-info-border bg-info-bg px-3 py-2 text-sm text-info-text">
      {reversal.type_label}: {money(reversal.amount_egp)} on {fmtDateTime(reversal.at)}{by ? ` by ${by}` : ''}. Reason: {reversal.reason}.
      {' '}{reversal.revoked_hours} extra hour{reversal.revoked_hours === 1 ? '' : 's'} revoked
      {reversal.revoked_courses?.length ? `; removed from the unprocessed schedule: ${reversal.revoked_courses.join(', ')}` : ''}
      {reversal.kept_courses?.length ? `; already processed (reopen the schedule to remove): ${reversal.kept_courses.join(', ')}` : ''}.
    </p>
  );
}

// ------------------------------------------------------------------------------------------------ student

/** Req 94: the receipt (paid) or the deferred-payment confirmation of one record, with a PDF download. */
function Receipt({ recordId, onClose }) {
  const { data: r, error, loading } = useApi(`${BASE}/me/${recordId}/receipt`);
  return (
    <Card title={r?.title ?? 'Receipt'} actions={(
      <>
        {r && <a className="rounded bg-primary-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-primary-500 active:bg-primary-700"
          href={`/api${BASE}/me/${recordId}/receipt?format=pdf`} download>Download PDF</a>}
        <Button variant="ghost" onClick={onClose}>Close</Button>
      </>
    )}>
      {loading && <Loading />}
      <ErrorText>{error}</ErrorText>
      {r && (
        <>
          {r.note && <p className="mb-3 rounded border border-warning-border bg-warning-bg px-3 py-2 text-sm text-warning-text">{r.note}</p>}
          <Details rows={[
            ['Student', `${r.student.name} (${r.student.student_id})`],
            ['Extra-hours request', r.request_number],
            ...(r.kind === 'PAYMENT_RECEIPT' ? [
              ['Amount paid', money(r.amount_paid_egp)],
              ['Payment method', r.payment_method],
              ['Transaction reference', <span className="font-mono">{r.transaction_reference}</span>],
              ['Payment date', fmtDateTime(r.paid_at)],
            ] : [
              ['Installment', r.installment?.label],
              r.installment?.due_date && ['Installment due', fmtDate(r.installment.due_date)],
              ['Amount due', money(r.amount_due_egp)],
              ['Deferred-charge reference', <span className="font-mono">{r.deferred_charge_reference}</span>],
              ['Confirmation date', fmtDateTime(r.confirmed_at)],
            ]),
            ['Status', r.status_label],
            ['Total extra hours', r.total_hours],
          ]} />
          <ReversalNote reversal={r.reversal} />
          {r.courses.length > 0 && <div className="mt-4"><CourseTable courses={r.courses} /></div>}
        </>
      )}
    </Card>
  );
}

export function MyPaymentsPage() {
  const { data, error, loading } = useApi(`${BASE}/me`);
  const [open, setOpen] = useState(null);
  return (
    <Page title="Extra-hours payments"
      subtitle="Every payment, failed attempt and deferred charge for your extra credit hours, with its receipt or confirmation.">
      {loading && <Loading />}
      <ErrorText>{error}</ErrorText>
      {open && <Receipt recordId={open} onClose={() => setOpen(null)} />}
      {data && (
        <Card>
          <Table rowKey={(r) => r.id} rows={data.records} selectedKey={open} empty="You have no extra-hours payments or deferred charges." columns={[
            { key: 'date', label: 'Date', className: 'whitespace-nowrap', render: (r) => fmtDateTime(r.date) },
            { key: 'request', label: 'Request', render: (r) => <><span className="whitespace-nowrap">{r.request_number ?? '—'}</span><div className="text-xs text-gray-500">{r.request?.courses.map((c) => c.course_code).join(', ')} · {r.request?.total_hours} h</div></> },
            { key: 'amount', label: 'Amount', className: 'text-right whitespace-nowrap', render: (r) => money(r.amount_egp) },
            { key: 'option', label: 'Settlement option', render: (r) => <>{r.settlement_option_label}<div className="text-xs text-gray-500">{r.payment_method_label ?? r.installment?.label}</div></> },
            { key: 'reference', label: 'Reference', className: 'font-mono text-xs', render: (r) => r.reference ?? '—' },
            { key: 'status', label: 'Status', render: (r) => (
              <>
                <FinanceStatus record={r} />
                {r.failure_reason && <div className="text-xs text-gray-500">{r.failure_reason}</div>}
                <div className="mt-1">
                  {r.has_receipt
                    ? <Button variant="ghost" className="!px-2 !py-0.5 text-xs" onClick={() => setOpen(r.id)}>{r.settlement_option === 'PAY_NOW' ? 'View receipt' : 'View confirmation'}</Button>
                    : <span className="text-xs text-gray-400">No receipt</span>}
                </div>
              </>
            ) },
          ]} />
        </Card>
      )}
    </Page>
  );
}

// ------------------------------------------------------------------------------------------------ staff

const EMPTY = { q: '', from: '', to: '', settlementOption: '', status: '', reversalRequested: '' };
const PAGE_SIZE = 20;

/** Req 101 details + Req 102 reversal. */
function RecordDetails({ id, onClose, onChanged }) {
  const { data: r, error, loading, reload } = useApi(`${BASE}/records/${id}`);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ ok: '', err: '' });
  useEffect(() => { setReason(''); setMsg({ ok: '', err: '' }); }, [id]);
  // An Advisor's cancellation request supplies the reason; the Coordinator can still edit it.
  const advisorReason = r?.reversal_requested ? r.reversal_request.reason : '';
  useEffect(() => { if (advisorReason) setReason(advisorReason); }, [id, advisorReason]);

  const submit = async () => {
    const e = r.eligibility;
    const what = e.action === 'REFUND'
      ? `Refund ${money(r.amount_egp)} to ${r.student.name}'s wallet`
      : `Remove the ${money(r.amount_egp)} deferred charge from ${r.student.name}'s next installment`;
    if (!window.confirm(`${what} and revoke the ${r.request?.total_hours} extra hours? This cannot be undone.`)) return;
    setBusy(true); setMsg({ ok: '', err: '' });
    try {
      await api.post(`${BASE}/records/${id}/reverse`, { reason });
      setMsg({ ok: e.action === 'REFUND' ? 'Refunded to the student\'s wallet.' : 'Deferred charge cancelled.', err: '' });
      setReason('');
      await reload();
      onChanged();
    } catch (err) {
      setMsg({ ok: '', err: errorMessage(err) });
    } finally { setBusy(false); }
  };

  return (
    <Card title="Financial record" actions={<Button variant="ghost" onClick={onClose}>Close</Button>}>
      {loading && !r && <Loading />}
      <ErrorText>{error}</ErrorText>
      {r && (
        <>
          <OkText>{msg.ok}</OkText>
          <div className="grid gap-6 lg:grid-cols-2">
            <Details rows={[
              ['Student', `${r.student.name} (${r.student.student_id})`],
              ['Request', r.request_number ?? r.request_id],
              ['Requesting advisor', r.request?.advisor],
              ['Amount', money(r.amount_egp)],
              ['Settlement option', r.settlement_option_label],
              r.payment_method_label && ['Payment method', r.payment_method_label],
              r.transaction_reference && ['Transaction reference', <span className="font-mono">{r.transaction_reference}</span>],
              r.deferred_charge_reference && ['Deferred-charge reference', <span className="font-mono">{r.deferred_charge_reference}</span>],
              r.installment && ['Installment', `${r.installment.label}${r.installment.due_date ? ` (due ${fmtDate(r.installment.due_date)})` : ''}`],
              ['Date', fmtDateTime(r.date)],
              ['Status', <FinanceStatus record={r} />],
              r.failure_reason && ['Failure reason', r.failure_reason],
              r.request && ['Request status', r.request.status.toLowerCase().replace(/_/g, ' ')],
              r.request && ['Extra hours active', r.request.extra_hours_active ? 'Yes' : 'No'],
            ]} />
            <div>
              <h3 className="mb-2 text-sm font-semibold text-gray-900">History</h3>
              <ol className="space-y-1 text-sm">
                {r.history.map((h, i) => (
                  <li key={i}><span className="text-gray-500">{fmtDateTime(h.at)}</span> · {h.status_label}{h.by ? ` by ${h.by}` : ''}{h.note ? ` — ${h.note}` : ''}</li>
                ))}
              </ol>
              {r.other_records.length > 0 && (
                <>
                  <h3 className="mb-2 mt-4 text-sm font-semibold text-gray-900">Other records for this request</h3>
                  <ul className="space-y-1 text-sm">
                    {r.other_records.map((o) => <li key={o.id}>{fmtDateTime(o.date)} · {o.settlement_option_label} · {o.status_label} <span className="font-mono text-xs text-gray-500">{o.reference}</span></li>)}
                  </ul>
                </>
              )}
            </div>
          </div>
          <ReversalNote reversal={r.reversal} by={r.reversal_by} />
          {r.request && <div className="mt-4"><CourseTable courses={r.request.courses} /></div>}

          <div className="mt-4 border-t border-gray-200 pt-4">
            {r.reversal_request && (
              <Alert tone={r.reversal_requested ? 'warning' : 'info'}>
                {r.reversal_requested_by ?? 'The Advisor'} asked for this request to be cancelled on {fmtDateTime(r.reversal_request.at)}: {r.reversal_request.reason}
              </Alert>
            )}
            {r.eligibility.allowed ? (
              <>
                <h3 className="mb-1 text-sm font-semibold text-gray-900">{r.eligibility.label}</h3>
                <p className="mb-2 text-sm text-gray-500">
                  {r.eligibility.action === 'REFUND'
                    ? 'For a cancelled request: the paid amount goes back to the student\'s wallet. '
                    : 'For a cancelled request: the unpaid charge is removed from the next installment; the wallet is not credited. '}
                  The extra hours and any schedule additions that are not processed yet are revoked.
                </p>
                <ErrorText>{msg.err}</ErrorText>
                <textarea className={`${inputClass} w-full`} rows={2} maxLength={500} placeholder="Reason (required)"
                  aria-label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
                <div className="mt-2">
                  <Button variant="blue" disabled={busy || reason.trim().length < 3} onClick={submit}>{busy ? 'Working…' : r.eligibility.label}</Button>
                </div>
              </>
            ) : <Muted>No refund or cancellation is possible: {r.eligibility.reason}</Muted>}
          </div>
        </>
      )}
    </Card>
  );
}

export function FinancialRecordsPage() {
  const [filters, setFilters] = useState(EMPTY);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [query] = useSearchParams();
  const [openId, setOpenId] = useState(() => query.get('open')); // ?open=<id>: a link from the Pending work dashboard
  const options = useApi(`${BASE}/records/options`);
  const active = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
  const list = useApi(`${BASE}/records`, { ...active, page, limit: PAGE_SIZE });

  const set = (k) => (e) => { setFilters((f) => ({ ...f, [k]: e.target.value })); setPage(1); };
  const exportHref = `/api${BASE}/records/export?${new URLSearchParams(active)}`;
  const d = list.data;

  return (
    <Page title="Extra-hours financial records"
      subtitle="Payments, failed attempts and deferred charges for extra credit hours. Select a record to open it."
      actions={<a className="rounded border border-gray-300 bg-white px-3.5 py-2 text-sm font-medium text-gray-800 hover:bg-gray-100" href={exportHref} download>Export CSV</a>}>
      <Card>
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); setFilters((f) => ({ ...f, q: search.trim() })); setPage(1); }}>
          <input className={`${inputClass} min-w-64 flex-1`} value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="Student ID, request ID, transaction or deferred-charge reference" aria-label="Search" />
          <Button type="submit">Search</Button>
          <label className="text-xs text-gray-500">From<br /><input type="date" className={inputClass} value={filters.from} onChange={set('from')} /></label>
          <label className="text-xs text-gray-500">To<br /><input type="date" className={inputClass} value={filters.to} onChange={set('to')} /></label>
          <select className={inputClass} value={filters.settlementOption} onChange={set('settlementOption')} aria-label="Settlement option">
            <option value="">Settlement option: all</option>
            {options.data?.settlementOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <select className={inputClass} value={filters.status} onChange={set('status')} aria-label="Status">
            <option value="">Status: all</option>
            {options.data?.statuses.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <label className="flex items-center gap-2 self-center text-sm text-gray-700">
            <input type="checkbox" checked={filters.reversalRequested === 'true'}
              onChange={(e) => { setFilters((f) => ({ ...f, reversalRequested: e.target.checked ? 'true' : '' })); setPage(1); }} />
            Cancellation requested
          </label>
          {Object.keys(active).length > 0 && (
            <Button type="button" variant="ghost" onClick={() => { setFilters(EMPTY); setSearch(''); setPage(1); }}>Clear</Button>
          )}
        </form>
      </Card>

      {openId && <RecordDetails id={openId} onClose={() => setOpenId(null)} onChanged={list.reload} />}

      <Card>
        <ErrorText>{list.error}</ErrorText>
        {list.loading && !d && <Loading />}
        {d && (
          <>
            {Object.keys(d.totals).length > 0 && (
              <div className="mb-3 flex flex-wrap gap-2 text-xs">
                {Object.entries(d.totals).map(([status, t]) => (
                  <Badge key={status} tone={STATUS_TONE[status]}>{options.data?.statuses.find((s) => s.value === status)?.label ?? status}: {t.count} · {money(t.amount_egp)}</Badge>
                ))}
              </div>
            )}
            <Table rowKey={(r) => r.id} rows={d.records} selectedKey={openId} onRowClick={(r) => setOpenId(r.id)}
              empty="No financial records match." columns={[
                { key: 'student', label: 'Student', render: (r) => <>{r.student.name}<div className="font-mono text-xs text-gray-500">{r.student.student_id}</div></> },
                { key: 'request', label: 'Request', className: 'whitespace-nowrap', render: (r) => r.request_number ?? r.request_id.slice(0, 8) },
                { key: 'amount', label: 'Amount', className: 'whitespace-nowrap text-right', render: (r) => money(r.amount_egp) },
                { key: 'option', label: 'Settlement', render: (r) => <>{r.settlement_option_label}<div className="text-xs text-gray-500">{r.payment_method_label ?? r.installment?.label}</div></> },
                { key: 'reference', label: 'Transaction / deferred-charge ref.', className: 'font-mono text-xs', render: (r) => r.reference ?? '—' },
                { key: 'date', label: 'Date', className: 'whitespace-nowrap', render: (r) => fmtDateTime(r.date) },
                { key: 'status', label: 'Status', render: (r) => (
                  <>
                    <FinanceStatus record={r} />
                    {r.reversal_requested && <div className="mt-1"><Badge tone="red">Cancellation requested</Badge></div>}
                  </>
                ) },
              ]} />
            <Pager page={d.page} totalPages={d.totalPages} total={d.total} onPage={setPage} />
          </>
        )}
      </Card>
    </Page>
  );
}
