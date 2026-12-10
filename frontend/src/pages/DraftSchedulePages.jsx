// Person 4 (Sprint 2): the "Draft schedule" tab of an advising student, for the Advisor and the Coordinator.
//   Req 62 create an open draft (preferences shown)   Req 71 add an eligible course   Req 72 remove a non-mandatory course
//   Req 73 selected / allowed / extra / remaining hours   Req 74 save and continue later
//   Req 79 validation issues                            Req 80 mark Ready for Student Review
// Slot assignment (Req 75-78) is Person 5's part: the "Slots" button of a course opens DraftSlotPicker.jsx.
// Processing and reopening (Req 81-82, Person 5) are the "Process and reopen" card, DraftProcessCard.jsx.
// Sprint 3, Feature 1: the "AI schedule builder" card (AiScheduleBuilder.jsx) builds the draft from the student's wishes.
import { useRef, useCallback, useEffect, useState } from 'react';
import WeeklyCalendar from '../../../components/Offerings/WeeklyCalendar';
import '../../../components/Offerings/offerings.css';
import api, { errorMessage } from '../api/api';
import { Alert, Badge, Button, Card, ErrorText, Loading, Muted, StatusBadge, Table, fmtDateTime, inputClass, useApi } from '../ui';
import { DraftSlotPicker } from './DraftSlotPicker';
import { DraftProcessCard } from './DraftProcessCard';
import { AiScheduleBuilder } from './AiScheduleBuilder';

const BASE = '/draft-schedules';
const TYPE = { LECTURE: 'Lecture', TUTORIAL: 'Tutorial', LAB: 'Lab' };
const PREF = {
  PREFERRED_DAY: 'Preferred day', AVOIDED_DAY: 'Avoided day', DAY_OFF: 'Day off', PREFERRED_TIME_RANGE: 'Preferred time',
  AVOIDED_TIME_RANGE: 'Avoided time', PREFERRED_GROUP: 'Preferred group', NOTE: 'Note',
};

/** Runs one change and keeps { busy, ok, err }. `onDone` gets the server's new draft. */
function useAction(onDone) {
  const [state, setState] = useState({ busy: false, ok: '', err: '' });
  const run = useCallback(async (call, okText) => {
    setState({ busy: true, ok: '', err: '' });
    try {
      const { data } = await call();
      setState({ busy: false, ok: okText ?? '', err: '' });
      onDone?.(data);
      return data;
    } catch (error) {
      setState({ busy: false, ok: '', err: errorMessage(error) });
      return null;
    }
  }, [onDone]);
  return [state, run, setState];
}

/** Req 73: one number with its label (styleguide stat tile). */
const Stat = ({ label, value, danger = false }) => (
  <div className="rounded border border-gray-200 bg-gray-50 px-4 py-3">
    <div className="text-xs text-gray-600">{label}</div>
    <div className={`mt-0.5 text-2xl font-semibold tabular-nums ${danger ? 'text-error-text' : 'text-gray-900'}`}>{value}</div>
  </div>
);

function CreditHours({ c }) {
  return (
    <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Stat label="Selected" value={c.selected} />
      <Stat label={c.probation ? 'Allowed (probation)' : 'Allowed'} value={c.allowed} />
      <Stat label="Approved extra" value={c.extra} />
      <Stat label="Remaining" value={c.remaining} danger={c.remaining < 0} />
    </div>
  );
}

/** Req 58 / 62: the student's preferences, read-only, in priority order. */
function Preferences({ list }) {
  if (!list.length) return <Muted>The student has not submitted any scheduling preferences. That does not block the draft.</Muted>;
  return (
    <ol className="space-y-1 text-sm">
      {list.map((p, i) => <li key={i}><span className="text-gray-500">{p.priority}.</span> {PREF[p.type] ?? p.type}: <span className="font-medium">{p.value}</span></li>)}
    </ol>
  );
}

/** Req 79: blocking issues first, then warnings. */
function Issues({ issues }) {
  if (!issues.length) return <Alert tone="success">No validation issues. The schedule can be marked Ready for Student Review.</Alert>;
  const blocking = issues.filter((i) => i.blocking);
  const warnings = issues.filter((i) => !i.blocking);
  return (
    <>
      {blocking.length > 0 && (
        <Alert tone="error">
          <p className="font-medium">{blocking.length} blocking issue{blocking.length === 1 ? '' : 's'}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">{blocking.map((i, k) => <li key={k}><span className="font-medium">{i.label}:</span> {i.message}</li>)}</ul>
        </Alert>
      )}
      {warnings.length > 0 && (
        <Alert tone="warning">
          <p className="font-medium">Warnings (do not block)</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">{warnings.map((i, k) => <li key={k}>{i.message}</li>)}</ul>
        </Alert>
      )}
    </>
  );
}

/** Req 71: the courses that can be added now; the others behind a toggle, with the reason. */
function AddCourses({ studentRef, termId, version, editable, onChanged }) {
  const list = useApi(`${BASE}/${studentRef}/eligible-courses`, { termId, v: version });
  const [showOthers, setShowOthers] = useState(false);
  const [state, run] = useAction(onChanged);
  if (list.loading && !list.data) return <Loading />;
  if (list.error) return <ErrorText>{list.error}</ErrorText>;
  const d = list.data;
  const add = (c) => run(() => api.post(`${BASE}/${studentRef}/courses`, { courseCode: c.course_code, version, termId }), `${c.course_code} was added.`);
  return (
    <>
      <ErrorText>{state.err}</ErrorText>
      <Alert tone="success">{state.ok}</Alert>
      <Table rowKey={(c) => c.course_code} rows={d.eligible} empty="No other course can be added right now."
        columns={[
          { key: 'course_code', label: 'Code', className: 'font-mono whitespace-nowrap' },
          { key: 'course_name', label: 'Course' },
          { key: 'credit_hours', label: 'Hours' },
          { key: 'type', label: 'Type', render: (c) => <Badge>{c.course_type}</Badge> },
          { key: 'add', label: '', className: 'text-right', render: (c) => <Button variant="secondary" disabled={!editable || state.busy} onClick={() => add(c)}>Add</Button> },
        ]} />
      {d.not_eligible.length > 0 && (
        <div className="mt-3">
          <Button variant="tertiary" onClick={() => setShowOthers((s) => !s)}>{showOthers ? 'Hide' : 'Show'} {d.not_eligible.length} course{d.not_eligible.length === 1 ? '' : 's'} that cannot be added</Button>
          {showOthers && (
            <Table rowKey={(c) => c.course_code} rows={d.not_eligible}
              columns={[
                { key: 'course_code', label: 'Code', className: 'font-mono whitespace-nowrap' },
                { key: 'course_name', label: 'Course' },
                { key: 'reason', label: 'Why not', className: 'text-gray-600' },
              ]} />
          )}
        </div>
      )}
    </>
  );
}

export function DraftSchedulePanel({ studentRef, onStatusChange }) {
  const [termId, setTermId] = useState('');
  const view = useApi(`${BASE}/${studentRef}`, termId ? { termId } : undefined);
  const [data, setData] = useState(null);
  const [notes, setNotes] = useState('');
  const [slotsFor, setSlotsFor] = useState(null); // course code whose slots are open (Req 75-78)
  useEffect(() => { setTermId(''); setSlotsFor(null); }, [studentRef]);
  useEffect(() => { if (view.data) { setData(view.data); setNotes(view.data.draft?.notes ?? ''); } }, [view.data]);
  // When an action here changes the student's workflow status (draft created, ready for review, processed, ...), tell
  // the page around it, so the student's details and the list above show the new status without a reload.
  const lastStatus = useRef(null);
  useEffect(() => {
    const status = data?.workflow_status;
    if (!status) return;
    if (lastStatus.current && lastStatus.current !== status) onStatusChange?.(status);
    lastStatus.current = status;
  }, [data?.workflow_status]); // eslint-disable-line react-hooks/exhaustive-deps
  const apply = useCallback((d) => { if (d?.term) { setData(d); setNotes(d.draft?.notes ?? ''); } }, []);
  const [state, run, setState] = useAction(apply);
  // A change made from "Add a course" shows its own message there, so the old one up here is cleared.
  const applyFromAdd = useCallback((d) => { apply(d); setState({ busy: false, ok: '', err: '' }); }, [apply, setState]);

  if (view.loading && !data) return <Loading />;
  if (view.error) return <ErrorText>{view.error}</ErrorText>;
  if (!data) return null;
  const d = data.draft;
  const tid = data.term.id;
  const body = (extra) => ({ termId: tid, version: d?.version, ...extra });

  const header = (
    <div className="flex items-center gap-2">
      {data.terms.length > 1 && (
        <select className={inputClass} aria-label="Term" value={tid} onChange={(e) => setTermId(e.target.value)}>
          {data.terms.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      )}
      <StatusBadge status={data.workflow_status} />
    </div>
  );

  // ---- Req 62: no draft yet
  if (!d) {
    return (
      <Card title={`Draft schedule · ${data.term.name}`} actions={header}>
        <ErrorText>{state.err}</ErrorText>
        {data.can_create
          ? <p className="mb-4 text-sm text-gray-700">There is no schedule for {data.term.name} yet. Create an open draft, then add the courses.</p>
          : data.can_change === false
            ? <Alert tone="info">There is no schedule for {data.term.name} yet. Only the student's assigned Advisor or a Coordinator can create it.</Alert>
            : <Alert tone="warning">A new draft cannot be created while the schedule is “{data.workflow_status}”.</Alert>}
        <h3 className="mb-2 text-sm font-semibold text-gray-900">Scheduling preferences</h3>
        <div className="mb-4"><Preferences list={data.preferences} /></div>
        {data.can_change !== false && (
          <Button disabled={!data.can_create || state.busy} onClick={() => run(() => api.post(`${BASE}/${studentRef}`, { termId: tid }), 'Draft created.')}>
            Create draft schedule
          </Button>
        )}
      </Card>
    );
  }

  const slots = d.courses.flatMap((c) => c.slots.map((s) => ({ ...s, course_code: c.course_code, course_name: c.course_name })));
  const remove = (c) => {
    if (!window.confirm(`Remove ${c.course_code} from the draft? Its assigned slots give their seats back.`)) return;
    run(() => api.delete(`${BASE}/${studentRef}/courses/${encodeURIComponent(c.course_code)}`, { params: { termId: tid, version: d.version } }), `${c.course_code} was removed.`);
  };
  const markReady = () => {
    if (!window.confirm('Mark this schedule Ready for Student Review? The student will see it read-only and can then request slot changes. It can no longer be edited here.')) return;
    run(() => api.post(`${BASE}/${studentRef}/ready-for-review`, body()), 'The schedule is now Ready for Student Review. The student was notified.');
  };

  return (
    <div>
      <Card title={`Draft schedule · ${data.term.name}`}
        actions={header}>
        <p className="mb-3 text-xs text-gray-600">
          Last saved {fmtDateTime(d.last_saved_at)}{d.last_saved_by ? ` by ${d.last_saved_by}` : ''} · version {d.version}
        </p>
        <ErrorText>{state.err}</ErrorText>
        <Alert tone="success">{state.ok}</Alert>
        {!d.editable && (
          <Alert tone="info">
            {data.can_change === false
              ? 'Only the student\'s assigned Advisor or a Coordinator can change this schedule, so it is read-only here.'
              : `The schedule is “${data.workflow_status}”, so it is read-only here.`}
          </Alert>
        )}
        <CreditHours c={d.credit_hours} />

        <h3 className="mb-2 text-sm font-semibold text-gray-900">Courses</h3>
        <Table rowKey={(c) => c.course_code} rows={d.courses} empty="No courses yet. Add mandatory courses first, then eligible courses below."
          columns={[
            { key: 'course_code', label: 'Code', className: 'font-mono whitespace-nowrap' },
            { key: 'course_name', label: 'Course', render: (c) => (
              <>
                {c.course_name}
                <div className="mt-1 flex flex-wrap gap-1">
                  {c.mandatory && <Badge tone="amber">Mandatory</Badge>}
                  {c.from_extra_hours && <Badge tone="purple">Extra hours</Badge>}
                  {!c.is_published && <Badge tone="red">Not published</Badge>}
                </div>
              </>
            ) },
            { key: 'credit_hours', label: 'Hours' },
            { key: 'slots', label: 'Slots', render: (c) => (
              <div className="text-xs">
                {c.slots.map((s) => <div key={s.slot_id}>{s.label}</div>)}
                {c.missing_slot_types.length > 0 && <div className="text-error-text">Missing: {c.missing_slot_types.map((t) => TYPE[t]).join(', ')}</div>}
              </div>
            ) },
            { key: 'remove', label: '', className: 'text-right', render: (c) => (
              <div className="flex flex-wrap items-center justify-end gap-1">
                <Button variant="secondary" disabled={state.busy} onClick={() => setSlotsFor(c.course_code)}>
                  {!d.editable ? 'View slots' : c.slots.length ? 'Slots' : 'Assign slots'}
                </Button>
                {c.can_remove
                  ? <Button variant="tertiary" disabled={!d.editable || state.busy} onClick={() => remove(c)}>Remove</Button>
                  : <span className="text-xs text-gray-500">{c.remove_blocked_reason}</span>}
              </div>
            ) },
          ]} />
      </Card>

      {d.editable && <AiScheduleBuilder studentRef={studentRef} termId={tid} version={d.version} onApplied={applyFromAdd} />}

      {slotsFor && d.courses.some((c) => c.course_code === slotsFor) && (
        <DraftSlotPicker key={slotsFor} studentRef={studentRef} termId={tid} courseCode={slotsFor} version={d.version}
          onChanged={applyFromAdd} onClose={() => setSlotsFor(null)} />
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <Card title="Validation" actions={<Badge tone={d.blocking_issues ? 'red' : d.issues.length ? 'amber' : 'green'}>{d.blocking_issues ? `${d.blocking_issues} blocking`
          : d.issues.length ? `Valid · ${d.issues.length} warning${d.issues.length === 1 ? '' : 's'}` : 'Valid'}</Badge>}>
          <Issues issues={d.issues} />
          <div className="flex flex-wrap items-center gap-3">
            <Button disabled={!d.editable || Boolean(d.ready_blocker) || state.busy} onClick={markReady}>Mark Ready for Student Review</Button>
            {d.ready_blocker && d.editable && <span className="text-xs text-gray-600">{d.ready_blocker}</span>}
          </div>
        </Card>
        <Card title="Scheduling preferences"><Preferences list={data.preferences} /></Card>
      </div>

      <DraftProcessCard studentRef={studentRef} termId={tid} version={d.version} status={data.workflow_status} onChanged={applyFromAdd} />

      <Card title="Weekly view">
        <div className="overflow-x-auto"><WeeklyCalendar slots={slots} emptyText="No slots assigned yet" /></div>
      </Card>

      {d.editable && (
        <Card title="Add a course">
          <AddCourses studentRef={studentRef} termId={tid} version={d.version} editable={d.editable} onChanged={applyFromAdd} />
        </Card>
      )}

      <Card title="Notes and save">
        <textarea className={`${inputClass} mb-3 w-full`} rows={3} maxLength={1000} value={notes} disabled={!d.editable}
          onChange={(e) => setNotes(e.target.value)} placeholder="Working notes for this draft (only staff see them)" aria-label="Draft notes" />
        <Button variant="secondary" disabled={!d.editable || state.busy}
          onClick={() => run(() => api.put(`${BASE}/${studentRef}`, body({ notes })), 'Draft saved. You can continue editing it later.')}>
          Save draft
        </Button>
      </Card>
    </div>
  );
}
