// Person 7 (Sprint 2): graduation plans.
//   PlanEditor                 Advisor   Req 103-107   assign every remaining course to the next Winter, Spring or Summer
//   AdvisorGraduationPlansPage Advisor   Req 106       my plans (drafts are private) + start a plan for a student
//   PlanTerms                  shared    read-only view of a plan's terms
import { useEffect, useMemo, useRef, useState } from 'react';
import api, { errorMessage } from '../api/api';
import {
  Alert, Badge, Button, Card, ErrorText, Loading, Muted, OkText, Page, Table, fmtDate, fmtDateTime, inputClass, useApi,
} from '../ui';
import { FilterChips } from './GraduationPages';

export const PLAN_TONE = { DRAFT: 'amber', SUBMITTED: 'blue', ACCEPTED: 'green' };
export const PlanStatus = ({ plan }) => <Badge tone={plan.decision?.result === 'REJECTED' && plan.status === 'DRAFT' ? 'red' : PLAN_TONE[plan.status]}>{plan.statusLabel}</Badge>;
const SEASON_WORD = { WINTER: 'Winter', SPRING: 'Spring', SUMMER: 'Summer', BOTH: 'Winter & Spring' };
const offeredIn = (course, term) => {
  const s = course.offeringSeason || 'BOTH';
  return s === 'BOTH' ? term.season !== 'SUMMER' : s === term.season;
};

/** Hours used against the term's limit, as a small bar. */
function HoursMeter({ hours, limit }) {
  const over = hours > limit;
  const pct = Math.min(100, limit ? (hours / limit) * 100 : 0);
  return (
    <div>
      <div className="flex justify-between text-xs">
        <span className={over ? 'font-medium text-error-text' : 'text-gray-600'}>{hours} of {limit} credit hours</span>
        {over && <span className="font-medium text-error-text">over by {hours - limit}</span>}
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-gray-100" aria-hidden="true">
        <div className={`h-full rounded-full ${over ? 'bg-error-icon' : 'bg-primary-600'}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** The three plan terms with their courses (read-only). `validation` comes from the API. */
export function PlanTerms({ validation, issuesByCourse = new Map() }) {
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {validation.terms.map((t) => (
        <section key={t.key} className="rounded-lg border border-gray-200 bg-white p-4">
          <h3 className="text-[15px] font-semibold text-gray-900">{t.label}</h3>
          <p className="mb-2 text-xs text-gray-500">Semester {t.semester}{t.approvedExtra ? ` · includes ${t.approvedExtra} approved extra hours` : ''}{t.publishedOfferings ? ' · published offerings' : ''}</p>
          <HoursMeter hours={t.hours} limit={t.limit} />
          {t.courses.length === 0 ? <p className="mt-3 text-sm text-gray-500">No courses in this term.</p> : (
            <ul className="mt-3 divide-y divide-gray-100 text-sm">
              {t.courses.map((c) => (
                <li key={c.courseCode} className="flex items-start justify-between gap-2 py-1.5">
                  <span className="min-w-0">
                    <span className="font-medium text-gray-900">{c.courseCode}</span>
                    <span className="block truncate text-xs text-gray-500">{c.courseName}</span>
                    {issuesByCourse.get(c.courseCode)?.map((m) => <span key={m} className="block text-xs text-error-text">{m}</span>)}
                  </span>
                  <span className="shrink-0 text-xs text-gray-600">{c.creditHours} h</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}

/** Issues the plan still has. Unassigned courses are listed separately: they are fine in a draft. */
function PlanIssues({ validation }) {
  const blocking = validation.issues.filter((i) => i.type !== 'UNASSIGNED');
  const unassigned = validation.issues.filter((i) => i.type === 'UNASSIGNED');
  if (!blocking.length && !unassigned.length) {
    return <Alert tone="success">Every remaining course is placed and every rule is met. The plan is ready to submit.</Alert>;
  }
  return (
    <>
      {blocking.length > 0 && (
        <Alert tone="error">
          <p className="font-medium">Fix {blocking.length === 1 ? 'this problem' : `these ${blocking.length} problems`} before submitting:</p>
          <ul className="mt-1 list-disc pl-5">{blocking.map((i) => <li key={`${i.type}${i.courseCode}${i.termKey}${i.message}`}>{i.message}</li>)}</ul>
        </Alert>
      )}
      {unassigned.length > 0 && (
        <Alert tone="info">
          <p className="font-medium">{unassigned.length} course{unassigned.length === 1 ? ' is' : 's are'} not placed yet. You can save the plan as a draft and finish later.</p>
          <ul className="mt-1 list-disc pl-5">{unassigned.map((i) => <li key={i.courseCode}>{i.message}</li>)}</ul>
        </Alert>
      )}
    </>
  );
}

/**
 * Req 103-107: build a graduation plan for one advising student, save it as a private draft, update it, delete it
 * or submit it. A submitted or accepted plan is shown read-only.
 */
export function PlanEditor({ studentRef, onBack }) {
  const ctx = useApi(`/graduation-plans/student/${studentRef}`);
  const [assignments, setAssignments] = useState({});
  const [validation, setValidation] = useState(null);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState({ ok: '', error: '' });
  const [dirty, setDirty] = useState(false);
  const timer = useRef(null);

  const plan = ctx.data?.plan ?? null;
  const editable = !plan || plan.status === 'DRAFT';

  // Start from the saved plan (or empty) whenever the page data loads.
  useEffect(() => {
    if (!ctx.data) return;
    setAssignments(ctx.data.plan?.assignments ?? {});
    setValidation(ctx.data.plan?.validation ?? ctx.data.validation);
    setDirty(false);
  }, [ctx.data]);

  // Re-check the rules on the server a moment after each change.
  const assign = (code, key) => {
    const next = { ...assignments };
    if (key) next[code] = key; else delete next[code];
    setAssignments(next);
    setDirty(true);
    setResult({ ok: '', error: '' });
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      setChecking(true);
      try {
        const { data } = await api.post(`/graduation-plans/student/${studentRef}/preview`, { assignments: next });
        setValidation(data.validation);
      } catch (err) {
        setResult({ ok: '', error: errorMessage(err) });
      } finally {
        setChecking(false);
      }
    }, 250);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  const issuesByCourse = useMemo(() => {
    const m = new Map();
    for (const i of validation?.issues ?? []) {
      if (!i.courseCode || i.type === 'UNASSIGNED') continue;
      m.set(i.courseCode, [...(m.get(i.courseCode) ?? []), i.message]);
    }
    return m;
  }, [validation]);

  const [confirmDelete, setConfirmDelete] = useState(false);

  /** Runs one save-type request; `okText` is shown on success. */
  const run = async (kind, request, okText, after) => {
    setSaving(kind);
    setResult({ ok: '', error: '' });
    try {
      const res = await request();
      setResult({ ok: okText, error: '' });
      if (after) after(res); else ctx.reload();
    } catch (err) {
      const v = err?.response?.data?.validation;
      if (v) setValidation(v);
      setResult({ ok: '', error: errorMessage(err) });
    } finally {
      setSaving('');
    }
  };
  const createDraft = () => run('create', () => api.post(`/graduation-plans/student/${studentRef}`, { assignments }),
    'The plan was saved as a private draft. Only you can see it until you submit it.');
  // Req 104
  const saveChanges = () => run('save', () => api.put(`/graduation-plans/${plan.id}`, { assignments }), 'Your changes to the draft were saved.');
  // Req 107 (the latest changes are saved with the submission)
  const submit = () => run('submit', () => api.post(`/graduation-plans/${plan.id}/submit`, { assignments }),
    'The plan was submitted. It is now read-only while the Coordinator reviews it.');
  // Req 105
  const deleteDraft = () => run('delete', () => api.delete(`/graduation-plans/${plan.id}`), 'The draft was deleted.',
    () => { setConfirmDelete(false); if (onBack) onBack(); else ctx.reload(); });

  if (ctx.loading && !ctx.data) return <Card><Loading /></Card>;
  if (ctx.error) return <Card actions={onBack && <Button variant="ghost" onClick={onBack}>Back</Button>}><ErrorText>{ctx.error}</ErrorText></Card>;
  if (!ctx.data || !validation) return null;
  const { student, exitExam, otherPlan, remaining } = ctx.data;
  const termsBySeasonOrder = validation.terms;

  return (
    <>
      <Card title={`Graduation plan · ${student.fullName} (${student.studentId})`}
        actions={onBack && <Button variant="ghost" onClick={onBack}>← Back to my plans</Button>}>
        <div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-1 text-sm text-gray-600">
          <span>{student.major} · semester {student.currentSemester}</span>
          <span>{student.academicStanding}</span>
          <span>GPA {ctx.data.gpa ?? '—'} · {ctx.data.completedHours} completed hours</span>
          <span>{remaining.length} remaining course{remaining.length === 1 ? '' : 's'}</span>
          {plan && <span className="flex items-center gap-2"><PlanStatus plan={plan} /> saved {fmtDateTime(plan.updatedAt)}</span>}
        </div>
        {plan?.decision?.result === 'REJECTED' && plan.status === 'DRAFT' && (
          <Alert tone="warning">The Coordinator returned this plan on {fmtDateTime(plan.decision.at)}: “{plan.decision.note}” Correct it and submit it again.</Alert>
        )}
        {otherPlan && (
          <Alert tone="warning">
            {otherPlan.status === 'ACCEPTED'
              ? `${otherPlan.advisorName ?? 'Another Advisor'}'s graduation plan for this student has already been accepted, so another plan cannot be submitted.`
              : `${otherPlan.advisorName ?? 'Another Advisor'} has already submitted a graduation plan for this student, so another plan cannot be submitted unless the Coordinator rejects it.`}
          </Alert>
        )}
        {exitExam?.status === 'APPROVED' && (
          <Alert tone="success">Exit exam {exitExam.requestNumber} is approved for {exitExam.courseCode}: you can leave that course unassigned.</Alert>
        )}
        {exitExam?.status === 'PENDING' && (
          <Alert tone="warning">Exit exam {exitExam.requestNumber} for {exitExam.courseCode} is still waiting for the Coordinator. Until it is approved, the course must be placed in a term.</Alert>
        )}
        <OkText>{result.ok}</OkText>
        <ErrorText>{result.error}</ErrorText>
        {remaining.length === 0 ? <Muted>This student has no remaining courses.</Muted> : (
          <>
            <h3 className="mb-2 mt-1 text-sm font-semibold text-gray-900">Remaining courses</h3>
            <Table rowKey={(c) => c.courseCode} rows={remaining} columns={[
              { key: 'course', label: 'Course', render: (c) => (
                <>
                  <span className="font-medium text-gray-900">{c.courseCode}</span>{' '}
                  {c.reason === 'FAILED' && <Badge tone="red">Failed</Badge>}{c.reason === 'UNATTENDED' && <Badge tone="amber">Unattended</Badge>}
                  <div className="text-xs text-gray-500">{c.courseName}</div>
                </>
              ) },
              { key: 'creditHours', label: 'Hours', className: 'text-right' },
              { key: 'offeringSeason', label: 'Offered', className: 'whitespace-nowrap text-xs', render: (c) => SEASON_WORD[c.offeringSeason || 'BOTH'] },
              { key: 'prerequisites', label: 'Prerequisites', className: 'text-xs text-gray-600', render: (c) => c.prerequisites.join(', ') || '—' },
              { key: 'term', label: 'Term', render: (c) => (
                validation.exitExamCourse === c.courseCode && !assignments[c.courseCode] && !editable
                  ? <Badge tone="green">Exit exam</Badge>
                  : (
                    <select className={`${inputClass} min-w-[170px]`} disabled={!editable} value={assignments[c.courseCode] ?? ''}
                      aria-label={`Term for ${c.courseCode}`} onChange={(e) => assign(c.courseCode, e.target.value)}>
                      <option value="">{exitExam?.status === 'APPROVED' && exitExam.courseCode === c.courseCode ? 'Exit exam (not placed)' : 'Not assigned'}</option>
                      {termsBySeasonOrder.map((t) => (
                        <option key={t.key} value={t.key}>{t.label}{!t.publishedOfferings && !offeredIn(c, t) ? ' (not offered)' : ''}</option>
                      ))}
                    </select>
                  )
              ) },
            ]} />
          </>
        )}
      </Card>

      <Card title="Plan by term" actions={checking && <span className="text-xs text-gray-500">Checking…</span>}>
        <PlanTerms validation={validation} issuesByCourse={issuesByCourse} />
        <div className="mt-4"><PlanIssues validation={validation} /></div>
        {!editable && plan && (
          <Alert tone="info">
            {plan.status === 'SUBMITTED'
              ? `Submitted on ${fmtDateTime(plan.submittedAt)}. The plan is read-only while it waits for the Coordinator's decision.`
              : `Accepted by ${plan.decision?.byName ?? 'the Coordinator'} on ${fmtDateTime(plan.decision?.at)}${plan.decision?.note ? `: “${plan.decision.note}”` : '.'}`}
          </Alert>
        )}
        {editable && (
          <div className="mt-2 border-t border-gray-100 pt-4">
            {confirmDelete ? (
              <div role="alertdialog" aria-label="Delete this draft?" className="flex flex-wrap items-center gap-2 rounded border border-error-border bg-error-bg px-3 py-2 text-sm text-error-text">
                <span className="mr-2">Delete this draft? This cannot be undone.</span>
                <Button variant="secondary" onClick={() => setConfirmDelete(false)}>Keep draft</Button>
                <Button variant="danger" onClick={deleteDraft} disabled={Boolean(saving)}>{saving === 'delete' ? 'Deleting…' : 'Delete draft'}</Button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                {!plan && <Button onClick={createDraft} disabled={Boolean(saving) || checking}>{saving === 'create' ? 'Saving…' : 'Save as draft'}</Button>}
                {plan && (
                  <>
                    <Button onClick={submit} disabled={Boolean(saving) || checking || !validation.canSubmit}
                      title={validation.canSubmit ? undefined : 'Place every remaining course and fix the problems above first.'}>
                      {saving === 'submit' ? 'Submitting…' : 'Submit plan'}
                    </Button>
                    <Button variant="secondary" onClick={saveChanges} disabled={Boolean(saving) || checking || !dirty}>{saving === 'save' ? 'Saving…' : 'Save changes'}</Button>
                    <Button variant="tertiary" className="text-error-text" onClick={() => setConfirmDelete(true)} disabled={Boolean(saving)}>Delete draft</Button>
                  </>
                )}
                <span className="text-xs text-gray-500">
                  {plan && !validation.canSubmit ? 'Submitting needs every course placed and no problems. ' : ''}
                  Drafts are private: the Coordinator, the student and other Advisors cannot see them.
                </span>
              </div>
            )}
          </div>
        )}
      </Card>
    </>
  );
}

/** Pick an advising student to start a plan for (search uses the Advisor student directory, Req 51). */
function StudentPicker({ onPick, onCancel }) {
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const list = useApi(q ? '/advisor/students' : null, { search: q, limit: 10 });
  return (
    <Card title="New graduation plan" actions={<Button variant="ghost" onClick={onCancel}>Cancel</Button>}>
      <p className="mb-3 text-sm text-gray-600">Find the advising student. Graduation plans are meant for students who can finish within one year.</p>
      <form className="mb-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); setQ(search.trim()); }}>
        <input autoFocus className={`${inputClass} min-w-[260px] flex-1`} value={search} onChange={(e) => setSearch(e.target.value)}
          placeholder="Student ID (e.g., 51-1009), name or GUC email" aria-label="Find an advising student" />
        <Button type="submit" disabled={!search.trim()}>Find</Button>
      </form>
      <ErrorText>{list.error}</ErrorText>
      {list.loading && <Loading />}
      {list.data && (
        <Table rowKey={(s) => s.id} rows={list.data.students} onRowClick={(s) => onPick(s.id)} empty="No advising student matches your search."
          columns={[
            { key: 'studentId', label: 'ID', className: 'font-mono whitespace-nowrap' },
            { key: 'fullName', label: 'Name' },
            { key: 'major', label: 'Major', render: (s) => `${s.major} · sem ${s.currentSemester}` },
            { key: 'assignedAdvisor', label: 'Advisor', render: (s) => s.assignedAdvisor?.fullName ?? '—' },
            { key: 'go', label: '', render: () => <span className="text-xs font-medium text-primary-700">Plan</span> },
          ]} />
      )}
    </Card>
  );
}

const MY_FILTERS = [{ value: '', label: 'All' }, { value: 'DRAFT', label: 'Drafts' }, { value: 'SUBMITTED', label: 'Submitted' }, { value: 'ACCEPTED', label: 'Accepted' }];

/** Req 106: the Advisor's plans. Drafts are private to the Advisor. */
export function AdvisorGraduationPlansPage() {
  const [status, setStatus] = useState('');
  const [view, setView] = useState({ mode: 'list' }); // list | pick | edit (studentRef)
  const list = useApi('/graduation-plans/mine', { status });
  const back = () => { setView({ mode: 'list' }); list.reload(); };

  if (view.mode === 'edit') {
    return (
      <Page title="Graduation plans" subtitle="Assign every remaining course to the next Winter, Spring or Summer term.">
        <PlanEditor studentRef={view.studentRef} onBack={back} />
      </Page>
    );
  }

  return (
    <Page title="Graduation plans" subtitle="Plan how each advising student completes their remaining courses within one year. Drafts are visible only to you."
      actions={view.mode === 'list' && <Button onClick={() => setView({ mode: 'pick' })}>New plan</Button>}>
      {view.mode === 'pick' && <StudentPicker onPick={(id) => setView({ mode: 'edit', studentRef: id })} onCancel={() => setView({ mode: 'list' })} />}
      <Card>
        <div className="mb-3"><FilterChips label="Status" options={MY_FILTERS} value={status} onChange={setStatus} /></div>
        <ErrorText>{list.error}</ErrorText>
        {list.loading && !list.data ? <Loading /> : list.data && (
          <Table rowKey={(p) => p.id} rows={list.data.plans} onRowClick={(p) => setView({ mode: 'edit', studentRef: p.student.id })}
            empty={status ? 'No plans with this status.' : 'You have no graduation plans yet. Choose “New plan” to start one.'}
            columns={[
              { key: 'student', label: 'Student', render: (p) => <>{p.student.fullName}<div className="text-xs text-gray-500">{p.student.studentId} · {p.student.major} · sem {p.student.currentSemester}</div></> },
              { key: 'status', label: 'Status', render: (p) => <PlanStatus plan={p} /> },
              { key: 'terms', label: 'Courses per term', className: 'text-xs text-gray-600', render: (p) => p.terms.map((t) => `${t.label}: ${t.courses}`).join(' · ') },
              { key: 'updatedAt', label: 'Last saved', className: 'whitespace-nowrap text-xs text-gray-600', render: (p) => fmtDateTime(p.updatedAt) },
              { key: 'submittedAt', label: 'Submitted', className: 'whitespace-nowrap text-xs text-gray-600', render: (p) => fmtDate(p.submittedAt) },
              { key: 'open', label: '', render: (p) => <span className="text-xs font-medium text-primary-700">{p.status === 'DRAFT' ? 'Edit' : 'View'}</span> },
            ]} />
        )}
      </Card>
    </Page>
  );
}
