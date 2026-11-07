// Read-only views of one student's records, shared by the student's own pages and the staff pages.
//   ScheduleView       Req 31-33  weekly calendar (with days off), registered courses and credit hours
//   AcademicHistory    Req 54     completed (with grades), current and remaining courses
//   Transcript         Req 55-56  one attended year, Winter/Spring/Summer with makeup sittings, PDF download
//   MandatoryCourses   Req 61     failed and unattended courses as mandatory candidates
import { useEffect, useState } from 'react';
import WeeklyCalendar from '../../../components/Offerings/WeeklyCalendar';
import '../../../components/Offerings/offerings.css';
import { Badge, Card, Details, ErrorText, Loading, Muted, Table, inputClass, titleCase, useApi } from '../ui';

const SEASON = { WINTER: 'Winter', SPRING: 'Spring', SUMMER: 'Summer', BOTH: 'Winter & Spring' };
const SITTING = { REGULAR: 'Regular', FIRST_MAKEUP: 'First makeup', SECOND_MAKEUP: 'Second makeup' };

/** Req 31-33. `schedule` is a /api/schedule response; `onSelectCourse` opens one course's details. */
export function ScheduleView({ schedule, selected, onSelectCourse }) {
  const group = schedule.study_group;
  return (
    <>
      <Card title={`Weekly schedule · ${schedule.term?.name ?? ''}`}
        actions={group ? <Badge tone="blue">{group.major} semester {group.semester}, group {group.study_group}</Badge>
          : schedule.workflow_status && <Badge tone={schedule.is_final ? 'green' : 'amber'}>{schedule.is_final ? 'Final (processed)' : schedule.workflow_status}</Badge>}>
        {schedule.warnings?.length > 0 && <ErrorText>{schedule.warnings.join(' · ')}</ErrorText>}
        <div className="overflow-x-auto"><WeeklyCalendar slots={schedule.slots} /></div>
        <p className="mt-2 text-xs text-gray-500">
          Days off: {schedule.calendar.filter((d) => d.is_day_off).map((d) => d.label).join(', ') || 'none'}
        </p>
      </Card>
      <Card title="Registered courses" actions={<Badge tone="gray">{schedule.total_credit_hours} credit hours in total</Badge>}>
        <Table rowKey={(c) => c.offering_id} selectedKey={selected} onRowClick={onSelectCourse ? (c) => onSelectCourse(c.offering_id) : undefined}
          rows={schedule.courses}
          columns={[
            { key: 'course_code', label: 'Code', className: 'font-mono' },
            { key: 'course_name', label: 'Course' },
            { key: 'credit_hours', label: 'Credit hours' },
            { key: 'slots', label: 'Classes', render: (c) => c.slots.map((s) => `${s.type_label} ${s.group_number}`).join(', ') },
          ]} />
        {onSelectCourse && <p className="mt-2 text-xs text-gray-500">Select a course to see its lecture, tutorial and lab details.</p>}
      </Card>
    </>
  );
}

/** Req 33: the lecture, tutorial and lab details of one registered course. */
export function CourseSlots({ course }) {
  const group = (title, list) => (
    <div className="mb-3">
      <h3 className="mb-1 text-sm font-semibold text-gray-700">{title}</h3>
      {list.length === 0 ? <Muted>None</Muted> : (
        <Table rowKey={(s) => s.slot_id} rows={list} columns={[
          { key: 'group_number', label: 'Group' },
          { key: 'day', label: 'Day', render: (s) => titleCase(s.day) },
          { key: 'time', label: 'Time', render: (s) => `${s.start_time}–${s.end_time}` },
          { key: 'room', label: 'Location' },
        ]} />
      )}
    </div>
  );
  return (
    <Card title={`${course.course_code} · ${course.course_name}`} actions={<Badge>{course.credit_hours} credit hours</Badge>}>
      {course.instructors?.length > 0 && <p className="mb-3 text-sm text-gray-600">Instructor(s): {course.instructors.join(', ')}</p>}
      {group('Lectures', course.lectures)}
      {group('Tutorials', course.tutorials)}
      {group('Labs', course.labs)}
    </Card>
  );
}

/** Req 54. `studentRef` is "me", a student id or a GUC student ID. */
export function AcademicHistory({ studentRef }) {
  const { data, error, loading } = useApi(`/records/${encodeURIComponent(studentRef)}/academic-history`);
  if (loading) return <Loading />;
  if (error) return <ErrorText>{error}</ErrorText>;
  const s = data.student;
  return (
    <>
      <Card title="Summary">
        <Details rows={[
          ['Student', `${s.fullName} (${s.studentId})`],
          ['Major', s.major],
          ['Current semester', s.currentSemester],
          ['Advisor', s.advisor ? `${s.advisor.fullName} (${s.advisor.email})` : 'Not assigned'],
          ['GPA', data.gpa ?? '—'],
          ['Completed credit hours', data.completedHours],
        ]} />
      </Card>
      <Card title={`Completed courses (${data.completedCourses.length})`}>
        <Table rowKey={(c) => `${c.courseCode}-${c.academicYear}-${c.season}-${c.sitting}`} rows={data.completedCourses} columns={[
          { key: 'courseCode', label: 'Code', className: 'font-mono' },
          { key: 'courseName', label: 'Course' },
          { key: 'creditHours', label: 'Hours' },
          { key: 'grade', label: 'Grade', render: (c) => <b>{c.grade}</b> },
          { key: 'when', label: 'Taken', render: (c) => `${SEASON[c.season] ?? c.season} ${c.academicYear}${c.sitting && c.sitting !== 'REGULAR' ? ` (${SITTING[c.sitting]})` : ''}` },
        ]} />
      </Card>
      <Card title={`Current courses (${data.currentCourses.length})`}>
        <Table rowKey={(c) => c.courseCode} rows={data.currentCourses} empty="No current courses." columns={[
          { key: 'courseCode', label: 'Code', className: 'font-mono' },
          { key: 'courseName', label: 'Course' },
          { key: 'creditHours', label: 'Hours' },
          { key: 'when', label: 'Term', render: (c) => `${SEASON[c.season] ?? c.season} ${c.academicYear}` },
        ]} />
      </Card>
      <Card title={`Remaining courses (${data.remainingCourses.length})`}>
        <Table rowKey={(c) => c.courseCode} rows={data.remainingCourses} empty="No remaining courses." columns={[
          { key: 'courseCode', label: 'Code', className: 'font-mono' },
          { key: 'courseName', label: 'Course' },
          { key: 'creditHours', label: 'Hours' },
          { key: 'prerequisites', label: 'Prerequisites', render: (c) => c.prerequisites.join(', ') || '—' },
          { key: 'offeringSeason', label: 'Offered', render: (c) => SEASON[c.offeringSeason] ?? c.offeringSeason },
          { key: 'reason', label: '', render: (c) => (c.reason === 'FAILED' ? <Badge tone="red">Failed</Badge> : c.reason === 'UNATTENDED' ? <Badge tone="amber">Unattended</Badge> : null) },
        ]} />
      </Card>
    </>
  );
}

/** Req 55-56. */
export function Transcript({ studentRef }) {
  const base = `/records/${encodeURIComponent(studentRef)}`;
  const years = useApi(`${base}/transcript/years`);
  const [year, setYear] = useState('');
  useEffect(() => {
    const list = years.data?.academicYears ?? [];
    if (list.length && !list.includes(year)) setYear(list[list.length - 1]);
  }, [years.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const t = useApi(year ? `${base}/transcript` : null, { academicYear: year });

  if (years.loading) return <Loading />;
  if (years.error) return <ErrorText>{years.error}</ErrorText>;
  if (!years.data.academicYears.length) return <Muted>No attended academic years yet.</Muted>;
  const tr = t.data?.transcript;

  return (
    <Card title="Transcript"
      actions={(
        <>
          <select className={inputClass} value={year} onChange={(e) => setYear(e.target.value)} aria-label="Academic year">
            {years.data.academicYears.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          {year && <a className="rounded bg-primary-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-primary-500 active:bg-primary-700"
            href={`/api${base}/transcript/pdf?academicYear=${encodeURIComponent(year)}`}>Download PDF</a>}
        </>
      )}>
      {t.loading && <Loading />}
      <ErrorText>{t.error}</ErrorText>
      {tr && (
        <>
          {tr.seasons.map((season) => (
            <div key={season.season} className="mb-4">
              <h3 className="mb-1 text-sm font-semibold text-gray-700">{SEASON[season.season] ?? season.season} semester</h3>
              <Table rowKey={(r) => `${r.courseCode}-${r.sitting}`} rows={season.results} columns={[
                { key: 'courseCode', label: 'Code', className: 'font-mono' },
                { key: 'courseName', label: 'Course' },
                { key: 'creditHours', label: 'Hours' },
                { key: 'sitting', label: 'Sitting', render: (r) => SITTING[r.sitting] ?? r.sitting },
                { key: 'grade', label: 'Grade', render: (r) => <b>{r.grade ?? '—'}</b> },
                { key: 'passed', label: 'Result', render: (r) => (r.passed ? <Badge tone="green">Passed</Badge> : <Badge tone="red">{titleCase(r.status)}</Badge>) },
              ]} />
            </div>
          ))}
          <p className="text-sm text-gray-700">
            Year GPA <b>{tr.summary.yearGpa ?? '—'}</b> · Cumulative GPA <b>{tr.summary.cumulativeGpa ?? '—'}</b> · Completed hours <b>{tr.summary.cumulativeCompletedHours}</b>
          </p>
        </>
      )}
    </Card>
  );
}

/** Req 61 (Advisor / Coordinator). */
export function MandatoryCourses({ studentId }) {
  const { data, error, loading } = useApi(`/academic/failed-unattended/${studentId}`);
  if (loading) return <Loading />;
  if (error) return <ErrorText>{error}</ErrorText>;
  return (
    <Card title="Failed and unattended courses (mandatory candidates)">
      <Table rowKey={(c) => `${c.course_code}-${c.academic_year}`} rows={data.courses} empty="No failed or unattended courses."
        columns={[
          { key: 'course_code', label: 'Code', className: 'font-mono' },
          { key: 'status', label: 'Status', render: (c) => <Badge tone={c.status === 'FAILED' ? 'red' : 'amber'}>{titleCase(c.status)}</Badge> },
          { key: 'grade', label: 'Grade', render: (c) => c.grade ?? '—' },
          { key: 'when', label: 'Taken', render: (c) => [SEASON[c.semester_taken] ?? c.semester_taken, c.academic_year].filter(Boolean).join(' ') || '—' },
          { key: 'mandatory', label: 'Mandatory', render: (c) => (c.mandatory ? <Badge tone="blue">Mandatory</Badge> : <Badge>Removal approved</Badge>) },
        ]} />
    </Card>
  );
}

/** Req 31 (staff view): a named student's schedule, or the reason there is none. */
export function StaffSchedule({ studentId }) {
  const { data, error, loading } = useApi(`/schedule/student/${studentId}`);
  if (loading) return <Loading />;
  if (error) return <Muted>{error}</Muted>;
  return <ScheduleView schedule={data} />;
}
