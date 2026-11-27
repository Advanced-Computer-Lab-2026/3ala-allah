import { useState } from 'react';
import api from '../api/api';
import { Page, Card, Button, Table, Pager, ErrorText, Loading, inputClass, titleCase, useApi } from '../ui';
// Req 123-126 (P6). With `studentId` it is one student's history, shown as the "Schedule activity" tab of the student's
// details (no page title of its own); without it, the global history page.
export default function ScheduleActivityPage({ studentId }) {
  const empty = { search: '', action: '', from: '', to: '' };
  const [draft, setDraft] = useState(empty);
  const [filters, setFilters] = useState(empty);
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const params = { ...filters, ...(studentId ? { student_id: studentId } : {}) };
  const list = useApi('/schedule-activity', { ...params, page });
  async function download() {
    setError('');
    try {
      const { data } = await api.get('/schedule-activity/export', { params, responseType: 'blob' });
      const url = URL.createObjectURL(data); const a = document.createElement('a');
      a.href = url; a.download = 'schedule-activity.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { setError('Export failed. Check your date filters or narrow the results and retry.'); }
  }
  const content = <>
    {studentId && <p className="mb-3 text-sm text-gray-600">This student's processing and reopening history. Dates and times use the university timezone (Cairo).</p>}
    <Card><form className="flex flex-wrap gap-3" onSubmit={e => { e.preventDefault(); setFilters({ ...draft }); setPage(1); }}>
      <input className={`${inputClass} w-full sm:min-w-[300px] sm:flex-1`} aria-label="Search activity" placeholder="Student ID, staff name or GUC email" value={draft.search} onChange={e => setDraft({ ...draft, search: e.target.value })} />
      <select className={inputClass} aria-label="Action" value={draft.action} onChange={e => setDraft({ ...draft, action: e.target.value })}>
        <option value="">All actions</option><option value="SCHEDULE_PROCESSED">Processed</option><option value="SCHEDULE_REOPENED">Reopened</option></select>
      {['from','to'].map(k => <label key={k} className="text-sm text-gray-600">{k === 'from' ? 'From' : 'To'}<input type="date" className={inputClass} value={draft[k]} onChange={e => setDraft({ ...draft, [k]: e.target.value })} /></label>)}
      <Button type="submit">Apply</Button><Button type="button" variant="secondary" onClick={() => { setDraft(empty); setFilters(empty); setPage(1); }}>Clear</Button>
      <Button type="button" variant="secondary" onClick={download}>Export filtered history</Button>
    </form></Card>
    <ErrorText>{error || list.error}</ErrorText>
    <Card>{list.loading ? <Loading /> : list.data && <>
      <Table rows={list.data.rows} rowKey={r => r._id} empty="No schedule activity matches these filters." columns={[
        { key: 'student_number', label: 'Student ID', className: 'whitespace-nowrap' },
        { key: 'action_type', label: 'Action', render: r => r.action_type === 'SCHEDULE_PROCESSED' ? 'Processed' : 'Reopened' },
        { key: 'schedule_version', label: 'Version' },
        { key: 'staff_name', label: 'Staff', className: 'whitespace-nowrap', render: r => <>{r.staff_name}<div className="text-xs text-gray-600">{r.staff_email} · {titleCase(r.staff_role)}</div></> },
        { key: 'created_at', label: 'Date / time', className: 'whitespace-nowrap', render: r => new Date(r.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' }) },
        { key: 'reason', label: 'Reason' },
      ]} /><Pager page={list.data.page} totalPages={list.data.totalPages} total={list.data.total} onPage={setPage} />
    </>}</Card>
  </>;
  if (studentId) return content;
  return <Page title="Schedule activity" subtitle="Processing and reopening history. Dates and times use the university timezone (Cairo).">{content}</Page>;
}
