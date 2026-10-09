import { useEffect, useState } from 'react';
import { getAcademicHistory } from '../../api/students';
import { errorMessage } from '../../api/client';
import { SEASON, REMAINING_REASON } from '../../utils/format';

const gpaText = (g) => (g === null || g === undefined ? 'No graded courses yet' : g.toFixed(2));

function CourseTable({ title, rows, columns, empty }) {
  return (
    <section className="block">
      <h3>{title} <span className="count">{rows.length}</span></h3>
      {rows.length === 0 ? (
        <p className="muted">{empty}</p>
      ) : (
        <div className="table-wrap">
          <table className="table compact">
            <thead><tr>{columns.map((c) => <th key={c.header} scope="col">{c.header}</th>)}</tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.courseCode}>{columns.map((c) => <td key={c.header}>{c.render(r)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// Req 54. studentRef = a student's id, or 'me' for an advising student viewing their own record.
export default function AcademicHistoryView({ studentRef }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setData(null); setError('');
    getAcademicHistory(studentRef).then((d) => alive && setData(d)).catch((e) => alive && setError(errorMessage(e)));
    return () => { alive = false; };
  }, [studentRef]);

  if (error) return <p role="alert" className="notice notice-error">{error}</p>;
  if (!data) return <p className="muted" aria-live="polite">Loading academic history...</p>;

  const { student } = data;
  return (
    <div>
      <dl className="facts">
        <div><dt>Advisor</dt><dd>{student.advisor ? <>{student.advisor.fullName}<small>{student.advisor.email}</small></> : 'Not assigned'}</dd></div>
        <div><dt>Major</dt><dd>{student.major || '-'}</dd></div>
        <div><dt>GPA</dt><dd className="big">{gpaText(data.gpa)}<small>1.0 is the best grade</small></dd></div>
        <div><dt>Completed hours</dt><dd className="big">{data.completedHours}</dd></div>
        <div><dt>Current semester</dt><dd className="big">{student.currentSemester ?? '-'}</dd></div>
      </dl>

      <CourseTable
        title="Completed courses"
        rows={data.completedCourses}
        empty="No completed courses yet."
        columns={[
          { header: 'Code', render: (r) => r.courseCode },
          { header: 'Course', render: (r) => r.courseName },
          { header: 'Hours', render: (r) => r.creditHours ?? '-' },
          { header: 'Grade', render: (r) => <strong>{r.grade}</strong> },
          { header: 'Taken', render: (r) => `${SEASON[r.season]} ${r.academicYear}` },
        ]}
      />
      <CourseTable
        title="Current courses"
        rows={data.currentCourses}
        empty="No courses in progress."
        columns={[
          { header: 'Code', render: (r) => r.courseCode },
          { header: 'Course', render: (r) => r.courseName },
          { header: 'Hours', render: (r) => r.creditHours ?? '-' },
        ]}
      />
      <CourseTable
        title="Remaining courses"
        rows={data.remainingCourses}
        empty="No remaining required courses."
        columns={[
          { header: 'Code', render: (r) => r.courseCode },
          { header: 'Course', render: (r) => r.courseName },
          { header: 'Hours', render: (r) => r.creditHours },
          { header: 'Prerequisites', render: (r) => (r.prerequisites.length ? r.prerequisites.join(', ') : 'None') },
          { header: 'Offered in', render: (r) => SEASON[r.offeringSeason] || '-' },
          { header: 'Note', render: (r) => (r.reason === 'NOT_TAKEN' ? <span className="muted">{REMAINING_REASON.NOT_TAKEN}</span> : <span className="flag">{REMAINING_REASON[r.reason]}</span>) },
        ]}
      />
    </div>
  );
}
