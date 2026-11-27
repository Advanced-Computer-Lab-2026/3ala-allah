// Person 3 (Req 59, 60, 63, 64, 70): an advising student's workspace - overview, bachelor project, mandatory courses, eligible courses.
// Routes (see App.jsx): /advising-workspace (lookup) and /advising-workspace/:studentId.
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import api, { errorMessage } from '../api/api';
import { Alert, Badge, Button, Card, Details, Page, Table, Tabs, inputClass, titleCase, useApi } from '../ui';

const SEASONS = ['WINTER', 'SPRING', 'SUMMER'];
const REASONS = [
  ['MAKEUP_ELIGIBILITY', 'Incorrect designation: first/second makeup still available'],
  ['DEFERRAL_OVER_157_HOURS', 'Deferral: more than 157 completed hours'],
  ['DEFERRAL_RESTRICTED_PAIR', 'Deferral: restricted CS/Math/Physics pair in the same term'],
];
const STATUS_TONE = { Pending: 'amber', Approved: 'green', Rejected: 'red' };
const defaultYear = () => { const d = new Date(); const y = d.getMonth() >= 7 ? d.getFullYear() : d.getFullYear() - 1; return `${y}-${y + 1}`; };
const Label = ({ text, children }) => <label className="flex flex-col gap-1 text-sm font-medium text-gray-800">{text}{children}</label>;
const errorsOf = (err) => err?.response?.data?.errors;
const Problem = ({ err }) => (err ? (
  <Alert tone="error">{errorMessage(err)}{errorsOf(err)?.length > 1 && <ul className="mt-1 list-disc pl-5">{errorsOf(err).map((e) => <li key={e}>{e}</li>)}</ul>}</Alert>
) : null);

/* ---------- lookup page ---------- */
export function AdvisingWorkspaceHomePage() {
  const nav = useNavigate();
  const [id, setId] = useState('');
  const go = (e) => { e.preventDefault(); if (id.trim()) nav(`/advising-workspace/${encodeURIComponent(id.trim())}`); };
  // Advisors read the advising-student directory (Req 50); Coordinators and Administrators the student list (Req 6).
  const me = useApi('/users/profile');
  const advisor = me.data?.role === 'ADVISOR';
  const list = useApi(me.data ? (advisor ? '/advisor/students' : '/students') : null,
    advisor ? { limit: 100 } : { studentType: 'ADVISING', limit: 100 });
  const students = list.data?.students ?? [];
  return (
    <Page title="Advising workspace" subtitle="Open an advising student to see the allowance, bachelor project, mandatory and eligible courses.">
      <Card title="Open a student">
        <form onSubmit={go} className="flex flex-wrap items-end gap-3">
          <Label text="Student ID"><input className={`${inputClass} w-56`} value={id} onChange={(e) => setId(e.target.value)} placeholder="e.g. 64-12345" /></Label>
          <Button type="submit" disabled={!id.trim()}>Open</Button>
          <Button type="button" variant="secondary" onClick={() => nav('/removal-requests')}>Removal requests</Button>
        </form>
      </Card>
      <Card title="Advising students">
        {list.error && <Alert tone="error">{list.error}</Alert>}
        {list.loading && !list.data && <p className="text-sm text-gray-500">Loading…</p>}
        {list.data && (
          <Table rowKey={(s) => s.id} rows={students} empty="No advising students yet."
            onRowClick={(s) => nav(`/advising-workspace/${encodeURIComponent(s.studentId)}`)} columns={[
              { key: 'studentId', label: 'ID', className: 'font-mono whitespace-nowrap' },
              { key: 'fullName', label: 'Name' },
              { key: 'major', label: 'Major', render: (s) => `${s.major} · sem ${s.currentSemester}` },
              { key: 'advisor', label: 'Advisor', render: (s) => s.assignedAdvisor?.fullName ?? '—' },
              { key: 'status', label: 'Schedule status', render: (s) => <Badge tone="blue">{s.workflowStatus ?? '—'}</Badge> },
            ]} />
        )}
      </Card>
    </Page>
  );
}

/* ---------- Req 59 ---------- */
function Overview({ studentId }) {
  const { data, error, loading } = useApi(`/advising/students/${encodeURIComponent(studentId)}/summary`);
  if (loading) return <p className="text-sm text-gray-500">Loading…</p>;
  if (error) return <Alert tone="error">{error}</Alert>;
  const { allowance, bachelorProject: bp } = data;
  return (
    <>
      <Card title="Advising reason">
        {data.advisingReasons.length
          ? <div className="flex flex-wrap gap-2">{data.advisingReasons.map((r) => <Badge key={r.code} tone={r.code === 'PROBATION' ? 'red' : 'amber'}>{r.label}</Badge>)}</div>
          : <p className="text-sm text-gray-500">No advising reason recorded for this student.</p>}
      </Card>
      <Card title="Summary">
        <Details rows={[
          ['Credit-hour allowance', allowance.allowed == null ? 'n/a' : `${allowance.allowed} hours${allowance.standard ? ` (standard for semester ${data.currentSemester}: ${allowance.standard})` : ''}`],
          ['Schedule status', <Badge key="s" tone="blue">{data.scheduleStatus}</Badge>],
          ['Bachelor project', bp.eligible ? <Badge key="b" tone="green">Eligible</Badge> : <Badge key="b" tone="red">Not eligible</Badge>],
          !bp.eligible && ['Reason', bp.reason],
          !bp.eligible && bp.missingCourses.length > 0 && ['Missing (semesters 1-6)', bp.missingCourses.join(', ')],
        ]} />
      </Card>
      {allowance.probation && <Alert tone="warning">Probation: this student gets 25% fewer hours (rounded up) and cannot receive extra hours.</Alert>}
    </>
  );
}

/* ---------- Req 60 ---------- */
function Bachelor({ studentId, term }) {
  const { data, error, loading, reload } = useApi(`/advising/students/${encodeURIComponent(studentId)}/bachelor-project`);
  const [season, setSeason] = useState('WINTER');
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const [ok, setOk] = useState('');
  if (loading) return <p className="text-sm text-gray-500">Loading…</p>;
  if (error) return <Alert tone="error">{error}</Alert>;
  const { eligibility, placement, options } = data;
  if (placement) {
    return (
      <Card title="Bachelor project">
        <Alert tone="success">Bachelor project scheduled for <b>{titleCase(placement.season)}</b> {placement.academicYear}.</Alert>
        <p className="mb-2 text-sm font-medium text-gray-800">Accompanying courses</p>
        {placement.courses.length ? <div className="flex flex-wrap gap-2">{placement.courses.map((c) => <Badge key={c.code} tone={c.extraHours ? 'amber' : 'gray'}>{c.code} · {c.category}{c.extraHours ? ' · extra hours' : ''}</Badge>)}</div> : <p className="text-sm text-gray-500">None.</p>}
      </Card>
    );
  }
  if (!eligibility.eligible) return <Alert tone="warning">Not eligible for the bachelor project. {eligibility.reason}</Alert>;
  const toggle = (code) => setPicked((p) => (p.includes(code) ? p.filter((c) => c !== code) : [...p, code]));
  const submit = async () => {
    setBusy(true); setProblem(null); setOk('');
    try {
      const { data: r } = await api.post(`/advising/students/${encodeURIComponent(studentId)}/bachelor-project`, { academicYear: term.academicYear, season, courseCodes: picked });
      setOk(`Bachelor project added to the schedule.${r.note ? ` ${r.note}` : ''}`); setPicked([]); reload();
    } catch (e) { setProblem(e); } finally { setBusy(false); }
  };
  return (
    <Card title="Add bachelor project">
      <Alert tone="info">Up to four accompanying courses: at most two core and two humanities. Humanities (German, Seminar, Introduction to Management, Project Management) are extra hours and follow the extra-hours approval and payment flow.</Alert>
      <div className="mb-4"><Label text="Season"><select className={`${inputClass} w-40`} value={season} onChange={(e) => setSeason(e.target.value)}><option value="WINTER">Winter</option><option value="SPRING">Spring</option></select></Label></div>
      <p className="mb-2 text-sm font-medium text-gray-800">Accompanying courses (optional) · {picked.length}/4 selected</p>
      <div className="mb-4 grid gap-2 sm:grid-cols-2">
        {options.map((c) => (
          <label key={c.code} className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1 h-4 w-4 accent-primary-600" checked={picked.includes(c.code)} onChange={() => toggle(c.code)} />
            <span>{c.code} · {c.name}<br /><span className="text-xs text-gray-500">{c.type === 'huma' ? 'Humanities · extra hours' : 'Core'}</span></span>
          </label>
        ))}
      </div>
      <Problem err={problem} />{ok && <Alert tone="success">{ok}</Alert>}
      <div className="flex gap-2"><Button disabled={busy} onClick={submit}>Add bachelor project</Button><Button variant="tertiary" disabled={!picked.length} onClick={() => setPicked([])}>Clear selection</Button></div>
    </Card>
  );
}

/* ---------- Req 63 + 64 ---------- */
function Mandatory({ studentId, term, canRequestRemoval }) {
  const { data, error, loading, reload } = useApi(`/advising/students/${encodeURIComponent(studentId)}/mandatory-courses`, term);
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const [ok, setOk] = useState('');
  const [removing, setRemoving] = useState(null);
  if (loading) return <p className="text-sm text-gray-500">Loading…</p>;
  if (error) return <Alert tone="error">{error}</Alert>;
  const selected = picked ?? data.selection.selectedCodes;
  const consumed = selected.reduce((s, code) => s + (data.candidates.find((c) => c.code === code)?.creditHours || 0), 0);
  const allowed = data.allowance.allowed;
  const toggle = (code) => setPicked(selected.includes(code) ? selected.filter((c) => c !== code) : [...selected, code]);
  const save = async () => {
    setBusy(true); setProblem(null); setOk('');
    try { await api.put(`/advising/students/${encodeURIComponent(studentId)}/mandatory-courses`, { ...term, courseCodes: selected }); setOk('Mandatory courses saved.'); setPicked(null); reload(); }
    catch (e) { setProblem(e); } finally { setBusy(false); }
  };
  const columns = [
    { key: 'inc', label: 'Include', render: (c) => <input type="checkbox" className="h-4 w-4 accent-primary-600" aria-label={`Include ${c.code}`} checked={selected.includes(c.code)} onChange={() => toggle(c.code)} /> },
    { key: 'code', label: 'Course', render: (c) => <><b>{c.code}</b><div className="text-xs text-gray-500">{c.name}</div></> },
    { key: 'creditHours', label: 'Hours' },
    { key: 'status', label: 'Reason', render: (c) => <Badge tone={c.status === 'failed' ? 'red' : 'amber'}>{c.status}</Badge> },
    { key: 'req', label: 'Removal request', render: (c) => (c.removalRequest ? <Badge tone={STATUS_TONE[c.removalRequest.status]}>{c.removalRequest.status}</Badge> : '—') },
    canRequestRemoval && { key: 'act', label: '', render: (c) => (['Pending', 'Approved'].includes(c.removalRequest?.status) ? null // its status is shown in the column before
      : <Button variant="secondary" onClick={() => setRemoving(c)}>Request removal</Button>) },
  ].filter(Boolean);
  return (
    <>
      <Card title="Hours used by mandatory courses">
        <div className="mb-2 flex justify-between text-sm"><b>{consumed} / {allowed ?? '—'} hours</b><span className="text-gray-500">{allowed != null ? `${Math.max(0, allowed - consumed)} remaining` : ''}</span></div>
        <div className="h-2.5 overflow-hidden rounded-full bg-gray-100" role="progressbar" aria-valuenow={consumed} aria-valuemax={allowed || 0}>
          <div className="h-full bg-primary-600 transition-all" style={{ width: `${allowed ? Math.min(100, Math.round((consumed / allowed) * 100)) : 0}%` }} />
        </div>
        {allowed != null && selected.length > 0 && consumed >= allowed && <div className="mt-3"><Alert tone="warning">Mandatory courses use all allowed hours. No other course can be added without approved extra hours.</Alert></div>}
      </Card>
      <Card title="Mandatory-course candidates" actions={<Button disabled={busy || picked === null} onClick={save}>Save selection</Button>}>
        <p className="mb-3 text-sm text-gray-500">Failed and unattended courses are mandatory unless an approved removal applies.</p>
        <Problem err={problem} />{ok && <Alert tone="success">{ok}</Alert>}
        <Table columns={columns} rows={data.candidates} rowKey={(c) => c.code} empty="No mandatory-course candidates for this student." />
      </Card>
      {removing && <RemovalDialog studentId={studentId} term={term} course={removing} onClose={() => setRemoving(null)} onDone={() => { setRemoving(null); reload(); }} />}
    </>
  );
}

function RemovalDialog({ studentId, term, course, onClose, onDone }) {
  const [reasonType, setReasonType] = useState(REASONS[0][0]);
  const [reasonText, setReasonText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const submit = async () => {
    setBusy(true); setProblem(null);
    try { await api.post('/advising/removal-requests', { studentId, courseCode: course.code, reasonType, reasonText, ...term }); onDone(); }
    catch (e) { setProblem(e); } finally { setBusy(false); }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`Request removal of ${course.code}`} className="w-full max-w-lg rounded-xl bg-white p-6 shadow-elev-4" onClick={(e) => e.stopPropagation()}>
        <h2 className="mb-4 text-lg font-semibold text-gray-900">Request removal of {course.code}</h2>
        <div className="mb-3"><Label text="Case"><select className={inputClass} value={reasonType} onChange={(e) => setReasonType(e.target.value)}>{REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Label></div>
        <div className="mb-3"><Label text="Reason"><textarea className={`${inputClass} min-h-[90px]`} value={reasonText} onChange={(e) => setReasonText(e.target.value)} placeholder="Explain why this course should not be mandatory (min. 10 characters)" /></Label></div>
        <p className="mb-3 text-xs text-gray-500">Students always receive a first makeup. A second makeup is available only when the student has one or two failed courses.</p>
        <Problem err={problem} />
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={busy} onClick={submit}>Submit request</Button></div>
      </div>
    </div>
  );
}

/* ---------- Req 70 ---------- */
function Eligible({ studentId, term }) {
  const { data, error, loading } = useApi(`/advising/students/${encodeURIComponent(studentId)}/eligible-courses`, term);
  if (loading) return <p className="text-sm text-gray-500">Loading…</p>;
  if (error) return <Alert tone="error">{error}</Alert>;
  return (
    <Card title={`Eligible courses · ${titleCase(term.season)} ${term.academicYear}`}>
      <p className="mb-3 text-sm text-gray-500">Excludes completed courses, unmet prerequisites, mandatory courses, and courses not offered or not published for this term.</p>
      <Table rowKey={(c) => c.code} rows={data.courses} empty="No other eligible courses for this term."
        columns={[{ key: 'code', label: 'Code', render: (c) => <b>{c.code}</b> }, { key: 'name', label: 'Course' }, { key: 'creditHours', label: 'Hours' },
          { key: 'type', label: 'Type', render: (c) => <Badge>{titleCase(c.type)}</Badge> }, { key: 'recommendedSemester', label: 'Semester' }]} />
    </Card>
  );
}

/* ---------- page ---------- */
export function StudentAdvisingPage({ role }) {
  const { studentId } = useParams();
  const nav = useNavigate();
  const [tab, setTab] = useState('overview');
  const [term, setTerm] = useState({ academicYear: defaultYear(), season: 'WINTER' });
  const { data } = useApi(`/advising/students/${encodeURIComponent(studentId)}/summary`);
  const isAdmin = role === 'ADMIN'; // admins only get the read-only overview (Req 59)
  const tabs = [{ id: 'overview', label: 'Overview' }, ...(isAdmin ? [] : [{ id: 'bachelor', label: 'Bachelor project' }, { id: 'mandatory', label: 'Mandatory courses' }, { id: 'eligible', label: 'Eligible courses' }])];
  return (
    <Page title={data ? data.fullName : 'Student advising'}
      subtitle={`${studentId}${data ? ` · ${data.major} · semester ${data.currentSemester} · GPA ${data.gpa ?? '—'}` : ''}`}
      actions={<>
        {!isAdmin && <Button variant="secondary" onClick={() => nav('/advising-workspace')}>Back</Button>}
        {tab !== 'overview' && tab !== 'bachelor' && <>
          <input aria-label="Academic year" className={`${inputClass} w-32`} value={term.academicYear} onChange={(e) => setTerm({ ...term, academicYear: e.target.value })} />
          <select aria-label="Season" className={inputClass} value={term.season} onChange={(e) => setTerm({ ...term, season: e.target.value })}>{SEASONS.map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}</select>
        </>}
      </>}>
      <Tabs tabs={tabs} active={tab} onChange={setTab} />
      {tab === 'overview' && <Overview studentId={studentId} />}
      {tab === 'bachelor' && <Bachelor studentId={studentId} term={term} />}
      {tab === 'mandatory' && <Mandatory studentId={studentId} term={term} canRequestRemoval={role === 'ADVISOR'} />}
      {tab === 'eligible' && <Eligible studentId={studentId} term={term} />}
    </Page>
  );
}
