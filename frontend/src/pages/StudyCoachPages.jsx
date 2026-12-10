// Sprint 3, Feature 2: the AI Study Coach.
//   StudyCoachPage   the advising student's "Study coach" page: weak areas, warnings, study plans, weekly checklist, chat
//   StudyCoachPanel  the Advisor / Coordinator tab on a student: the same picture and how well they keep up (no chat)
// API: routes/studyCoachRoutes.js, services/studyCoach.js. The plans come from Gemma 4 on this computer, or built-in tips.
import { useEffect, useRef, useState } from 'react';
import api, { errorMessage } from '../api/api';
import { Alert, Badge, Button, Card, ErrorText, Loading, Muted, Page, inputClass, useApi } from '../ui';

const LEVEL = { HIGH: ['High risk', 'red'], MEDIUM: ['Some risk', 'amber'] };
const fmtWeek = (w) => new Date(`${w}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function WeakAreas({ areas }) {
  if (!areas.length) return <Alert tone="success">No weak areas found in the academic record. Nothing to coach for now.</Alert>;
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {areas.map((a) => (
        <div key={a.area} className="rounded border border-gray-200 bg-gray-50 px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-gray-900">{a.label} <span className="font-mono text-xs text-gray-500">{a.area}</span></span>
            <Badge tone={a.level === 'HIGH' ? 'red' : 'amber'}>{a.level === 'HIGH' ? 'Weak' : 'Needs care'}</Badge>
          </div>
          <ul className="mt-2 space-y-0.5 text-xs text-gray-700">
            {a.events.slice(0, 4).map((e, i) => <li key={i}>You {e.text}{e.term ? ` · ${e.term.charAt(0)}${e.term.slice(1).replace(/^(\w+)/, (w) => w.toLowerCase())}` : ''}</li>)}
            {a.events.length > 4 && <li className="text-gray-500">and {a.events.length - 4} more</li>}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** This week's progress and the last weeks, as small bars. */
function Progress({ adherence }) {
  const { this_week: w, history, percent, on_track: onTrack } = adherence;
  return (
    <div className="text-sm">
      <div className="mb-1 flex items-center gap-2">
        <span className="font-medium text-gray-900">This week: {w.done} of {w.total} tasks</span>
        <Badge tone={onTrack ? 'green' : 'amber'}>{percent}% over {history.length} week{history.length === 1 ? '' : 's'}</Badge>
      </div>
      <div className="flex items-end gap-1.5" aria-label="Tasks done per week">
        {[...history].reverse().map((h) => (
          <div key={h.week} className="text-center text-[11px] text-gray-500">
            <div className="mx-auto flex h-10 w-7 items-end rounded bg-gray-100" title={`${h.done}/${h.total} in the week of ${fmtWeek(h.week)}`}>
              <div className="w-full rounded bg-primary-600" style={{ height: `${h.total ? (h.done / h.total) * 100 : 0}%` }} />
            </div>
            {fmtWeek(h.week)}
          </div>
        ))}
      </div>
    </div>
  );
}

function PlanBody({ plan }) {
  const p = plan.plan;
  const list = (title, items) => (
    <div>
      <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">{title}</h4>
      <ul className="list-disc space-y-0.5 pl-4 text-sm text-gray-800">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
    </div>
  );
  return (
    <>
      {p.summary && <p className="mb-3 text-sm text-gray-800">{p.summary}</p>}
      <div className="grid gap-4 md:grid-cols-3">
        {list('Likely reasons', p.likely_reasons)}
        {list('Review first', p.review_topics)}
        {list('Resources', p.resources)}
      </div>
    </>
  );
}

function Checklist({ plan, editable, onToggle, busy }) {
  const ticked = new Set(plan.this_week_done || []);
  return (
    <ul className="space-y-1.5">
      {plan.plan.weekly_routine.map((t, i) => (
        <li key={i}>
          <label className={`inline-flex items-start gap-2 text-sm ${ticked.has(i) ? 'text-gray-500 line-through' : 'text-gray-900'}`}>
            <input type="checkbox" className="mt-0.5" checked={ticked.has(i)} disabled={!editable || busy} onChange={(e) => onToggle?.(i, e.target.checked)} />
            {t.task}
          </label>
        </li>
      ))}
    </ul>
  );
}

function Chat({ courseCode, initial, aiOn }) {
  const [messages, setMessages] = useState(initial || []);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const end = useRef(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [messages.length]);
  const send = async (e) => {
    e.preventDefault();
    const message = text.trim();
    if (!message) return;
    setBusy(true); setErr('');
    setMessages((m) => [...m, { role: 'user', content: message, pending: true }]);
    try {
      const { data } = await api.post(`/study-coach/me/plans/${encodeURIComponent(courseCode)}/chat`, { message });
      setMessages(data.chat);
      setText('');
    } catch (error) {
      setMessages((m) => m.filter((x) => !x.pending));
      setErr(errorMessage(error));
    } finally { setBusy(false); }
  };
  return (
    <div>
      <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Ask the coach about {courseCode}</h4>
      {messages.length > 0 && (
        <div className="mb-2 max-h-80 space-y-2 overflow-y-auto rounded border border-gray-200 bg-gray-50 p-3">
          {messages.map((m, i) => (
            <div key={i} className={`max-w-[85%] whitespace-pre-line rounded px-3 py-2 text-sm ${m.role === 'user' ? 'ml-auto bg-primary-600 text-white' : 'border border-gray-200 bg-white text-gray-800'}`}>
              {m.content}
            </div>
          ))}
          {busy && <div className="text-xs text-gray-500">The coach is thinking…</div>}
          <div ref={end} />
        </div>
      )}
      <ErrorText>{err}</ErrorText>
      {aiOn ? (
        <form onSubmit={send} className="flex gap-2">
          <input className={`${inputClass} flex-1`} maxLength={500} value={text} disabled={busy} onChange={(e) => setText(e.target.value)}
            placeholder="e.g. How should I start reviewing for the first quiz?" aria-label={`Question about ${courseCode}`} />
          <Button type="submit" disabled={busy || !text.trim()}>{busy ? 'Waiting…' : 'Send'}</Button>
        </form>
      ) : <Muted>The AI coach is offline right now. Your plan and checklist still work.</Muted>}
    </div>
  );
}

/** One risky course: the warning, and its plan (or the button that makes it). */
function RiskyCourse({ risk, staff, aiOn, onChanged }) {
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const plan = risk.plan;
  const make = async () => {
    setBusy('plan'); setErr(''); setNote('');
    try {
      const { data } = await api.post('/study-coach/me/plans', { course_code: risk.course_code });
      if (data.ai_error) setNote(data.ai_error);
      onChanged(data);
    } catch (error) { setErr(errorMessage(error)); } finally { setBusy(''); }
  };
  const toggle = async (task, done) => {
    setBusy('tick'); setErr('');
    try {
      const { data } = await api.put(`/study-coach/me/plans/${encodeURIComponent(risk.course_code)}/progress`, { task, done });
      onChanged(null, data);
    } catch (error) { setErr(errorMessage(error)); } finally { setBusy(''); }
  };
  const [label, tone] = LEVEL[risk.level] ?? LEVEL.MEDIUM;
  return (
    <Card title={<span>{risk.course_code} <span className="font-normal text-gray-600">{risk.course_name}</span></span>}
      actions={<><Badge tone={tone}>{label}</Badge>{plan && <Badge tone={plan.source === 'AI' ? 'purple' : 'gray'}>{plan.source === 'AI' ? 'AI plan' : 'Built-in plan'}</Badge>}</>}>
      <Alert tone={risk.level === 'HIGH' ? 'warning' : 'info'}>{risk.warning}</Alert>
      <ErrorText>{err}</ErrorText>
      <Alert tone="info">{note}</Alert>
      {!plan && (staff
        ? <Muted>The student has not made a study plan for this course yet.</Muted>
        : (
          <div className="flex flex-wrap items-center gap-3">
            <Button disabled={Boolean(busy)} onClick={make}>{busy === 'plan' ? (aiOn ? 'Gemma is writing your plan…' : 'Making your plan…') : 'Make my study plan'}</Button>
            <span className="text-xs text-gray-500">{aiOn ? 'Takes up to a minute. Only course codes and grades are sent to the AI, which runs on this computer.' : 'The AI is offline, so you get a built-in plan.'}</span>
          </div>
        ))}
      {plan && (
        <div className="space-y-5">
          <PlanBody plan={plan} />
          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">This week's routine</h4>
              <Checklist plan={plan} editable={!staff} busy={Boolean(busy)} onToggle={toggle} />
            </div>
            <Progress adherence={plan.adherence} />
          </div>
          {staff
            ? <Muted>{plan.chat_messages ? `The student has asked the coach ${plan.chat_messages / 2} question${plan.chat_messages === 2 ? '' : 's'} about this course (the conversation stays private).` : 'The student has not chatted with the coach about this course.'}</Muted>
            : <Chat courseCode={risk.course_code} initial={plan.chat} aiOn={aiOn} />}
          {!staff && (
            <Button variant="tertiary" disabled={Boolean(busy)} onClick={() => { if (window.confirm('Make a new plan? This week\'s ticks start again.')) make(); }}>
              {busy === 'plan' ? 'Writing a new plan…' : 'Make a new plan'}
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}

function CoachBody({ url, staff }) {
  const view = useApi(url);
  const [data, setData] = useState(null);
  useEffect(() => { if (view.data) setData(view.data); }, [view.data]);
  if (view.loading && !data) return <Loading />;
  if (view.error) return <ErrorText>{view.error}</ErrorText>;
  if (!data) return null;
  const changed = (overview, plan) => {
    if (overview) { setData(overview); return; }
    setData((d) => ({ ...d, risky_courses: d.risky_courses.map((r) => (r.course_code === plan.course_code ? { ...r, plan } : r)) }));
  };
  return (
    <>
      <Card title="Weak areas" actions={data.ai.available
        ? <Badge tone="purple">{data.ai.model} · on this computer</Badge>
        : <Badge tone="gray">AI offline · built-in plans</Badge>}>
        <p className="mb-3 text-sm text-gray-600">
          {staff ? 'Found from the student\'s academic record' : 'Found from your academic record'}: failed or unattended courses, courses passed
          only at a makeup exam, and low grades (D, D+), grouped by subject. No AI is used for this.
        </p>
        <WeakAreas areas={data.weak_areas} />
      </Card>
      {data.weak_areas.length > 0 && data.risky_courses.length === 0 && (
        <Alert tone="success">None of {staff ? 'the student\'s' : 'your'} current courses builds on a weak area.</Alert>
      )}
      {data.risky_courses.map((r) => <RiskyCourse key={r.course_code} risk={r} staff={staff} aiOn={data.ai.available} onChanged={changed} />)}
      {data.other_plans.length > 0 && (
        <Card title="Earlier study plans">
          <ul className="space-y-2 text-sm">
            {data.other_plans.map((p) => (
              <li key={p.id}><span className="font-mono">{p.course_code}</span> · {p.adherence.percent}% of tasks done in the last weeks</li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

export function StudyCoachPage() {
  return (
    <Page title="Study coach" subtitle="Spots the subjects that were hard for you before, warns you when a current course builds on them, and helps you keep up every week.">
      <CoachBody url="/study-coach/me" staff={false} />
    </Page>
  );
}

export function StudyCoachPanel({ studentRef }) {
  return <CoachBody url={`/study-coach/students/${encodeURIComponent(studentRef)}`} staff />;
}
