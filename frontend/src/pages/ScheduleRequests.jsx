import { useState } from 'react';
import WeeklyCalendar from '../../../components/Offerings/WeeklyCalendar';
import api, { errorMessage } from '../api/api';
import { Badge, Card, ErrorText, Loading, Muted, fmtDateTime, useApi } from '../ui';

const button = 'rounded bg-primary-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-50';
const input = 'rounded border border-gray-300 px-3 py-2 text-sm';

function useRequestActions(path, refresh) {
  const listing = useApi(path);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function act(suffix, body) {
    setBusy(true);
    setError('');
    try {
      await api.post(path + suffix, body);
      await Promise.all([listing.reload(), refresh()]);
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { ...listing, error: error || listing.error, busy, act };
}

const groupName = (g) => (g?.major ? `${g.major} semester ${g.semester}, group ${g.study_group}` : `Group ${g?.study_group}`);

function SwapCard({ swap, children }) {
  return (
    <Card title={`${groupName(swap.current_schedule.study_group)} · ${swap.current_schedule.term.name}`}
      actions={<Badge>{swap.status}</Badge>}>
      {swap.completed_by_you && <p className="text-sm text-gray-600">You completed this swap and moved into this group.</p>}
      <p className="text-sm">Wants to move to: {(swap.desired_group_labels?.length ? swap.desired_group_labels : swap.desired_groups.map((g) => `group ${g}`)).join(' or ')}</p>
      <p className="text-sm text-gray-600">{fmtDateTime(swap.created_at)}</p>
      <details className="my-3">
        <summary className="cursor-pointer text-sm font-medium">Weekly schedule</summary>
        <div className="overflow-x-auto"><WeeklyCalendar slots={swap.current_schedule.slots} /></div>
      </details>
      {children}
    </Card>
  );
}

export function SwapRequests({ groups, refresh }) {
  const requests = useRequestActions('/schedule/swaps', refresh);
  const [selected, setSelected] = useState([]);
  const openRequest = requests.data?.requests.some(row => row.can_withdraw);
  const eligibleChoices = groups?.groups.filter(group => selected.includes(group.template_id)) || [];
  return <>
    <ErrorText>{requests.error}</ErrorText>
    {requests.loading && <Loading />}
    {groups?.swap_open && !openRequest && groups.groups.length > 0 && (
      <Card title="Request a whole-schedule swap">
        <form onSubmit={async event => {
          event.preventDefault();
          if (await requests.act('', { desired_template_ids: eligibleChoices.map(group => group.template_id) })) setSelected([]);
        }}>
          <fieldset className="mb-3 flex flex-wrap gap-3" disabled={requests.busy}>
            <legend className="mb-2 text-sm">Select one or more groups you would accept.</legend>
            {groups.groups.map(group => (
              <label key={group.template_id} className="flex items-center gap-1.5 text-sm">
                <input type="checkbox" checked={selected.includes(group.template_id)}
                  onChange={event => setSelected(event.target.checked
                    ? [...selected, group.template_id] : selected.filter(id => id !== group.template_id))} />
                {group.major} semester {group.semester}, group {group.study_group}
              </label>
            ))}
          </fieldset>
          <button className={button} disabled={requests.busy || !eligibleChoices.length}>Submit swap request</button>
        </form>
      </Card>
    )}
    {requests.data && <>
      <h2 className="mb-2 mt-5 text-lg font-semibold">Eligible open requests</h2>
      {!requests.data.eligible.length && <Muted>No open requests match your schedule.</Muted>}
      {requests.data.eligible.map(swap => <SwapCard key={swap._id} swap={swap}>
        <button type="button" className={button} disabled={requests.busy}
          onClick={() => { if (window.confirm('Exchange your full schedule with this group?')) requests.act(`/${swap._id}/complete`); }}>
          Complete swap
        </button>
      </SwapCard>)}
      <h2 className="mb-2 mt-5 text-lg font-semibold">Your swap history</h2>
      {!requests.data.requests.length && <Muted>No swap requests yet.</Muted>}
      {requests.data.requests.map(swap => <SwapCard key={swap._id} swap={swap}>
        {swap.can_withdraw && <button type="button" className={button} disabled={requests.busy}
          onClick={() => requests.act(`/${swap._id}/withdraw`)}>Withdraw swap</button>}
      </SwapCard>)}
    </>}
  </>;
}

const slotLabel = slot => `${slot.course_code} · ${slot.type_label} ${slot.group_number} · ${slot.day.charAt(0)}${slot.day.slice(1).toLowerCase()} ${slot.start_time}–${slot.end_time} · ${slot.room}`;

export function SlotChangeRequests({ schedule, refresh }) {
  const requests = useRequestActions('/schedule/slot-changes', refresh);
  const [slot, setSlot] = useState('');
  const [preference, setPreference] = useState('');
  return (
    <Card title="Slot-change requests">
      <ErrorText>{requests.error}</ErrorText>
      {requests.loading && <Loading />}
      {schedule.workflow_status === 'Ready for Student Review' && (
        <form className="mb-4 flex flex-col items-start gap-2" onSubmit={async event => {
          event.preventDefault();
          if (await requests.act('', { slot_id: slot, preference })) { setSlot(''); setPreference(''); }
        }}>
          <label className="text-sm">Assigned slot
            <select className={`${input} block max-w-full`} required value={slot} onChange={event => setSlot(event.target.value)}>
              <option value="">Choose a slot</option>
              {schedule.slots.map(row => <option key={row.slot_id} value={row.slot_id}>{slotLabel(row)}</option>)}
            </select>
          </label>
          <label className="w-full text-sm">Preference (optional)
            <textarea className={`${input} block w-full max-w-md`} maxLength={500} value={preference} onChange={event => setPreference(event.target.value)} />
          </label>
          <button className={button} disabled={requests.busy || !slot}>Request slot change</button>
        </form>
      )}
      {requests.data?.length === 0 && <Muted>No slot-change requests yet.</Muted>}
      {requests.data?.map(row => (
        <div key={row._id} className="border-t border-gray-200 py-3 text-sm">
          <p className="font-medium">{slotLabel(row.current_slot)} <Badge>{row.status}</Badge></p>
          {row.preference && <p>Preference: {row.preference}</p>}
          {row.response && <p>Response: {row.response}</p>}
          {row.replacement_slot && <p>Replacement: {slotLabel(row.replacement_slot)}</p>}
          {row.status === 'Pending' && <button type="button" className={`mt-2 ${button}`} disabled={requests.busy}
            onClick={() => requests.act(`/${row._id}/withdraw`)}>Withdraw slot change</button>}
        </div>
      ))}
    </Card>
  );
}
