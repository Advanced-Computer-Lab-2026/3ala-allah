// Staff student directories.
//   StudentDirectoryPage  Coordinator / Administrator — Req 6 (list + status), 7 (search), 8 (filters), 9 (open a student)
//   AdvisorDirectoryPage  Advisor — Req 50 (all advising students), 51 (search), 52 (filters), 53 (open a student)
// An opened advising student shows their records: schedule (31), academic history (54), transcript (55-56),
// mandatory courses (61) and scheduling preferences (58). Sprint 2 adds the draft schedule tab (Person 4, Req 62, 71-74, 79, 80).
import ScheduleActivityPage from './ScheduleActivityPage';
import { useEffect, useState } from 'react';
import StudentPreferences from '../../../components/AdvisorManagement/StudentPreferences';
import './advising.css';
import { AcademicHistory, MandatoryCourses, StaffSchedule, Transcript } from './records';
import { ExitExamPanel } from './GraduationPages';
import { ExtraHoursPanel } from './ExtraHoursPages';
import { DraftSchedulePanel } from './DraftSchedulePages';
import { StudyCoachPanel } from './StudyCoachPages';
import {
  Badge, Button, Card, Details, ErrorText, Loading, Muted, Page, Pager, StatusBadge, Table, Tabs,
  fmtDateTime, inputClass, titleCase, useApi,
} from '../ui';

const PAGE_SIZE = 20;

function Select({ label, value, onChange, options }) {
  return (
    <select className={inputClass} value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
      <option value="">{label}: all</option>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}
const opts = (list = []) => list.map((v) => (typeof v === 'object' ? v : { value: v, label: titleCase(v) }));
const plain = (list = []) => list.map((v) => ({ value: String(v), label: String(v) }));

/**
 * Tabs with one advising student's records. `canSeeRecords` is false for the Administrator (Req 54-58, 61 are staff-only).
 * `isAdvisor`: the Advisor can request an exit exam from the Exit exam tab (Req 108); the Coordinator only views it.
 * `canSeeActivity`: the Coordinator and the Administrator see the student's schedule activity history (Req 123, P6).
 */
function StudentRecordTabs({ student, canSeeRecords, isAdvisor = false, canSeeActivity = false, onChanged }) {
  const advising = student.studentType === 'ADVISING';
  const tabs = [
    { id: 'schedule', label: 'Schedule' },
    ...(advising && canSeeRecords ? [
      { id: 'draft', label: 'Draft schedule' }, // Person 4, Sprint 2
      { id: 'history', label: 'Academic history' },
      { id: 'transcript', label: 'Transcript' },
      { id: 'mandatory', label: 'Failed & unattended' },
      { id: 'preferences', label: 'Preferences' },
      { id: 'study-coach', label: 'Study coach' }, // Sprint 3, Feature 2
      { id: 'exit-exam', label: 'Exit exam' },
      ...(isAdvisor ? [{ id: 'extra-hours', label: 'Extra hours' }] : []), // Person 8, Req 83: only the Advisor requests them
    ] : []),
    ...(advising && canSeeActivity ? [{ id: 'activity', label: 'Schedule activity' }] : []), // P6, Req 123
  ];
  const [tab, setTab] = useState('schedule');
  useEffect(() => { setTab('schedule'); }, [student.id]);
  return (
    <>
      <Tabs tabs={tabs} active={tab} onChange={setTab} />
      {tab === 'schedule' && <StaffSchedule studentId={student.id} />}
      {tab === 'draft' && <DraftSchedulePanel studentRef={student.id} onStatusChange={onChanged} />}
      {tab === 'history' && <AcademicHistory studentRef={student.id} />}
      {tab === 'transcript' && <Transcript studentRef={student.id} />}
      {tab === 'mandatory' && <MandatoryCourses studentId={student.id} />}
      {tab === 'preferences' && <div className="adv-page" style={{ padding: 0, maxWidth: 'none' }}><StudentPreferences studentId={student.id} /></div>}
      {tab === 'study-coach' && <StudyCoachPanel studentRef={student.id} />}
      {tab === 'exit-exam' && <ExitExamPanel studentRef={student.id} canRequest={isAdvisor} />}
      {tab === 'extra-hours' && <ExtraHoursPanel studentRef={student.id} />}
      {tab === 'activity' && <ScheduleActivityPage studentId={student.id} />}
    </>
  );
}

const studentColumns = [
  { key: 'studentId', label: 'ID', className: 'font-mono whitespace-nowrap' },
  { key: 'fullName', label: 'Name', render: (s) => <>{s.fullName}<div className="text-xs text-gray-500">{s.email}</div></> },
  { key: 'type', label: 'Type', render: (s) => (s.studentType === 'ADVISING' ? 'Advising' : 'Normal') },
  { key: 'major', label: 'Major', className: 'whitespace-nowrap', render: (s) => `${s.major} · sem ${s.currentSemester}` },
  { key: 'assignedAdvisor', label: 'Advisor', render: (s) => s.assignedAdvisor?.fullName ?? '—' },
  { key: 'workflowStatus', label: 'Status', render: (s) => <StatusBadge status={s.workflowStatus} /> },
  { key: 'blockingStep', label: 'Blocking step', className: 'text-xs text-gray-600' },
  { key: 'lastUpdated', label: 'Last update', className: 'whitespace-nowrap text-xs text-gray-600', render: (s) => fmtDateTime(s.lastUpdated) },
];

// ---------------------------------------------------------------- Coordinator / Administrator
const EMPTY = { search: '', studentType: '', advisor: '', major: '', semester: '', standing: '', status: '', blockingStep: '', accountStatus: '' };

export function StudentDirectoryPage({ role }) {
  const [filters, setFilters] = useState(EMPTY);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState(null);
  const options = useApi('/students/filter-options');
  const params = { ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)), page, limit: PAGE_SIZE };
  const list = useApi('/students', params);

  const set = (k) => (v) => { setFilters((f) => ({ ...f, [k]: v })); setPage(1); };
  const active = Object.values(filters).filter(Boolean).length;
  const o = options.data;
  const statuses = o ? [...new Set([...(filters.studentType !== 'ADVISING' ? o.statuses.NORMAL : []), ...(filters.studentType !== 'NORMAL' ? o.statuses.ADVISING : [])])] : [];

  return (
    <Page title="Students" subtitle="All GUC students with their current scheduling workflow status. Select a student to open their details.">
      <Card>
        <form className="mb-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); set('search')(search.trim()); }}>
          <input className={`${inputClass} min-w-[260px] flex-1`} value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by student ID, full name or GUC email" aria-label="Search students" />
          <Button type="submit">Search</Button>
        </form>
        {o && (
          <div className="flex flex-wrap gap-2">
            <Select label="Type" value={filters.studentType} onChange={set('studentType')} options={o.studentTypes} />
            <Select label="Advisor" value={filters.advisor} onChange={set('advisor')} options={[{ value: 'none', label: 'No advisor' }, ...o.advisors]} />
            <Select label="Major" value={filters.major} onChange={set('major')} options={plain(o.majors).map((m) => (m.value === 'UNDECLARED' ? { ...m, label: 'Undeclared' } : m))} />
            <Select label="Semester" value={filters.semester} onChange={set('semester')} options={plain(o.semesters)} />
            <Select label="Standing" value={filters.standing} onChange={set('standing')} options={plain(o.standings)} />
            <Select label="Workflow status" value={filters.status} onChange={set('status')} options={plain(statuses)} />
            <Select label="Blocking step" value={filters.blockingStep} onChange={set('blockingStep')} options={plain(o.blockingSteps)} />
            <Select label="Account" value={filters.accountStatus} onChange={set('accountStatus')} options={o.accountStatuses} />
            <Button variant="ghost" disabled={!active} onClick={() => { setFilters(EMPTY); setSearch(''); setPage(1); }}>Clear{active ? ` (${active})` : ''}</Button>
          </div>
        )}
      </Card>

      {openId && <StudentDetails id={openId} role={role} onClose={() => setOpenId(null)} onChanged={list.reload} />}

      <Card>
        <ErrorText>{list.error}</ErrorText>
        {list.loading && !list.data ? <Loading /> : list.data && (
          <>
            <Table rowKey={(s) => s.id} selectedKey={openId} onRowClick={(s) => { setOpenId(s.id); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
              rows={list.data.students} columns={studentColumns} empty="No students match your search or filters." />
            <Pager page={list.data.page} totalPages={list.data.totalPages} total={list.data.total} onPage={setPage} />
          </>
        )}
      </Card>
    </Page>
  );
}

/** Req 9: the selected student's details, workflow history and records. */
function StudentDetails({ id, role, onClose, onChanged }) {
  const { data, error, loading, reload } = useApi(`/students/${id}`);
  const refresh = () => { reload(); onChanged?.(); }; // the status changed: refresh these details and the list
  return (
    <Card title={data ? `${data.student.fullName} (${data.student.studentId})` : 'Student'} actions={<Button variant="ghost" onClick={onClose}>Close</Button>}>
      {loading && !data && <Loading />}
      <ErrorText>{error}</ErrorText>
      {data && (
        <>
          <div className="mb-4 grid gap-4 lg:grid-cols-2">
            <Details rows={[
              ['GUC email', data.student.email],
              ['Student type', data.student.studentType === 'ADVISING' ? 'Advising student' : 'Normal student'],
              ['Major / semester', `${data.student.major} · semester ${data.student.currentSemester}`],
              ['Academic standing', data.student.academicStanding],
              ['Assigned advisor', data.student.assignedAdvisor ? `${data.student.assignedAdvisor.fullName} (${data.student.assignedAdvisor.email})` : '—'],
              ['Account', <Badge key="a" tone={data.student.accountStatus === 'ACTIVE' ? 'green' : 'red'}>{titleCase(data.student.accountStatus)}</Badge>],
              ['Workflow status', <StatusBadge key="s" status={data.student.workflowStatus} />],
              ['Blocking step', data.student.blockingStep],
              ['Last update', fmtDateTime(data.student.lastUpdated)],
            ]} />
            <div>
              <h3 className="mb-2 text-sm font-semibold text-gray-700">Workflow history</h3>
              {data.history.length === 0 ? <Muted>No workflow actions yet.</Muted> : (
                <ol className="max-h-64 space-y-2 overflow-y-auto text-sm">
                  {data.history.map((h) => (
                    <li key={h.id} className="border-l-2 border-gray-200 pl-3">
                      <span className="font-medium">{titleCase(h.type)}</span>
                      <span className="text-gray-500"> · {fmtDateTime(h.at)}{h.performedBy ? ` · ${h.performedBy.fullName}` : ''}</span>
                      {h.note && <div className="text-xs text-gray-500">{h.note}</div>}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
          <StudentRecordTabs student={data.student} canSeeRecords={role === 'COORDINATOR'} canSeeActivity={['COORDINATOR', 'ADMIN'].includes(role)} onChanged={refresh} />
        </>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- Advisor
const ADV_EMPTY = { search: '', advisor: '', major: '', advisingReason: '', scheduleStatus: '', pendingRequestType: '' };

export function AdvisorDirectoryPage() {
  const [filters, setFilters] = useState(ADV_EMPTY);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [openRef, setOpenRef] = useState(null);
  const options = useApi('/advisor/students/filter-options');
  const params = { ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)), page, limit: PAGE_SIZE };
  const list = useApi('/advisor/students', params);

  const set = (k) => (v) => { setFilters((f) => ({ ...f, [k]: v })); setPage(1); };
  const active = Object.values(filters).filter(Boolean).length;
  const o = options.data;

  return (
    <Page title="Advising students" subtitle="All advising students, including students assigned to other advisors. Select a student to open their advising details.">
      <Card>
        <form className="mb-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); set('search')(search.trim()); }}>
          <input className={`${inputClass} min-w-[260px] flex-1`} value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by student ID, full name or GUC email" aria-label="Search advising students" />
          <Button type="submit">Search</Button>
        </form>
        {o && (
          <div className="flex flex-wrap gap-2">
            <Select label="Advisor" value={filters.advisor} onChange={set('advisor')}
              options={[{ value: 'me', label: 'My assigned students' }, ...o.advisors.filter((a) => !a.isMe), { value: 'none', label: 'No advisor' }]} />
            <Select label="Major" value={filters.major} onChange={set('major')} options={plain(o.majors).map((m) => (m.value === 'UNDECLARED' ? { ...m, label: 'Undeclared' } : m))} />
            <Select label="Advising reason" value={filters.advisingReason} onChange={set('advisingReason')} options={opts(o.advisingReasons)} />
            <Select label="Schedule status" value={filters.scheduleStatus} onChange={set('scheduleStatus')} options={plain(o.scheduleStatuses)} />
            <Select label="Pending request" value={filters.pendingRequestType} onChange={set('pendingRequestType')} options={opts(o.pendingRequestTypes)} />
            <Button variant="ghost" disabled={!active} onClick={() => { setFilters(ADV_EMPTY); setSearch(''); setPage(1); }}>Clear{active ? ` (${active})` : ''}</Button>
          </div>
        )}
      </Card>

      {openRef && <AdvisingDetails studentRef={openRef} onClose={() => setOpenRef(null)} onChanged={list.reload} />}

      <Card>
        <ErrorText>{list.error}</ErrorText>
        {list.loading && !list.data ? <Loading /> : list.data && (
          <>
            <Table rowKey={(s) => s.id} selectedKey={openRef} onRowClick={(s) => { setOpenRef(s.id); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
              rows={list.data.students} empty="No advising students match your search or filters."
              columns={[
                ...studentColumns.filter((c) => c.key !== 'type'),
                { key: 'advisingReasons', label: 'Reasons', className: 'text-xs', render: (s) => s.advisingReasons.map(titleCase).join(', ') || '—' },
              ]} />
            <Pager page={list.data.page} totalPages={list.data.totalPages} total={list.data.total} onPage={setPage} />
          </>
        )}
      </Card>
    </Page>
  );
}

/** Req 53: one advising student's advising details and records. */
function AdvisingDetails({ studentRef, onClose, onChanged }) {
  const { data, error, loading, reload } = useApi(`/advisor/students/${studentRef}`);
  const refresh = () => { reload(); onChanged?.(); };
  const s = data?.student;
  return (
    <Card title={s ? `${s.fullName} (${s.studentId})` : 'Student'} actions={<Button variant="ghost" onClick={onClose}>Close</Button>}>
      {loading && !data && <Loading />}
      <ErrorText>{error}</ErrorText>
      {data && (
        <>
          <div className="mb-4 grid gap-4 lg:grid-cols-2">
            <Details rows={[
              ['GUC email', s.email],
              ['Major / semester', `${s.major} · semester ${s.currentSemester}`],
              ['Academic standing', s.academicStanding],
              ['Advisor', s.advisor ? `${s.advisor.fullName} (${s.advisor.email})` : '—'],
              ['Account', <Badge key="a" tone={s.accountStatus === 'ACTIVE' ? 'green' : 'red'}>{titleCase(s.accountStatus)}</Badge>],
            ]} />
            <Details rows={[
              ['Workflow status', <StatusBadge key="w" status={data.advising.workflowStatus} />],
              ['Blocking step', data.advising.blockingStep],
              ['Advising reasons', data.advising.reasons.map(titleCase).join(', ') || '—'],
              ['Pending requests', data.advising.pendingRequestTypes.map(titleCase).join(', ') || 'None'],
              ['Last update', fmtDateTime(data.advising.lastUpdate)],
              data.academicSummary && ['GPA / completed hours', `${data.academicSummary.gpa ?? '—'} · ${data.academicSummary.completedHours} hours`],
              data.academicSummary && ['Failed / unattended', `${data.academicSummary.failedCourses} / ${data.academicSummary.unattendedCourses}`],
            ]} />
          </div>
          <StudentRecordTabs student={{ id: s.id, studentType: 'ADVISING' }} canSeeRecords isAdvisor onChanged={refresh} />
        </>
      )}
    </Card>
  );
}
