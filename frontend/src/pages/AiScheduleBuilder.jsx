// Sprint 3, Feature 1: the AI Schedule Builder card on an advising student's draft schedule (Advisor / Coordinator).
//   1. The student's wishes in plain language -> "Understand with AI" turns them into the rules below (Gemma 4, local).
//      Without the AI the same rules are set with the controls, or taken from the student's saved preferences.
//   2. "Build schedule": the server's own code picks the slots (no clash, seats left, credit limit). Nothing is saved.
//   3. The AI explains which wishes were met and why others were not (a built-in explanation is shown first).
//   4. "Apply to draft": the Advisor reviews and applies it; the draft stays editable, Ready for Review is still theirs.
// API: services/scheduleBuilder.js, routes in routes/draftScheduleRoutes.js.
import { useEffect, useMemo, useState } from 'react';
import WeeklyCalendar from '../../../components/Offerings/WeeklyCalendar';
import api, { errorMessage } from '../api/api';
import { Alert, Badge, Button, Card, ErrorText, Loading, Muted, Table, inputClass, useApi } from '../ui';

const BASE = '/draft-schedules';
const DAYS = ['SATURDAY', 'SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY'];
const DAY_LABEL = { SATURDAY: 'Saturday', SUNDAY: 'Sunday', MONDAY: 'Monday', TUESDAY: 'Tuesday', WEDNESDAY: 'Wednesday', THURSDAY: 'Thursday' };
const EMPTY = {
  days_off: [], avoid_days: [], preferred_days: [], avoid_slots: [], earliest_start: null, latest_end: null, labs_before: null,
  avoid_ranges: [], preferred_ranges: [], compact: false, include_courses: [], exclude_courses: [], notes: [],
};
const STATUS = {
  IN_DRAFT: ['In draft', 'gray'], ADDED: ['Added', 'green'], MANDATORY_ADDED: ['Mandatory, added', 'amber'],
  SKIPPED: ['Not added', 'red'], NOT_PLACED: ['Not placed', 'red'],
};

/** A day's wish as one value of a select: the four lists of the rules are mutually exclusive per day. */
const dayWish = (rules, day) => (rules.days_off.includes(day) ? 'off' : rules.avoid_days.includes(day) ? 'avoid' : rules.preferred_days.includes(day) ? 'prefer' : '');
function setDayWish(rules, day, wish) {
  const drop = (list) => list.filter((d) => d !== day);
  const next = { ...rules, days_off: drop(rules.days_off), avoid_days: drop(rules.avoid_days), preferred_days: drop(rules.preferred_days) };
  if (wish === 'off') next.days_off.push(day);
  if (wish === 'avoid') next.avoid_days.push(day);
  if (wish === 'prefer') next.preferred_days.push(day);
  return next;
}
const codes = (text) => String(text).split(',').map((c) => c.trim().toUpperCase()).filter(Boolean);

/** The rules, as controls. This is also the whole builder when the AI is not available. */
function RulesEditor({ rules, setRules, slots }) {
  const set = (patch) => setRules({ ...rules, ...patch });
  const toggleSlot = (n) => set({ avoid_slots: rules.avoid_slots.includes(n) ? rules.avoid_slots.filter((x) => x !== n) : [...rules.avoid_slots, n].sort() });
  const [include, setInclude] = useState(rules.include_courses.join(', '));
  const [exclude, setExclude] = useState(rules.exclude_courses.join(', '));
  useEffect(() => { setInclude(rules.include_courses.join(', ')); setExclude(rules.exclude_courses.join(', ')); }, [rules.include_courses, rules.exclude_courses]);
  const label = 'mb-1 block text-xs font-medium text-gray-700';
  return (
    <div className="space-y-4">
      <div>
        <span className={label}>Days</span>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {DAYS.map((day) => (
            <label key={day} className="text-xs text-gray-600">
              {DAY_LABEL[day]}
              <select className={`${inputClass} mt-0.5 w-full`} value={dayWish(rules, day)} onChange={(e) => setRules(setDayWish(rules, day, e.target.value))}>
                <option value="">No wish</option>
                <option value="prefer">Preferred</option>
                <option value="avoid">Avoid</option>
                <option value="off">Day off</option>
              </select>
            </label>
          ))}
        </div>
      </div>
      <div>
        <span className={label}>Slots to avoid</span>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {slots.map((s) => (
            <label key={s.slot} className="inline-flex items-center gap-1.5">
              <input type="checkbox" checked={rules.avoid_slots.includes(s.slot)} onChange={() => toggleSlot(s.slot)} />
              Slot {s.slot} <span className="text-gray-500">{s.start_time}-{s.end_time}</span>
            </label>
          ))}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-xs text-gray-600">Nothing starts before
          <select className={`${inputClass} mt-0.5 w-full`} value={rules.earliest_start ?? ''} onChange={(e) => set({ earliest_start: e.target.value || null })}>
            <option value="">No limit</option>
            {slots.slice(1).map((s) => <option key={s.slot} value={s.start_time}>{s.start_time}</option>)}
          </select>
        </label>
        <label className="text-xs text-gray-600">Nothing ends after
          <select className={`${inputClass} mt-0.5 w-full`} value={rules.latest_end ?? ''} onChange={(e) => set({ latest_end: e.target.value || null })}>
            <option value="">No limit</option>
            {slots.slice(0, -1).map((s) => <option key={s.slot} value={s.end_time}>{s.end_time}</option>)}
          </select>
        </label>
        <div className="flex flex-col justify-end gap-1 text-sm">
          <label className="inline-flex items-center gap-1.5">
            <input type="checkbox" checked={rules.labs_before === '12:00'} onChange={(e) => set({ labs_before: e.target.checked ? '12:00' : null })} />
            Morning labs (before 12:00)
          </label>
          <label className="inline-flex items-center gap-1.5">
            <input type="checkbox" checked={rules.compact} onChange={(e) => set({ compact: e.target.checked })} />
            As few days on campus as possible
          </label>
        </div>
      </div>
      {(rules.avoid_ranges.length > 0 || rules.preferred_ranges.length > 0) && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {rules.avoid_ranges.map((r, i) => (
            <button key={`a${i}`} type="button" title="Remove" className="rounded-full bg-warning-bg px-2.5 py-0.5 text-warning-text"
              onClick={() => set({ avoid_ranges: rules.avoid_ranges.filter((_, k) => k !== i) })}>Avoid {r.start}-{r.end} ×</button>
          ))}
          {rules.preferred_ranges.map((r, i) => (
            <button key={`p${i}`} type="button" title="Remove" className="rounded-full bg-primary-50 px-2.5 py-0.5 text-primary-700"
              onClick={() => set({ preferred_ranges: rules.preferred_ranges.filter((_, k) => k !== i) })}>Prefer {r.start}-{r.end} ×</button>
          ))}
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-gray-600">Courses the student asked for (comma separated)
          <input className={`${inputClass} mt-0.5 w-full`} value={include} placeholder="e.g. CSEN 401" onChange={(e) => setInclude(e.target.value)}
            onBlur={() => set({ include_courses: codes(include) })} />
        </label>
        <label className="text-xs text-gray-600">Courses not to add
          <input className={`${inputClass} mt-0.5 w-full`} value={exclude} placeholder="e.g. MATH 203" onChange={(e) => setExclude(e.target.value)}
            onBlur={() => set({ exclude_courses: codes(exclude) })} />
        </label>
      </div>
      {rules.notes.length > 0 && (
        <Alert tone="info">Wishes the builder cannot use (check them yourself): {rules.notes.join('; ')}.</Alert>
      )}
    </div>
  );
}

/** The built schedule: wishes met or not, the courses, the week, the explanation. */
function Result({ plan, explanation, explaining, version }) {
  const slots = plan.courses.flatMap((c) => c.slots.map((s) => ({ ...s, course_code: c.course_code, course_name: c.course_name })));
  const stale = version !== plan.version;
  return (
    <div className="mt-5 border-t border-gray-200 pt-5">
      {stale && <Alert tone="warning">The draft changed since this schedule was built. Build it again before applying.</Alert>}
      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <h3 className="mb-2 text-sm font-semibold text-gray-900">Wishes</h3>
          {plan.wishes.length === 0 ? <Muted>No wishes were given: the builder only avoided clashes and full slots.</Muted> : (
            <ul className="space-y-2 text-sm">
              {plan.wishes.map((w) => (
                <li key={w.key}>
                  <Badge tone={w.met ? 'green' : 'amber'}>{w.met ? 'Met' : 'Not met'}</Badge> <span className="font-medium">{w.label}</span>
                  {w.reasons.map((r, i) => <div key={i} className="mt-0.5 pl-1 text-xs text-gray-600">{r}</div>)}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-gray-900">
            Explanation
            {explaining ? <Badge>Gemma is writing…</Badge> : <Badge tone={explanation.source === 'AI' ? 'purple' : 'gray'}>{explanation.source === 'AI' ? 'AI' : 'Built-in'}</Badge>}
          </h3>
          <div className="whitespace-pre-line rounded border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-800">{explanation.text}</div>
        </div>
      </div>

      <h3 className="mb-2 mt-5 text-sm font-semibold text-gray-900">
        Courses · {plan.credit_hours.selected} of {plan.credit_hours.limit} credit hours
      </h3>
      <Table rowKey={(c) => c.course_code} rows={plan.courses} empty="No courses."
        columns={[
          { key: 'course_code', label: 'Code', className: 'font-mono whitespace-nowrap' },
          { key: 'course_name', label: 'Course' },
          { key: 'credit_hours', label: 'Hours' },
          { key: 'status', label: '', render: (c) => (
            <div className="flex flex-wrap gap-1">
              <Badge tone={STATUS[c.status]?.[1]}>{STATUS[c.status]?.[0] ?? c.status}</Badge>
              {c.changed && c.status === 'IN_DRAFT' && <Badge tone="blue">Slots change</Badge>}
            </div>
          ) },
          { key: 'slots', label: 'Slots', render: (c) => (
            <div className="text-xs">
              {c.slots.map((s) => <div key={s.slot_id}>{s.label} <span className="text-gray-500">· {s.remaining_capacity} seats left</span></div>)}
              {c.reason && <div className="text-error-text">{c.reason}</div>}
            </div>
          ) },
        ]} />
      <div className="mt-4 overflow-x-auto"><WeeklyCalendar slots={slots} emptyText="No slots in the built schedule" /></div>
    </div>
  );
}

export function AiScheduleBuilder({ studentRef, termId, version, onApplied }) {
  const info = useApi(`${BASE}/${studentRef}/ai-builder`, { termId });
  const [text, setText] = useState('');
  const [rules, setRules] = useState(EMPTY);
  const [rulesFrom, setRulesFrom] = useState('');
  const [keepAssigned, setKeepAssigned] = useState(true);
  const [addCourses, setAddCourses] = useState(true);
  const [plan, setPlan] = useState(null);
  const [explanation, setExplanation] = useState({ text: '', source: 'BUILT_IN' });
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');

  // First load: the student's own words in the box, and their saved preferences as the starting rules.
  useEffect(() => {
    if (!info.data) return;
    setText(info.data.student_note || '');
    if (info.data.has_saved_preferences) { setRules({ ...EMPTY, ...info.data.rules_from_preferences }); setRulesFrom('the student\'s saved preferences'); }
  }, [info.data]);
  useEffect(() => { setPlan(null); setOk(''); }, [studentRef, termId]);

  const body = useMemo(() => ({ termId, rules, keepAssigned, addCourses }), [termId, rules, keepAssigned, addCourses]);
  if (info.loading && !info.data) return <Card title="AI schedule builder"><Loading /></Card>;
  if (info.error) return <Card title="AI schedule builder"><ErrorText>{info.error}</ErrorText></Card>;
  const aiOn = info.data.ai.available;

  const step = async (name, fn) => {
    setBusy(name); setErr(''); setOk('');
    try { return await fn(); } catch (e) { setErr(errorMessage(e)); return null; } finally { setBusy(''); }
  };
  const understand = () => step('parse', async () => {
    const { data } = await api.post(`${BASE}/${studentRef}/ai-builder/parse`, { text, termId });
    setRules({ ...EMPTY, ...data.rules });
    setRulesFrom('the AI, from the text above');
    setPlan(null);
  });
  const build = () => step('build', async () => {
    const { data } = await api.post(`${BASE}/${studentRef}/ai-builder/preview`, body);
    setPlan(data);
    setExplanation({ text: data.explanation, source: 'BUILT_IN' });
    if (!aiOn) return;
    setBusy('explain');
    try {
      const res = await api.post(`${BASE}/${studentRef}/ai-builder/explain`, body);
      setExplanation({ text: res.data.explanation, source: res.data.explanation_source });
    } catch { /* the built-in explanation stays */ }
  });
  const applyPlan = () => {
    if (!window.confirm(`Apply this schedule to the draft? ${plan.plan.length} course${plan.plan.length === 1 ? '' : 's'} will get new slots or be added. You can still change everything before marking it Ready for Student Review.`)) return;
    step('apply', async () => {
      const { data } = await api.post(`${BASE}/${studentRef}/ai-builder/apply`, { termId, version: plan.version, courses: plan.plan });
      setPlan(null);
      setOk('The schedule was applied to the draft. Review it below, then mark it Ready for Student Review when you are happy.');
      onApplied?.(data);
    });
  };

  return (
    <Card title="AI schedule builder" actions={aiOn
      ? <Badge tone="purple">{info.data.ai.model} · on this computer</Badge>
      : <Badge tone="gray">AI offline · use the controls</Badge>}>
      <p className="mb-3 text-sm text-gray-600">
        Write the student's wishes, let the AI turn them into rules, and build a schedule. The slots are chosen by the
        system's own rules (no clashes, only slots with seats, within the credit limit), never by the AI. Nothing is saved until you apply it.
      </p>
      <ErrorText>{err}</ErrorText>
      <Alert tone="success">{ok}</Alert>
      {!aiOn && <Alert tone="info">{info.data.ai.reason} The builder still works: set the wishes with the controls below.</Alert>}

      <label htmlFor="ai-wishes" className="mb-1 block text-xs font-medium text-gray-700">Student's wishes, in their words</label>
      <textarea id="ai-wishes" className={`${inputClass} mb-2 w-full`} rows={2} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)}
        placeholder="e.g. No 8:30 classes, keep Thursday free, I prefer morning labs." />
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Button variant="secondary" disabled={!aiOn || !text.trim() || Boolean(busy)} onClick={understand}>
          {busy === 'parse' ? 'Understanding…' : 'Understand with AI'}
        </Button>
        {info.data.has_saved_preferences && (
          <Button variant="tertiary" disabled={Boolean(busy)} onClick={() => { setRules({ ...EMPTY, ...info.data.rules_from_preferences }); setRulesFrom('the student\'s saved preferences'); }}>
            Use saved preferences
          </Button>
        )}
        <Button variant="tertiary" disabled={Boolean(busy)} onClick={() => { setRules(EMPTY); setRulesFrom(''); }}>Clear rules</Button>
      </div>

      <h3 className="mb-1 text-sm font-semibold text-gray-900">Rules</h3>
      <p className="mb-3 text-xs text-gray-500">{rulesFrom ? `Filled in from ${rulesFrom}. Check and adjust them.` : 'Set the wishes the builder should follow.'} Wishes are never guaranteed.</p>
      <RulesEditor rules={rules} setRules={setRules} slots={info.data.slots} />

      <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <label className="inline-flex items-center gap-1.5">
          <input type="checkbox" checked={keepAssigned} onChange={(e) => setKeepAssigned(e.target.checked)} /> Keep slots already assigned
        </label>
        <label className="inline-flex items-center gap-1.5">
          <input type="checkbox" checked={addCourses} onChange={(e) => setAddCourses(e.target.checked)} /> Add eligible courses up to the credit limit
        </label>
        <Button disabled={Boolean(busy)} onClick={build}>{busy === 'build' ? 'Building…' : 'Build schedule'}</Button>
      </div>

      {plan && <Result plan={plan} explanation={explanation} explaining={busy === 'explain'} version={version} />}
      {plan && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button disabled={Boolean(busy) || !plan.plan.length || version !== plan.version} onClick={applyPlan}>
            {busy === 'apply' ? 'Applying…' : 'Apply to draft'}
          </Button>
          <Button variant="tertiary" disabled={Boolean(busy)} onClick={() => setPlan(null)}>Discard</Button>
          {!plan.plan.length && <span className="text-xs text-gray-600">The draft already matches this schedule.</span>}
        </div>
      )}
    </Card>
  );
}
