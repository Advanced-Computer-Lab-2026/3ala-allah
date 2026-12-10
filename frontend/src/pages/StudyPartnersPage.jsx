// Sprint 3, Feature 4: Study-Partner Finder (advising students).
// Opt in with "Show me to study partners" for one of your current courses (the course the project is in), then
// see the other opted-in advising students looking for partners in the courses you take, with the ones who share
// the most current courses first, and email them to form a project group.
import { useState } from 'react';
import api, { errorMessage } from '../api/api';
import { Alert, Badge, Button, Card, ErrorText, Loading, Muted, OkText, Page, inputClass, useApi } from '../ui';

function VisibilityCard({ setting, myCourses, onSaved }) {
  const [note, setNote] = useState(setting.note);
  const takingSaved = myCourses.some((c) => c.course_code === setting.course_code);
  const [courseCode, setCourseCode] = useState(takingSaved ? setting.course_code : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');

  async function save(visible) {
    if (visible && !courseCode) { setError('Choose the course your project is in.'); setOk(''); return; }
    setBusy(true); setError(''); setOk('');
    try {
      await api.put('/study-partners/me', { visible, note, course_code: courseCode || null });
      setOk(visible ? `Advising students taking ${courseCode} who share their details can now see you.` : 'You are hidden from the study-partner list.');
      onSaved();
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  }

  return (
    <Card title="Your visibility"
      actions={setting.visible ? <Badge tone="green">Visible to study partners</Badge> : <Badge>Hidden</Badge>}>
      <p className="mb-3 text-sm text-gray-600">
        Choose the course your project is in. When you turn this on, advising students taking that course who also
        turned it on can see your name, GUC ID, GUC email and current courses. Only students who share their own
        details can see the list. You can turn it off at any time.
      </p>
      <label className="mb-1 block text-sm font-medium text-gray-700" htmlFor="partner-course">Project course</label>
      <select id="partner-course" className={`${inputClass} mb-3 w-full`} value={courseCode} disabled={myCourses.length === 0}
        onChange={(e) => setCourseCode(e.target.value)}>
        <option value="">Choose a course…</option>
        {myCourses.map((c) => <option key={c.course_code} value={c.course_code}>{c.course_code} · {c.course_name}</option>)}
      </select>
      <label className="mb-1 block text-sm font-medium text-gray-700" htmlFor="partner-note">A short note (optional)</label>
      <input id="partner-note" className={`${inputClass} mb-3 w-full`} maxLength={200} value={note}
        placeholder="e.g. Looking for a CSEN 401 project group" onChange={(e) => setNote(e.target.value)} />
      <ErrorText>{error}</ErrorText>
      <OkText>{ok}</OkText>
      <div className="flex flex-wrap gap-2">
        {setting.visible ? (
          <>
            <Button disabled={busy} onClick={() => save(true)}>Save changes</Button>
            <Button variant="secondary" disabled={busy} onClick={() => save(false)}>Hide me</Button>
          </>
        ) : (
          <Button disabled={busy || myCourses.length === 0} onClick={() => save(true)}>Show me to study partners</Button>
        )}
      </div>
    </Card>
  );
}

function PartnerCard({ p }) {
  const shared = new Set(p.shared_courses);
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4 shadow-elev-1">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-gray-900">{p.full_name}</p>
          <p className="text-sm text-gray-700">
            Project in <span className="font-mono font-medium">{p.project_course.course_code}</span> · {p.project_course.course_name}
          </p>
          <p className="text-xs text-gray-500">
            {p.guc_student_id}{p.major ? ` · ${p.major}` : ''}{p.semester ? ` · semester ${p.semester}` : ''}
          </p>
        </div>
        {p.shared_courses.length > 0
          ? <Badge tone="blue">{p.shared_courses.length} shared course{p.shared_courses.length === 1 ? '' : 's'}</Badge>
          : <Badge>No shared courses</Badge>}
      </div>
      {p.note && <p className="mt-2 text-sm italic text-gray-700">“{p.note}”</p>}
      <div className="mt-3 flex flex-wrap gap-1.5">
        {p.courses.length === 0 && <span className="text-xs text-gray-500">No current courses to show yet.</span>}
        {p.courses.map((c) => (
          <span key={c.course_code} title={c.course_name}
            className={`rounded-full px-2.5 py-0.5 font-mono text-xs ${shared.has(c.course_code) ? 'bg-primary-600 text-white' : 'bg-gray-100 text-gray-700'}`}>
            {c.course_code}
          </span>
        ))}
      </div>
      <a href={`mailto:${p.guc_email}`} className="mt-3 inline-block text-sm font-medium text-primary-700 hover:underline">
        {p.guc_email}
      </a>
    </div>
  );
}

export function StudyPartnersPage() {
  const me = useApi('/study-partners/me');
  const [course, setCourse] = useState('');
  const visible = Boolean(me.data?.visible);
  const list = useApi(visible ? '/study-partners' : null, course ? { course } : undefined);

  return (
    <Page title="Study partners"
      subtitle="Find advising students looking for project partners in the courses you are taking. Students in the same courses as you are shown first.">
      {me.loading && <Loading />}
      <ErrorText>{me.error}</ErrorText>
      {me.data && (
        <>
          {me.data.my_courses.length === 0 && (
            <Alert tone="warning">Your schedule is not ready yet. Once you can see your courses, you can look for project partners in them.</Alert>
          )}
          <VisibilityCard key={`${me.data.visible}-${me.data.course_code}-${me.data.note}`} setting={me.data}
            myCourses={me.data.my_courses} onSaved={me.reload} />
          {!visible && me.data.my_courses.length > 0 && (
            <Alert tone="info">Turn on “Show me to study partners” to see the other advising students who share their details.</Alert>
          )}
          {visible && (
            <Card title="Advising students looking for partners"
              actions={(
                <select aria-label="Filter by course" className={inputClass} value={course} onChange={(e) => setCourse(e.target.value)}>
                  <option value="">All my courses</option>
                  {me.data.my_courses.map((c) => <option key={c.course_code} value={c.course_code}>{c.course_code} · {c.course_name}</option>)}
                </select>
              )}>
              {list.loading && <Loading />}
              <ErrorText>{list.error}</ErrorText>
              {list.data && list.data.partners.length === 0 && (
                <Muted>{course ? `No other advising student is looking for a ${course} project partner yet.` : 'No other advising student is looking for a project partner in your courses yet.'}</Muted>
              )}
              {list.data && list.data.partners.length > 0 && (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {list.data.partners.map((p) => <PartnerCard key={p.student_id} p={p} />)}
                </div>
              )}
            </Card>
          )}
        </>
      )}
    </Page>
  );
}
