// Person 7 (Sprint 2): the Coordinator's review of graduation plans.
//   CoordinatorPlansPage   Req 110 view submitted plans + statuses, 111 filter (status, Advisor, submission date),
//                          112 search (student ID, Advisor name or GUC email), 113 accept / reject with a note
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import api, { errorMessage } from '../api/api';
import {
  Alert, Button, Card, Details, ErrorText, Loading, OkText, Page, Pager, Table, fmtDate, fmtDateTime, inputClass, titleCase, useApi,
} from '../ui';
import { FilterChips } from './GraduationPages';
import { PlanStatus, PlanTerms } from './GraduationPlanPages';

const STATUS_FILTERS = [{ value: '', label: 'All submitted' }, { value: 'SUBMITTED', label: 'Awaiting decision' }, { value: 'ACCEPTED', label: 'Accepted' }];
const EMPTY = { status: 'SUBMITTED', advisorId: '', from: '', to: '' };

/** A read-only plan with its history (shared by the Coordinator and, later, the student). */
export function PlanReadOnly({ plan }) {
  const v = plan.validation;
  return (
    <>
      {v ? <PlanTerms validation={v} /> : <ErrorText>{plan.validationError}</ErrorText>}
      {v?.exitExamCourse && (
        <p className="mt-3 text-sm text-gray-700">
          <span className="font-medium">{v.exitExamCourse}</span> is represented by an approved exit exam
          {plan.exitExam ? ` (${plan.exitExam.requestNumber})` : ''} and is not placed in a term.
        </p>
      )}
    </>
  );
}

function PlanHistory({ history }) {
  return (
    <ol className="space-y-1.5 text-sm">
      {history.map((h, i) => (
        <li key={`${h.action}${h.at}${i}`} className="border-l-2 border-gray-200 pl-3">
          <span className="font-medium text-gray-900">{titleCase(h.action)}</span>
          <span className="text-gray-500"> · {fmtDateTime(h.at)}</span>
          {h.note && <div className="text-xs text-gray-600">{h.note}</div>}
        </li>
      ))}
    </ol>
  );
}

/** Req 113: one submitted plan with the accept / reject form. */
function PlanReview({ id, onClose, onDecided }) {
  const { data, error, loading, reload } = useApi(`/graduation-plans/${id}`);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [result, setResult] = useState({ ok: '', error: '' });
  const plan = data?.plan;

  const decide = async (decision) => {
    setBusy(decision);
    setResult({ ok: '', error: '' });
    try {
      await api.post(`/graduation-plans/${id}/decision`, { decision, note });
      setResult({
        ok: decision === 'ACCEPT'
          ? 'The plan was accepted. The student can now see it, and the Advisor was notified.'
          : 'The plan was rejected and returned to its Advisor as a private draft with your note.',
        error: '',
      });
      setNote('');
      onDecided();
      if (decision === 'ACCEPT') reload();
    } catch (err) {
      setResult({ ok: '', error: errorMessage(err) });
    } finally {
      setBusy('');
    }
  };

  if (result.ok && !plan) return <Card actions={<Button variant="ghost" onClick={onClose}>Close</Button>}><OkText>{result.ok}</OkText></Card>;
  return (
    <Card title={plan ? `Graduation plan · ${plan.student.fullName} (${plan.student.studentId})` : 'Graduation plan'}
      actions={<Button variant="ghost" onClick={onClose}>Close</Button>}>
      {loading && !data && <Loading />}
      {!result.ok && <ErrorText>{error}</ErrorText>}
      <OkText>{result.ok}</OkText>
      <ErrorText>{result.error}</ErrorText>
      {plan && (
        <>
          <div className="mb-4 grid gap-4 lg:grid-cols-2">
            <Details rows={[
              ['Status', <PlanStatus key="s" plan={plan} />],
              ['Student', `${plan.student.major} · semester ${plan.student.currentSemester} · ${plan.student.academicStanding}`],
              ['Advisor', plan.advisor ? `${plan.advisor.fullName} (${plan.advisor.email})` : '—'],
              ['Submitted', fmtDateTime(plan.submittedAt)],
              plan.decision && ['Decision', `${titleCase(plan.decision.result)} on ${fmtDateTime(plan.decision.at)}${plan.decision.byName ? ` by ${plan.decision.byName}` : ''}`],
              plan.decision && ['Response note', plan.decision.note],
            ]} />
            <div>
              <h3 className="mb-2 text-sm font-semibold text-gray-700">History</h3>
              <PlanHistory history={plan.history} />
            </div>
          </div>
          {plan.validation && !plan.validation.canSubmit && (
            <Alert tone="warning">The student's academic record changed since submission: {plan.validation.issues[0]?.message}</Alert>
          )}
          <PlanReadOnly plan={plan} />
          {plan.status === 'SUBMITTED' && (
            <div className="mt-5 border-t border-gray-100 pt-4">
              <h3 className="text-sm font-semibold text-gray-900">Your decision</h3>
              <p className="mb-2 text-sm text-gray-600">Accept if the student can complete the remaining graduation requirements within one year. Rejecting returns the plan to {plan.advisor?.fullName ?? 'its Advisor'} as a private draft to correct and resubmit.</p>
              <label className="block max-w-2xl">
                <span className="mb-1 block text-xs font-medium text-gray-600">Response note (required)</span>
                <textarea className={`${inputClass} w-full`} rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g., Accepted: the plan completes all remaining courses by Winter 2027/2028." />
              </label>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button disabled={Boolean(busy) || !note.trim()} onClick={() => decide('ACCEPT')}>{busy === 'ACCEPT' ? 'Accepting…' : 'Accept plan'}</Button>
                <Button variant="secondary" disabled={Boolean(busy) || !note.trim()} onClick={() => decide('REJECT')}>{busy === 'REJECT' ? 'Rejecting…' : 'Reject and return'}</Button>
              </div>
            </div>
          )}
        </>
      )}
    </Card>
  );
}

/** Req 110-113 for the Coordinator. */
export function CoordinatorPlansPage() {
  const [filters, setFilters] = useState(EMPTY);
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [query] = useSearchParams();
  const [open, setOpen] = useState(() => query.get('open')); // ?open=<id>: a link from the Pending work dashboard
  const options = useApi('/graduation-plans/options');
  const params = { ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)), q: q || undefined, page, limit: 20 };
  const list = useApi('/graduation-plans', params);
  const set = (k) => (v) => { setFilters((f) => ({ ...f, [k]: v })); setPage(1); };
  const changed = filters.advisorId || filters.from || filters.to || filters.status !== EMPTY.status || q;

  return (
    <Page title="Graduation plans" subtitle="Plans submitted by Advisors. Accept a plan when the student can complete their remaining requirements within one year. Drafts stay private to their Advisor.">
      <Card>
        <form className="mb-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); setQ(search.trim()); setPage(1); }}>
          <input className={`${inputClass} min-w-[260px] flex-1`} value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by student ID, or the Advisor's name or GUC email" aria-label="Search graduation plans" />
          <Button type="submit">Search</Button>
        </form>
        <div className="flex flex-wrap items-center gap-3">
          <FilterChips label="Status" options={STATUS_FILTERS.map((o) => (o.value === 'SUBMITTED' && list.data ? { ...o, label: `Awaiting decision (${list.data.awaiting})` } : o))}
            value={filters.status} onChange={set('status')} />
          <select className={inputClass} value={filters.advisorId} onChange={(e) => set('advisorId')(e.target.value)} aria-label="Advisor">
            <option value="">Advisor: all</option>
            {options.data?.advisors.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
          </select>
          <label className="flex items-center gap-1.5 text-xs text-gray-600">Submitted from
            <input type="date" className={inputClass} value={filters.from} max={filters.to || undefined} onChange={(e) => set('from')(e.target.value)} />
          </label>
          <label className="flex items-center gap-1.5 text-xs text-gray-600">to
            <input type="date" className={inputClass} value={filters.to} min={filters.from || undefined} onChange={(e) => set('to')(e.target.value)} />
          </label>
          <Button variant="ghost" disabled={!changed} onClick={() => { setFilters(EMPTY); setSearch(''); setQ(''); setPage(1); }}>Reset</Button>
        </div>
      </Card>

      {open && <PlanReview key={open} id={open} onClose={() => setOpen(null)} onDecided={list.reload} />}

      <Card>
        <ErrorText>{list.error}</ErrorText>
        {list.loading && !list.data ? <Loading /> : list.data && (
          <>
            <Table rowKey={(p) => p.id} rows={list.data.plans} selectedKey={open}
              onRowClick={(p) => { setOpen(p.id); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
              empty={filters.status === 'SUBMITTED' && !q && !filters.advisorId && !filters.from && !filters.to
                ? 'No graduation plans are waiting for your decision.' : 'No submitted plans match your search or filters.'}
              columns={[
                { key: 'student', label: 'Student', render: (p) => <>{p.student.fullName}<div className="text-xs text-gray-500">{p.student.studentId} · {p.student.major} · sem {p.student.currentSemester}</div></> },
                { key: 'advisor', label: 'Advisor', render: (p) => <>{p.advisor.fullName}<div className="text-xs text-gray-500">{p.advisor.email}</div></> },
                { key: 'status', label: 'Status', render: (p) => <PlanStatus plan={p} /> },
                { key: 'courses', label: 'Courses', className: 'text-xs text-gray-600', render: (p) => `${p.assignedCourses} placed${p.usesExitExam ? ' + exit exam' : ''}` },
                { key: 'submittedAt', label: 'Submitted', className: 'whitespace-nowrap text-xs text-gray-600', render: (p) => fmtDate(p.submittedAt) },
                { key: 'open', label: '', render: (p) => <span className="text-xs font-medium text-primary-700">{p.status === 'SUBMITTED' ? 'Review' : 'View'}</span> },
              ]} />
            <Pager page={list.data.page} totalPages={list.data.totalPages} total={list.data.total} onPage={setPage} />
          </>
        )}
      </Card>
    </Page>
  );
}
