// A student's own pages.
//   MySchedulePage   Req 31-33, 49  weekly schedule, registered courses, one course's classes, download/print
//   SwapGroupsPage   Req 34         eligible whole-schedule-swap groups (normal students)
//   MyRecordPage     Req 54-56      academic history and transcript (advising students)
//   WalletPage       Req 89         wallet balance and transactions (advising students)
import { useSearchParams } from 'react-router-dom';
import { SlotChangeRequests, SwapRequests } from './ScheduleRequests';
import { useState } from 'react';
import WeeklyCalendar from '../../../components/Offerings/WeeklyCalendar';
import { AcademicHistory, CourseSlots, ScheduleView, Transcript } from './records';
import { Badge, Card, ErrorText, Loading, Muted, Page, Table, Tabs, fmtDateTime, fmtMoney, useApi } from '../ui';

export function MySchedulePage() {
  const schedule = useApi('/schedule/me');
  const [query] = useSearchParams();
  const calendarResult = query.get('calendar');
  const [calendarError, setCalendarError] = useState('');
  async function connectCalendar() {
    try {
      const response = await fetch('/api/calendar/google', { headers: { Accept: 'application/json' } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message);
      window.location.assign(data.url);
    } catch (error) { setCalendarError(error.message); }
  }
  const [courseId, setCourseId] = useState(null);
  const course = useApi(courseId ? `/schedule/me/courses/${courseId}` : null);

  const s = schedule.data;
  // Req 49: a normal student's schedule, or an advising student's once it is processed.
  const downloadable = s && (!s.workflow_status || s.is_final);

  return (
    <Page title="My schedule" subtitle="Your current weekly schedule with lecture, tutorial and lab times and locations."
      actions={downloadable && (
        <>
          <button type="button" className="rounded border border-gray-300 bg-white px-3.5 py-2 text-sm font-medium"
            onClick={connectCalendar}>Sync to Google Calendar</button>
          <a className="rounded border border-gray-300 bg-white px-3.5 py-2 text-sm font-medium text-gray-800 hover:bg-gray-100"
            href="/api/schedule/me/export?format=csv" download="weekly-schedule.csv">Download CSV</a>
          <a className="rounded bg-primary-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-primary-500 active:bg-primary-700"
            href="/api/schedule/me/export" target="_blank" rel="noreferrer">Print</a>
        </>
      )}>
      <ErrorText>{calendarError}</ErrorText>
      {calendarResult === 'synced' && <Card>Schedule synced to Google Calendar.</Card>}
      {calendarResult === 'failed' && <ErrorText>Could not sync your schedule to Google Calendar. Please try again.</ErrorText>}
      {calendarResult === 'cancelled' && <Card>Google Calendar authorization was cancelled.</Card>}
      {schedule.loading && <Loading />}
      {schedule.error && <Card><Muted>{schedule.error}</Muted></Card>}
      {s && (
        <>
          {!downloadable && <p className="mb-3 rounded border border-warning-border bg-warning-bg px-3 py-2 text-sm text-warning-text">This is your schedule for review. It can be downloaded or printed once it is processed.</p>}
          <ScheduleView schedule={s} selected={courseId} onSelectCourse={setCourseId} />
          {s.workflow_status && <SlotChangeRequests schedule={s} refresh={schedule.reload} />}
          {courseId && (course.loading ? <Loading /> : course.error ? <ErrorText>{course.error}</ErrorText> : course.data && <CourseSlots course={course.data} />)}
        </>
      )}
    </Page>
  );
}

export function SwapGroupsPage() {
  const { data, error, loading, reload } = useApi('/schedule/swap-groups');
  const [open, setOpen] = useState(null);
  return (
    <Page title="Whole-schedule swap groups"
      subtitle="Standard schedule groups in the same term whose courses exactly match yours, with their complete weekly schedules.">
      {loading && <Loading />}
      {error && <Card><Muted>{error}</Muted></Card>}
      {data && (
        <>
          <p className={`mb-3 rounded border px-3 py-2 text-sm ${data.swap_open ? 'border-success-border bg-success-bg text-success-text' : 'border-warning-border bg-warning-bg text-warning-text'}`}>
            {data.term?.name}: you are in group {data.my_group.study_group}. The swap deadline has {data.swap_open ? 'not passed yet' : 'passed'}.
          </p>
          <SwapRequests groups={data} refresh={reload} />
          {data.groups.length === 0 && <Card><Muted>No other group has exactly the same courses as yours.</Muted></Card>}
          {data.groups.map((g) => (
            <Card key={g.template_id}
              title={`${g.major} semester ${g.semester} · group ${g.study_group}`}
              actions={(
                <>
                  {g.has_free_seats ? <Badge tone="green">Free seats</Badge> : <Badge tone="red">Full</Badge>}
                  <button className="text-sm text-blue-700 underline" onClick={() => setOpen(open === g.template_id ? null : g.template_id)}>
                    {open === g.template_id ? 'Hide schedule' : 'Show weekly schedule'}
                  </button>
                </>
              )}>
              {open === g.template_id && (
                <div className="overflow-x-auto"><WeeklyCalendar slots={g.calendar.flatMap((d) => d.slots)} /></div>
              )}
            </Card>
          ))}
        </>
      )}
    </Page>
  );
}

export function MyRecordPage() {
  const [tab, setTab] = useState('history');
  return (
    <Page title="My academic record">
      <Tabs active={tab} onChange={setTab} tabs={[{ id: 'history', label: 'Academic history' }, { id: 'transcript', label: 'Transcript' }]} />
      {tab === 'history' ? <AcademicHistory studentRef="me" /> : <Transcript studentRef="me" />}
    </Page>
  );
}

export function WalletPage() {
  const { data, error, loading } = useApi('/wallet');
  return (
    <Page title="My wallet" wide={false}>
      {loading && <Loading />}
      <ErrorText>{error}</ErrorText>
      {data && (
        <>
          <Card>
            <p className="text-sm text-gray-500">Current balance</p>
            <p className="text-3xl font-semibold text-gray-900">{fmtMoney(data.balance_egp)}</p>
          </Card>
          <Card title="Transaction history">
            <Table rowKey={(t) => t.transaction_id} rows={data.transactions} empty="No transactions yet." columns={[
              { key: 'date', label: 'Date', render: (t) => fmtDateTime(t.date) },
              { key: 'kind', label: 'Type', render: (t) => <Badge tone={t.type === 'CREDIT' ? 'green' : 'red'}>{t.kind}</Badge> },
              { key: 'description', label: 'Related to', render: (t) => <>{t.description}<div className="text-xs text-gray-500">{t.related_id}</div></> },
              { key: 'amount', label: 'Amount', className: 'text-right', render: (t) => `${t.type === 'CREDIT' ? '+' : '−'}${fmtMoney(t.amount_egp)}` },
              { key: 'balance_after', label: 'Balance after', className: 'text-right', render: (t) => fmtMoney(t.balance_after_egp) },
            ]} />
          </Card>
        </>
      )}
    </Page>
  );
}
