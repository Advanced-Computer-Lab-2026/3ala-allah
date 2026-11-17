// Person 3 (Req 65-69): coordinator reviews mandatory-course removal requests (advisors see their own).
// Routes (see App.jsx): /removal-requests and /removal-requests/:id.
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import api, { errorMessage } from '../api/api';
import { Alert, Badge, Button, Card, Details, Page, Pager, Table, fmtDate, inputClass, titleCase, useApi } from '../ui';

const STATUS_TONE = { Pending: 'amber', Approved: 'green', Rejected: 'red' };
const REASON_LABEL = {
  MAKEUP_ELIGIBILITY: 'Incorrect designation: first/second makeup available',
  DEFERRAL_OVER_157_HOURS: 'Deferral: more than 157 completed hours',
  DEFERRAL_RESTRICTED_PAIR: 'Deferral: restricted CS/Math/Physics pair in the same term',
};
const BLANK = { q: '', advisor: '', status: '', from: '', to: '' };

/* Req 65 (list), 66 (search), 67 (filters), 68 (open details) */
export function RemovalRequestsPage({ role }) {
  const nav = useNavigate();
  const [draft, setDraft] = useState(BLANK);
  const [applied, setApplied] = useState(BLANK);
  const [page, setPage] = useState(1);
  const { data, error, loading } = useApi('/advising/removal-requests', { ...applied, page });
  const set = (k) => (e) => setDraft({ ...draft, [k]: e.target.value });
  const apply = (e) => { e.preventDefault(); setPage(1); setApplied(draft); };
  const clear = () => { setDraft(BLANK); setApplied(BLANK); setPage(1); };
  const active = Object.values(applied).some(Boolean);
  const columns = [
    { key: 'student', label: 'Student', render: (r) => <><b>{r.studentId}</b><div className="text-xs text-gray-500">{r.studentName}</div></> },
    { key: 'course', label: 'Course', render: (r) => <><b>{r.courseCode}</b><div className="text-xs text-gray-500">{r.courseName}</div></> },
    { key: 'advisor', label: 'Advisor', render: (r) => <>{r.advisorName || '—'}<div className="text-xs text-gray-500">{r.advisorEmail}</div></> },
    { key: 'status', label: 'Status', render: (r) => <Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge> },
    { key: 'createdAt', label: 'Submitted', render: (r) => fmtDate(r.createdAt) },
  ];
  return (
    <Page title="Mandatory-course removal requests" subtitle={role === 'COORDINATOR' ? 'Review advisors’ requests to remove a course from a student’s mandatory list.' : 'The requests you submitted and their status.'}
      actions={<Button variant="secondary" onClick={() => nav('/advising-workspace')}>Advising workspace</Button>}>
      <Card>
        <form className="flex flex-wrap items-end gap-3" onSubmit={apply} role="search">
          <label className="flex min-w-[240px] flex-1 flex-col gap-1 text-sm font-medium">Search<input className={inputClass} value={draft.q} onChange={set('q')} placeholder="Student, course or advisor" /></label>
          {role === 'COORDINATOR' && (
            <label className="flex flex-col gap-1 text-sm font-medium">Advisor
              <select className={inputClass} value={draft.advisor} onChange={set('advisor')}><option value="">All advisors</option>
                {(data?.advisors || []).filter((a) => a.email).map((a) => <option key={a.email} value={a.email}>{a.name || a.email}</option>)}</select></label>)}
          <label className="flex flex-col gap-1 text-sm font-medium">Status
            <select className={inputClass} value={draft.status} onChange={set('status')}><option value="">All</option><option>Pending</option><option>Approved</option><option>Rejected</option></select></label>
          <label className="flex flex-col gap-1 text-sm font-medium">Submitted from<input type="date" className={inputClass} value={draft.from} onChange={set('from')} /></label>
          <label className="flex flex-col gap-1 text-sm font-medium">Submitted to<input type="date" className={inputClass} value={draft.to} min={draft.from || undefined} onChange={set('to')} /></label>
          <Button type="submit">Apply</Button>
          <Button type="button" variant="tertiary" onClick={clear} disabled={!active && !Object.values(draft).some(Boolean)}>Clear</Button>
        </form>
        {active && <div className="mt-3 flex flex-wrap gap-2">{Object.entries(applied).filter(([, v]) => v).map(([k, v]) => <Badge key={k} tone="primary">{k}: {v}</Badge>)}</div>}
      </Card>
      <Alert tone="error">{error}</Alert>
      {loading && !data ? <p className="text-sm text-gray-500">Loading…</p> : data && (
        <Card>
          <Table columns={columns} rows={data.items} rowKey={(r) => r._id} onRowClick={(r) => nav(`/removal-requests/${r._id}`)}
            empty={active ? 'No requests match your search or filters.' : 'No removal requests yet.'} />
          <Pager page={data.page} totalPages={data.pages} total={data.total} onPage={setPage} />
        </Card>
      )}
    </Page>
  );
}

/* Req 68 (details) + 69 (approve / reject with response note) */
export function RemovalRequestDetailsPage({ role }) {
  const { id } = useParams();
  const nav = useNavigate();
  const { data: r, error, loading, reload } = useApi(`/advising/removal-requests/${id}`);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  const decide = async (decision) => {
    if (!note.trim()) { setMsg({ tone: 'error', text: 'Please write a response note before deciding.' }); return; }
    setBusy(decision); setMsg(null);
    try {
      await api.patch(`/advising/removal-requests/${id}/decision`, { decision, responseNote: note });
      setMsg({ tone: 'success', text: decision === 'Approved' ? 'Approved. The course was removed from the mandatory list and any unprocessed draft schedule.' : 'Rejected. The course remains mandatory.' });
      reload();
    } catch (e) { setMsg({ tone: 'error', text: errorMessage(e) }); } finally { setBusy(''); }
  };
  const back = <Button variant="secondary" onClick={() => nav('/removal-requests')}>Back to list</Button>;
  return (
    <Page title={r ? `${r.courseCode} removal request` : 'Removal request'} wide={false} actions={back}>
      {loading && !r && <p className="text-sm text-gray-500">Loading…</p>}
      <Alert tone="error">{error}</Alert>
      {r && (
        <>
          <Card title="Request" actions={<Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge>}>
            <Details rows={[
              ['Student', `${r.studentName || ''} (${r.studentId})`], ['Course', `${r.courseCode}${r.courseName ? ` · ${r.courseName}` : ''}`],
              ['Term', `${titleCase(r.season)} ${r.academicYear}`], ['Advisor', `${r.advisorName || ''} · ${r.advisorEmail}`],
              ['Case', REASON_LABEL[r.reasonType] || r.reasonType], ['Reason', r.reasonText], ['Submitted', fmtDate(r.createdAt)],
            ]} />
          </Card>
          {r.status === 'Pending' && role === 'COORDINATOR' ? (
            <Card title="Your decision">
              <label className="mb-3 flex flex-col gap-1 text-sm font-medium">Response note (required)
                <textarea className={`${inputClass} min-h-[90px]`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Explain your decision to the advisor" /></label>
              <p className="mb-3 text-xs text-gray-500">Approval removes the course from the mandatory list and any unprocessed draft schedule. Rejection leaves it mandatory.</p>
              {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
              <div className="flex gap-2"><Button disabled={!!busy} onClick={() => decide('Approved')}>Approve</Button><Button variant="danger" disabled={!!busy} onClick={() => decide('Rejected')}>Reject</Button></div>
            </Card>
          ) : r.status !== 'Pending' && (
            <Card title="Decision">
              <Details rows={[['Outcome', <Badge key="o" tone={STATUS_TONE[r.status]}>{r.status}</Badge>], ['Decided by', `${r.decidedBy?.name || r.decidedBy?.email || '—'} · ${fmtDate(r.decidedAt)}`], ['Response note', r.responseNote]]} />
              {msg && <div className="mt-3"><Alert tone={msg.tone}>{msg.text}</Alert></div>}
            </Card>
          )}
        </>
      )}
    </Page>
  );
}
