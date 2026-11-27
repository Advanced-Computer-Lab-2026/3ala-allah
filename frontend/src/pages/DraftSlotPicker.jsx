// Person 5 (Sprint 2): the slots of one course in an advising student's draft schedule. Opened from the "Slots"
// button of a course in the Draft schedule tab (DraftSchedulePages.jsx).
//   Req 75 view the course's lecture, tutorial and lab slots with their remaining capacities
//   Req 76 assign the slots   Req 77 change an assigned slot   Req 78 remove an assigned slot
// The server checks overlaps and seats again inside one transaction, so a seat taken a moment ago is refused there.
import { useEffect, useRef, useState } from 'react';
import api, { errorMessage } from '../api/api';
import { Alert, Badge, Button, Card, ErrorText, Loading, Table, titleCase, useApi } from '../ui';

const BASE = '/draft-schedules';

const Seats = ({ s }) => (
  <>
    <span className={s.is_full ? 'font-medium text-error-text' : 'text-gray-900'}>{s.is_full ? 'Full' : `${s.remaining_capacity} left`}</span>
    <div className="text-xs text-gray-500">{s.assigned_count} of {s.max_capacity} taken</div>
  </>
);

const Overlaps = ({ s }) => (s.clashes.length === 0
  ? <span className="text-gray-500">None</span>
  : (
    <ul className="space-y-0.5 text-warning-text">
      {s.clashes.map((c) => <li key={`${c.course_code}${c.type}${c.group_number}`}>{c.course_code} {c.type_label.toLowerCase()} <span className="text-xs">· {c.start_time}–{c.end_time}</span></li>)}
    </ul>
  ));

function State({ s, chosen }) {
  if (s.assigned) return <Badge tone="primary">Assigned</Badge>;
  if (chosen) return <Badge tone="blue">Selected</Badge>;
  if (s.can_assign) return <Badge tone="green">Available</Badge>;
  if (s.is_full && s.clashes.length) return <Badge tone="red">Full · overlap</Badge>;
  if (s.is_full) return <Badge tone="red">No seats</Badge>;
  if (s.clashes.length) return <Badge tone="amber">Overlap</Badge>;
  return <Badge>Unavailable</Badge>;
}

/**
 * `studentRef`, `termId`, `courseCode` name the course; `version` is the draft's version (the list reloads when it
 * moves). `onChanged(draft)` receives the server's new draft after a change; `onClose` hides the picker.
 */
export function DraftSlotPicker({ studentRef, termId, courseCode, version, onChanged, onClose }) {
  const view = useApi(`${BASE}/${studentRef}/courses/${encodeURIComponent(courseCode)}/slots`, { termId, v: version });
  const [choice, setChoice] = useState({}); // type -> slot id picked in this form
  const [state, setState] = useState({ busy: false, ok: '', err: '' });
  const ref = useRef(null);
  useEffect(() => { ref.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }); }, [courseCode]);
  // A fresh list (after a change, or another course) starts from what is assigned.
  useEffect(() => { setChoice({}); }, [view.data]);

  const d = view.data;
  const changed = d ? d.types.filter((t) => choice[t.type] && choice[t.type] !== t.assigned_slot_id) : [];
  const nothingAssigned = d ? d.types.every((t) => !t.assigned_slot_id) : true;

  const call = async (fn, okText) => {
    setState({ busy: true, ok: '', err: '' });
    try {
      const { data } = await fn();
      setState({ busy: false, ok: okText, err: '' });
      onChanged?.(data);
    } catch (error) {
      // Seats or the timetable may have changed since the list was loaded: show the latest picture.
      setState({ busy: false, ok: '', err: errorMessage(error) });
      view.reload();
    }
  };
  const save = () => call(
    () => api.put(`${BASE}/${studentRef}/courses/${encodeURIComponent(courseCode)}/slots`, { slotIds: changed.map((t) => choice[t.type]), version, termId }),
    `${nothingAssigned ? 'Slots assigned' : 'Slots saved'} for ${courseCode}. The seats were updated.`,
  );
  const remove = (s) => {
    if (!window.confirm(`Remove ${courseCode} ${s.label} from the student's schedule? Its seat goes back.`)) return;
    call(() => api.delete(`${BASE}/${studentRef}/courses/${encodeURIComponent(courseCode)}/slots/${encodeURIComponent(s.slot_id)}`, { params: { version, termId } }),
      `${courseCode} ${s.type_label.toLowerCase()} ${s.group_number} was removed. Its seat went back.`);
  };

  return (
    <div ref={ref} className="scroll-mt-28">
      <Card title={d ? `Slots · ${d.course.code}${d.course.name ? ` ${d.course.name}` : ''}` : `Slots · ${courseCode}`}
        actions={<Button variant="ghost" onClick={onClose}>Close</Button>}>
        {view.loading && !d && <Loading />}
        <ErrorText>{view.error}</ErrorText>
        <ErrorText>{state.err}</ErrorText>
        <Alert tone="success">{state.ok}</Alert>
        {d && (
          <>
            <p className="mb-3 text-sm text-gray-600">
              {d.editable
                ? 'Pick one slot of each kind. Remaining seats are live. A slot that is full or overlaps the student\'s other classes cannot be picked; seats and overlaps are checked again when you save.'
                : `The schedule is "${d.workflow_status}", so its slots are read-only here.`}
            </p>
            {!d.is_published && <Alert tone="warning">The {d.course.code} offering is not published, so its slots cannot be assigned yet.</Alert>}

            {d.types.map((t) => {
              const picked = choice[t.type] ?? t.assigned_slot_id;
              return (
                <div key={t.type} className="mb-5">
                  <div className="mb-2 flex flex-wrap items-baseline gap-2">
                    <h3 className="text-sm font-semibold text-gray-900">{t.type_label}</h3>
                    {!t.assigned_slot_id && <span className="text-xs font-medium text-error-text">Not assigned yet</span>}
                  </div>
                  <Table rowKey={(s) => s.slot_id} rows={t.slots} selectedKey={picked}
                    columns={[
                      { key: 'pick', label: <span className="sr-only">Choose</span>, className: 'w-8', render: (s) => (
                        <input type="radio" name={`slot-${t.type}`} className="h-4 w-4 accent-primary-600 disabled:cursor-not-allowed"
                          checked={picked === s.slot_id} disabled={!d.editable || state.busy || (!s.assigned && !s.can_assign)}
                          onChange={() => setChoice((c) => ({ ...c, [t.type]: s.slot_id }))}
                          aria-label={`Choose ${t.type_label} ${s.group_number}`} title={s.blocked_reason ?? undefined} />
                      ) },
                      { key: 'group', label: 'Group', className: 'w-28 whitespace-nowrap', render: (s) => `${t.type_label} ${s.group_number}` },
                      { key: 'time', label: 'Day and time', className: 'w-48 whitespace-nowrap', render: (s) => `${titleCase(s.day)} ${s.start_time}–${s.end_time}` },
                      { key: 'room', label: 'Room', className: 'w-20' },
                      { key: 'seats', label: 'Remaining capacity', className: 'w-36 whitespace-nowrap', render: (s) => <Seats s={s} /> },
                      { key: 'overlaps', label: 'Overlaps', render: (s) => <Overlaps s={s} /> },
                      { key: 'state', label: '', className: 'w-32', render: (s) => <State s={s} chosen={picked === s.slot_id && !s.assigned} /> },
                      { key: 'remove', label: '', className: 'w-24 text-right', render: (s) => (s.assigned && d.editable
                        ? <Button variant="tertiary" disabled={state.busy} onClick={() => remove(s)}>Remove</Button> : null) },
                    ]} />
                </div>
              );
            })}

            {d.editable && (
              <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 pt-4">
                <Button disabled={state.busy || changed.length === 0} onClick={save}>
                  {state.busy ? 'Saving…' : nothingAssigned ? 'Assign slots' : 'Save slot changes'}
                </Button>
                {changed.length > 0 && <Button variant="secondary" disabled={state.busy} onClick={() => setChoice({})}>Undo selection</Button>}
                <span className="text-xs text-gray-500">
                  {changed.length === 0 ? 'Pick a slot above to assign or change it.'
                    : `${changed.length} kind${changed.length === 1 ? '' : 's'} will change: ${changed.map((t) => t.type_label.toLowerCase()).join(', ')}.`}
                </span>
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
