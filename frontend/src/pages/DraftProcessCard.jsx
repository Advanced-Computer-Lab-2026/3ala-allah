// Person 5 (Sprint 2): the "Process and reopen" card of the Draft schedule tab.
//   Req 81 process a valid advising schedule (blocked while anything is unresolved, and the card says what)
//   Req 82 reopen a processed schedule with a reason
import { useState } from 'react';
import api, { errorMessage } from '../api/api';
import { Alert, Badge, Button, Card, ErrorText, Loading, inputClass, useApi } from '../ui';

const BASE = '/draft-schedules';

/**
 * `studentRef`, `termId` name the schedule; `version` and `status` come from the draft so the card reloads after any
 * change. `onChanged(draft)` gets the server's new draft after processing or reopening.
 */
export function DraftProcessCard({ studentRef, termId, version, status, onChanged }) {
  const st = useApi(`${BASE}/${studentRef}/process-status`, { termId, v: version, s: status });
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState({ ok: '', err: '' });

  const act = async (kind, call, okText) => {
    setBusy(kind);
    setMsg({ ok: '', err: '' });
    try {
      const { data } = await call();
      setMsg({ ok: okText, err: '' });
      setReason('');
      onChanged?.(data);
    } catch (error) {
      setMsg({ ok: '', err: errorMessage(error) });
      st.reload();
    } finally {
      setBusy('');
    }
  };
  const process = () => {
    if (!window.confirm('Process this schedule? It becomes final: the student can view and download it, and can no longer request slot changes. It can only be changed again by reopening it.')) return;
    act('process', () => api.post(`${BASE}/${studentRef}/process`, { termId, version }), 'The schedule was processed. The student was notified and can now view and download it.');
  };
  const reopen = () => act('reopen', () => api.post(`${BASE}/${studentRef}/reopen`, { termId, version, reason }),
    'The schedule was reopened as a draft. The student cannot see it until it is marked Ready for Student Review again.');

  const d = st.data;
  const badge = !d ? null : d.workflow_status === 'Processed' ? <Badge tone="green">Processed</Badge>
    : d.can_process ? <Badge tone="blue">Ready to process</Badge> : <Badge tone="amber">Not ready</Badge>;

  return (
    <Card title="Process and reopen" actions={badge}>
      {st.loading && !d && <Loading />}
      <ErrorText>{st.error}</ErrorText>
      <ErrorText>{msg.err}</ErrorText>
      <Alert tone="success">{msg.ok}</Alert>
      {d && d.can_change === false && (
        <p className="text-sm text-gray-600">Only the student's assigned Advisor or a Coordinator can process or reopen this schedule.</p>
      )}
      {d && d.can_change !== false && d.workflow_status !== 'Processed' && (
        <>
          <p className="mb-3 text-sm text-gray-600">
            Processing finalises the schedule. It is blocked while a slot-change request is pending, an approval or payment
            choice is unresolved, or a blocking validation issue remains.
          </p>
          {d.process_blockers.length > 0 && (
            <Alert tone="warning">
              <p className="font-medium">What still blocks processing</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">{d.process_blockers.map((b) => <li key={b}>{b}</li>)}</ul>
            </Alert>
          )}
          <Button disabled={!d.can_process || Boolean(busy)} onClick={process}>{busy === 'process' ? 'Processing…' : 'Process schedule'}</Button>
        </>
      )}
      {d && d.can_change !== false && d.workflow_status === 'Processed' && (
        <>
          <p className="mb-3 text-sm text-gray-600">
            The schedule is final and the student can view and download it. Reopening returns it to a draft and hides it from
            the student until it is completed, validated and marked Ready for Student Review again.
          </p>
          <label className="block max-w-2xl">
            <span className="mb-1 block text-xs font-medium text-gray-600">Reason for reopening (required)</span>
            <textarea className={`${inputClass} w-full`} rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., The lecture group moved rooms and now clashes with the lab." />
          </label>
          <div className="mt-2">
            <Button variant="secondary" disabled={!d.can_reopen || !reason.trim() || Boolean(busy)} onClick={reopen}>
              {busy === 'reopen' ? 'Reopening…' : 'Reopen schedule'}
            </Button>
          </div>
        </>
      )}
    </Card>
  );
}
