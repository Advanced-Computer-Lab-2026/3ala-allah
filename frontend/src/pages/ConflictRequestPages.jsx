// Sprint 3, Feature 5: One-Time Conflict Request.
//   StudentConflictsPage  any student: click a class on the weekly schedule, pick the one date, give the reason and
//                         proof, and ask to attend another group that week, get a make-up session, or be excused.
//   ConflictReviewPage    Advisor (own advising students) and Coordinator (everyone): see the request and the proof
//                         on one screen and approve or reject it on the spot.
// Only that one date is affected; the regular schedule never changes (unlike a slot change, Req 40-48).
import { useEffect, useState } from 'react';
import api, { errorMessage } from '../api/api';
import WeeklyCalendar from '../../../components/Offerings/WeeklyCalendar';
import {
  Alert, Badge, Button, Card, Details, ErrorText, Loading, Muted, OkText, Page, Table, Tabs, fmtDate, fmtDateTime, inputClass, titleCase, useApi,
} from '../ui';

const REASON_LABEL = { EVALUATION: 'Evaluation in another course (quiz, assignment)', EXAM: 'Exam in another course', MEDICAL: 'Medical', OTHER: 'Other' };
const ACTION_LABEL = { ATTEND_OTHER_GROUP: 'Attend another group that week', MAKEUP_SESSION: 'A make-up session', EXCUSED_ABSENCE: 'An excused absence' };
const STATUS_TONE = { Pending: 'amber', Approved: 'green', Rejected: 'red', Withdrawn: 'gray' };
const TYPE = { LECTURE: 'Lecture', TUTORIAL: 'Tutorial', LAB: 'Lab' };
const MAX_BYTES = 2 * 1024 * 1024;
const FILE_TYPES = ['application/pdf', 'image/png', 'image/jpeg'];

const classText = (s) => `${TYPE[s.type] ?? s.type} ${s.group_number} · ${titleCase(s.day)} ${s.start_time}–${s.end_time}${s.room ? ` · ${s.room}` : ''}`;
const dayText = (d) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
const StatusPill = ({ status }) => <Badge tone={STATUS_TONE[status]}>{status}</Badge>;

/** The next few dates (YYYY-MM-DD) on the class's weekday within the teaching period, from today. */
function upcomingDates(day, term, count = 8) {
  const js = { SUNDAY: 0, MONDAY: 1, TUESDAY: 2, WEDNESDAY: 3, THURSDAY: 4, SATURDAY: 6 }[day];
  if (js === undefined) return [];
  const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
  const end = term?.teaching_end ? new Date(term.teaching_end).toISOString().slice(0, 10) : null;
  const start = term?.teaching_start ? new Date(term.teaching_start).toISOString().slice(0, 10) : null;
  const d = new Date(`${(start && start > todayStr) ? start : todayStr}T00:00:00Z`);
  const out = [];
  for (let i = 0; i < 120 && out.length < count; i += 1) {
    const s = d.toISOString().slice(0, 10);
    if (end && s > end) break;
    if (d.getUTCDay() === js) out.push(s);
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

function readFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(new Error('Could not read the file.'));
    reader.readAsDataURL(file);
  });
}

function ConflictForm({ options, slot, onDone }) {
  const dates = upcomingDates(slot.day, options.term);
  const [date, setDate] = useState(dates[0] ?? '');
  const [reason, setReason] = useState('EVALUATION');
  const [details, setDetails] = useState('');
  const [action, setAction] = useState('ATTEND_OTHER_GROUP');
  const [altId, setAltId] = useState('');
  const [file, setFile] = useState(null);
  const [alts, setAlts] = useState({ list: [], loading: false, error: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!date) return undefined;
    let live = true;
    setAlts({ list: [], loading: true, error: '' });
    setAltId('');
    api.get('/conflict-requests/alternatives', { params: { slot_id: slot.slot_id, date } })
      .then(({ data }) => { if (live) setAlts({ list: data.alternatives, loading: false, error: '' }); })
      .catch((err) => { if (live) setAlts({ list: [], loading: false, error: errorMessage(err) }); });
    return () => { live = false; };
  }, [slot.slot_id, date]);

  function pickFile(e) {
    const f = e.target.files?.[0] ?? null;
    setError('');
    if (f && !FILE_TYPES.includes(f.type)) { setError('The proof must be a PDF, PNG or JPG file.'); setFile(null); return; }
    if (f && f.size > MAX_BYTES) { setError('The proof file must be 2 MB or smaller.'); setFile(null); return; }
    setFile(f);
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!file) { setError('Attach proof of the conflict (a PDF, PNG or JPG file).'); return; }
    if (action === 'ATTEND_OTHER_GROUP' && !altId) { setError('Choose the other group you want to attend.'); return; }
    setBusy(true);
    try {
      await api.post('/conflict-requests', {
        slot_id: slot.slot_id, session_date: date, reason_type: reason, reason_details: details, requested_action: action,
        alternative_slot_id: action === 'ATTEND_OTHER_GROUP' ? altId : undefined,
        evidence: { file_name: file.name, mime_type: file.type, data_base64: await readFile(file) },
      });
      onDone(`Request sent for ${slot.course_code} on ${dayText(date)}. You will get a notification when it is decided.`);
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  }

  const label = 'mb-1 block text-sm font-medium text-gray-700';
  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="rounded border border-primary-600 bg-primary-50 px-3 py-2 text-sm text-gray-900">
        <b className="font-mono">{slot.course_code}</b> {slot.course_name} · {classText(slot)}
      </div>
      <div>
        <label className={label} htmlFor="cr-date">Which date? (only this one session)</label>
        {dates.length === 0 ? <Muted>No more sessions of this class this term.</Muted> : (
          <select id="cr-date" className={`${inputClass} w-full`} value={date} onChange={(e) => setDate(e.target.value)}>
            {dates.map((d) => <option key={d} value={d}>{dayText(d)}</option>)}
          </select>
        )}
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className={label} htmlFor="cr-reason">Reason</label>
          <select id="cr-reason" className={`${inputClass} w-full`} value={reason} onChange={(e) => setReason(e.target.value)}>
            {options.reason_types.map((r) => <option key={r} value={r}>{REASON_LABEL[r] ?? r}</option>)}
          </select>
        </div>
        <div>
          <label className={label} htmlFor="cr-file">Proof (PDF, PNG or JPG, up to 2 MB)</label>
          <input id="cr-file" type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" onChange={pickFile}
            className="block w-full text-sm text-gray-700 file:mr-3 file:rounded file:border file:border-gray-300 file:bg-white file:px-3 file:py-1.5 file:text-sm" />
        </div>
      </div>
      <div>
        <label className={label} htmlFor="cr-details">Details</label>
        <textarea id="cr-details" rows={3} maxLength={500} required className={`${inputClass} w-full`} value={details}
          placeholder="e.g. CSEN 702 quiz 2 is at the same time (announced on the course page, screenshot attached)."
          onChange={(e) => setDetails(e.target.value)} />
      </div>
      <fieldset>
        <legend className={label}>What are you asking for?</legend>
        <div className="space-y-1.5">
          {options.requested_actions.map((a) => (
            <label key={a} className="flex items-center gap-2 text-sm text-gray-800">
              <input type="radio" name="cr-action" value={a} checked={action === a} onChange={() => setAction(a)} />
              {ACTION_LABEL[a] ?? a}
            </label>
          ))}
        </div>
      </fieldset>
      {action === 'ATTEND_OTHER_GROUP' && (
        <div>
          <p className={label}>Other {TYPE[slot.type]?.toLowerCase()} groups that week that do not clash with your schedule</p>
          {alts.loading && <Loading />}
          <ErrorText>{alts.error}</ErrorText>
          {!alts.loading && !alts.error && alts.list.length === 0 && (
            <Alert tone="warning">No other group fits your schedule that week. Ask for a make-up session or an excused absence instead.</Alert>
          )}
          <div className="space-y-1.5">
            {alts.list.map((a) => (
              <label key={a.slot_id} className={`flex cursor-pointer items-center justify-between gap-3 rounded border px-3 py-2 text-sm ${altId === a.slot_id ? 'border-primary-600 bg-primary-50' : 'border-gray-200 hover:border-gray-400'}`}>
                <span className="flex items-center gap-2">
                  <input type="radio" name="cr-alt" value={a.slot_id} checked={altId === a.slot_id} onChange={() => setAltId(a.slot_id)} />
                  <span><b>Group {a.group_number}</b> · {dayText(a.date)} {a.start_time}–{a.end_time} · {a.room}</span>
                </span>
                <Badge tone={a.seats_left > 0 ? 'green' : 'amber'}>{a.seats_left > 0 ? `${a.seats_left} seats free` : 'Room full'}</Badge>
              </label>
            ))}
          </div>
        </div>
      )}
      <ErrorText>{error}</ErrorText>
      <Button type="submit" disabled={busy || !date}>{busy ? 'Sending…' : 'Send request'}</Button>
    </form>
  );
}

function MyRequests({ rows, reload }) {
  const [error, setError] = useState('');
  async function withdraw(id) {
    if (!window.confirm('Withdraw this request?')) return;
    setError('');
    try { await api.post(`/conflict-requests/${id}/withdraw`, {}); reload(); } catch (err) { setError(errorMessage(err)); }
  }
  return (
    <Card title="My conflict requests">
      <ErrorText>{error}</ErrorText>
      <Table rowKey={(r) => r._id} rows={rows} empty="You have not reported a conflict yet." columns={[
        { key: 'course', label: 'Class', render: (r) => <><span className="font-mono">{r.course_code}</span><div className="text-xs text-gray-500">{classText(r.slot)}</div></> },
        { key: 'date', label: 'Date', render: (r) => dayText(r.session_date) },
        { key: 'action', label: 'Asked for', render: (r) => <>{ACTION_LABEL[r.requested_action]}{r.alternative && <div className="text-xs text-gray-500">Group {r.alternative.group_number} · {dayText(r.alternative.date)} {r.alternative.start_time}</div>}</> },
        { key: 'status', label: 'Status', render: (r) => <><StatusPill status={r.status} />{r.decision_note && <div className="mt-1 text-xs text-gray-600">{r.decision_note}</div>}</> },
        { key: 'proof', label: 'Proof', render: (r) => <a className="text-sm text-primary-700 hover:underline" href={`/api/conflict-requests/${r._id}/evidence`} target="_blank" rel="noreferrer">{r.evidence.file_name}</a> },
        { key: 'x', label: '', render: (r) => r.status === 'Pending' && <Button variant="secondary" onClick={() => withdraw(r._id)}>Withdraw</Button> },
      ]} />
    </Card>
  );
}

export function StudentConflictsPage() {
  const options = useApi('/conflict-requests/options');
  const mine = useApi('/conflict-requests/mine');
  const [slot, setSlot] = useState(null);
  const [ok, setOk] = useState('');

  const done = (message) => { setOk(message); setSlot(null); mine.reload(); };
  return (
    <Page title="Class conflicts"
      subtitle="Have an evaluation or another conflict at the same time as one of your classes? Report it for that one date with proof, and your Advisor or a Coordinator decides on the spot. Your regular schedule does not change.">
      <OkText>{ok}</OkText>
      {options.loading && <Loading />}
      {options.error && <Card><Muted>{options.error}</Muted></Card>}
      {options.data && (
        <div>
          <Card title="1. Click the class you cannot attend">
            <div className="overflow-x-auto">
              <WeeklyCalendar slots={options.data.slots} selectedId={slot?.slot_id} onSlotClick={(s) => { setOk(''); setSlot(s); }} />
            </div>
            <label className="mt-3 block text-xs text-gray-500" htmlFor="cr-slot">Or choose it from the list</label>
            <select id="cr-slot" className={`${inputClass} mt-1 w-full`} value={slot?.slot_id ?? ''}
              onChange={(e) => { setOk(''); setSlot(options.data.slots.find((s) => s.slot_id === e.target.value) ?? null); }}>
              <option value="">Choose a class…</option>
              {options.data.slots.map((s) => <option key={s.slot_id} value={s.slot_id}>{s.course_code} · {classText(s)}</option>)}
            </select>
          </Card>
          <Card title="2. Tell us about the conflict">
            {slot ? <ConflictForm key={slot.slot_id} options={options.data} slot={slot} onDone={done} /> : <Muted>Select a class on your schedule first.</Muted>}
          </Card>
        </div>
      )}
      {mine.data && <MyRequests rows={mine.data} reload={mine.reload} />}
    </Page>
  );
}

function Evidence({ request }) {
  const url = `/api/conflict-requests/${request._id}/evidence`;
  return request.evidence.mime_type.startsWith('image/')
    ? <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={`Proof: ${request.evidence.file_name}`} className="max-h-80 rounded border border-gray-200" /></a>
    : (
      <div className="space-y-2">
        <iframe title="Proof" src={url} className="h-80 w-full rounded border border-gray-200" />
        <a href={url} target="_blank" rel="noreferrer" className="text-sm text-primary-700 hover:underline">Open {request.evidence.file_name}</a>
      </div>
    );
}

function Decision({ request, onDecided }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function decide(decision) {
    setBusy(true); setError('');
    try {
      const { data } = await api.post(`/conflict-requests/${request._id}/decision`, { decision, note });
      onDecided(data);
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  }
  return (
    <div className="mt-4 border-t border-gray-200 pt-4">
      <label className="mb-1 block text-sm font-medium text-gray-700" htmlFor="cr-note">Note to the student (required when rejecting)</label>
      <textarea id="cr-note" rows={2} maxLength={500} className={`${inputClass} mb-3 w-full`} value={note} onChange={(e) => setNote(e.target.value)} />
      <ErrorText>{error}</ErrorText>
      <div className="flex gap-2">
        <Button disabled={busy} onClick={() => decide('APPROVE')}>Approve</Button>
        <Button variant="danger" disabled={busy} onClick={() => decide('REJECT')}>Reject</Button>
      </div>
    </div>
  );
}

export function ConflictReviewPage() {
  const [status, setStatus] = useState('Pending');
  const { data, error, loading, reload } = useApi('/conflict-requests', { status });
  const [selected, setSelected] = useState(null);
  const [ok, setOk] = useState('');
  const current = data?.find((r) => r._id === selected) ?? null;

  return (
    <Page title="Class conflict requests"
      subtitle="One-time requests to miss a single class session because of a conflict, with the student's proof. Approve or reject them here.">
      <Tabs active={status} onChange={(s) => { setStatus(s); setSelected(null); setOk(''); }}
        tabs={['Pending', 'Approved', 'Rejected', 'Withdrawn', 'all'].map((s) => ({ id: s, label: s === 'all' ? 'All' : s }))} />
      <OkText>{ok}</OkText>
      {loading && <Loading />}
      <ErrorText>{error}</ErrorText>
      {data && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_1.1fr]">
          <Card title={`${data.length} request${data.length === 1 ? '' : 's'}`}>
            <Table rowKey={(r) => r._id} rows={data} selectedKey={selected} onRowClick={(r) => { setSelected(r._id); setOk(''); }}
              empty="No requests here." columns={[
                { key: 'student', label: 'Student', render: (r) => <>{r.student.full_name}<div className="text-xs text-gray-500">{r.student.guc_student_id} · {titleCase(r.student_type)}</div></> },
                { key: 'class', label: 'Class', render: (r) => <><span className="font-mono">{r.course_code}</span><div className="text-xs text-gray-500">{TYPE[r.slot.type]} {r.slot.group_number}</div></> },
                { key: 'date', label: 'Date', render: (r) => dayText(r.session_date) },
                { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status} /> },
              ]} />
          </Card>
          <Card title={current ? `${current.course_code} on ${dayText(current.session_date)}` : 'Request details'}
            actions={current && <StatusPill status={current.status} />}>
            {!current ? <Muted>Select a request to see the details and the proof.</Muted> : (
              <>
                <Details rows={[
                  ['Student', <>{current.student.full_name} ({current.student.guc_student_id})<div className="text-xs text-gray-500">{current.student.guc_email}</div></>],
                  ['Class to miss', `${current.course_code} ${current.course_name ?? ''} · ${classText(current.slot)}`],
                  ['Date', dayText(current.session_date)],
                  ['Reason', REASON_LABEL[current.reason_type]],
                  ['Details', current.reason_details],
                  ['Asked for', current.alternative
                    ? `${ACTION_LABEL[current.requested_action]}: group ${current.alternative.group_number}, ${dayText(current.alternative.date)} ${current.alternative.start_time}–${current.alternative.end_time}, ${current.alternative.room}`
                    : ACTION_LABEL[current.requested_action]],
                  ['Submitted', fmtDateTime(current.created_at)],
                  current.decided_at && ['Decided', `${fmtDate(current.decided_at)} by ${current.reviewer?.full_name ?? '—'}`],
                  current.decision_note && ['Note', current.decision_note],
                ]} />
                <h3 className="mb-2 mt-4 text-sm font-semibold text-gray-700">Proof</h3>
                <Evidence request={current} />
                {current.status === 'Pending' && (
                  <Decision key={current._id} request={current} onDecided={(r) => { setOk(`Request ${r.status.toLowerCase()}. The student has been notified.`); reload(); }} />
                )}
              </>
            )}
          </Card>
        </div>
      )}
    </Page>
  );
}
