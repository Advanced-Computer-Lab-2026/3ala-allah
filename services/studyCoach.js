// Sprint 3, Feature 2: the AI Study Coach for advising students (database and AI side).
//   1. Weak spots (no AI): the student's academic records, grouped by subject area (services/studyCoachRules.js).
//   2. Warning: current courses that build on a weak area ("You failed ELCT 201, and you're taking ELCT 301 now.").
//   3. AI plan: for each risky course Gemma 4 (local) writes a study plan; the student can chat with it about the course.
//      Without the AI a built-in plan with the same shape is used, so the coach always works.
//   4. Reminders: one in-app reminder per plan per study week (hourly job, deduplicated); the student ticks off tasks.
//   5. Advisor view: weak areas, risky courses and how well the student keeps up with each plan (not the chat).
// Privacy: the AI only gets course codes, course names, areas and grades. Never a name, e-mail address or GUC ID.
const AcademicRecord = require('../models/AcademicRecord');
const AcademicTerm = require('../models/AcademicTerm');
const AdvisingSchedule = require('../models/AdvisingSchedule');
const Course = require('../models/Course');
const StudentProfile = require('../models/StudentProfile');
const StudyPlan = require('../models/StudyPlan');
const User = require('../models/User');
const { HttpError } = require('./httpError');
const { GUC_STUDENT_ID_REGEX } = require('./academicConfig');
const { notifyOnce } = require('./inAppNotifications');
const rules = require('./studyCoachRules');
const ai = require('./aiClient');

const MAX_CHAT = 40; //      messages kept per plan
const CHAT_CONTEXT = 8; //   messages sent back to the AI
const MAX_MESSAGE = 500;

// ------------------------------------------------------------------------------------------------------- loading

async function loadStudent(studentRef) {
  const ref = String(studentRef ?? '').trim();
  const profile = GUC_STUDENT_ID_REGEX.test(ref)
    ? await StudentProfile.findOne({ guc_student_id: ref }).lean()
    : await StudentProfile.findById(ref).lean();
  if (!profile) throw new HttpError(404, 'Student not found.');
  if (profile.student_type !== 'ADVISING') throw new HttpError(400, 'The study coach is for Advising Students.');
  return profile;
}

/** The courses the student is taking now: in-progress records, plus the schedule of any term that has not ended. */
async function currentCourses(profile, records, now = new Date()) {
  const codes = new Set(records.filter((r) => r.status === 'IN_PROGRESS').map((r) => r.course_code));
  const terms = await AcademicTerm.find({ term_end: { $gte: now } }).select('_id').lean();
  if (terms.length) {
    const schedules = await AdvisingSchedule.find({ student_id: profile._id, term_id: { $in: terms.map((t) => t._id) } }).lean();
    for (const s of schedules) for (const e of s.entries || []) codes.add(e.course_code);
  }
  return [...codes];
}

async function analyse(profile) {
  const [records, courses] = await Promise.all([AcademicRecord.find({ student_id: profile._id }).lean(), Course.find().lean()]);
  const catalogue = new Map(courses.map((c) => [c.course_code, c]));
  const areas = rules.weakAreas(records);
  const current = await currentCourses(profile, records);
  const risky = rules.riskyCourses({ currentCodes: current, areas, catalogue, records });
  return { records, catalogue, areas, risky, current };
}

const presentPlan = (p, { withChat }) => ({
  id: p._id,
  course_code: p.course_code,
  warning: p.warning,
  plan: p.plan,
  source: p.source,
  model: p.model,
  created_at: p.created_at,
  updated_at: p.updated_at,
  adherence: rules.adherence(p),
  this_week_done: [...(p.progress?.find((w) => w.week === rules.weekKey())?.done ?? [])].sort(),
  ...(withChat ? { chat: p.chat || [] } : { chat_messages: (p.chat || []).length }),
});

/** Everything the coach page shows. `withChat`: the student sees their chat; staff only see that one exists. */
async function overview(profile, { withChat }) {
  const [{ areas, risky }, plans, aiStatus] = await Promise.all([
    analyse(profile),
    StudyPlan.find({ student_id: profile._id }).lean(),
    ai.status(),
  ]);
  const byCode = new Map(plans.map((p) => [p.course_code, p]));
  return {
    ai: aiStatus,
    week: rules.weekKey(),
    weak_areas: areas,
    risky_courses: risky.map((r) => ({ ...r, plan: byCode.has(r.course_code) ? presentPlan(byCode.get(r.course_code), { withChat }) : null })),
    // Plans for courses that are no longer risky (e.g. last term's) stay visible to the student and the Advisor.
    other_plans: plans.filter((p) => !risky.some((r) => r.course_code === p.course_code)).map((p) => presentPlan(p, { withChat })),
  };
}

// --------------------------------------------------------------------------------------------------------- the AI

const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    likely_reasons: { type: 'array', items: { type: 'string' } },
    weekly_routine: { type: 'array', items: { type: 'object', properties: { task: { type: 'string' } }, required: ['task'] } },
    review_topics: { type: 'array', items: { type: 'string' } },
    resources: { type: 'array', items: { type: 'string' } },
  },
  required: ['summary', 'likely_reasons', 'weekly_routine', 'review_topics', 'resources'],
};

const PLAN_PROMPT = `You are a supportive study coach for an engineering student at the German University in Cairo (GUC).
The student is taking a course now that builds on a subject they struggled with before. You get the facts as JSON.
Write a personal study plan as JSON. Keep every item short (one line, at most about 15 words):
- summary: 1-2 encouraging, specific sentences about this course and why to start early.
- likely_reasons: 2-4 likely reasons for the earlier difficulty, based on the facts (say "likely"; do not claim to know).
- weekly_routine: 3-5 concrete weekly tasks the student can tick off, each with a time in minutes, e.g. "Redo the lecture examples without notes (60 min)".
- review_topics: 3-6 topics to review first, earliest prerequisite topics first, specific to the course subject.
- resources: 2-5 kinds of resources (course textbook chapters, past exam papers, TA office hours, well-known free courses such as MIT OpenCourseWare or Khan Academy topics). Never invent web links.
Never tell the student to drop, withdraw from or change a course, and never make decisions about their schedule.`;

const CHAT_PROMPT = `You are a supportive study coach for an engineering student at the German University in Cairo (GUC).
You help with one course, described in the JSON below together with the student's study plan.
Answer the student's question about studying this course: explain concepts, suggest how to practise, and help them plan their week.
Keep answers short (at most about 150 words), friendly and practical, in plain text without Markdown (no ** or #; simple numbered lines are fine). Never tell the student to drop, withdraw from or change a course,
and never make decisions about their schedule or grades: for those, tell them to talk to their academic advisor.`;

/** The facts the AI may see about one risky course: codes, names, areas and grades only. */
function factsFor(risk, areas, catalogue) {
  return {
    current_course: { code: risk.course_code, name: risk.course_name, area: risk.area_label,
      prerequisites: catalogue.get(risk.course_code)?.prerequisites || [] },
    earlier_difficulties: risk.evidence.map((e) => ({ course: e.course_code, course_name: catalogue.get(e.course_code)?.course_name ?? null,
      what_happened: e.kind.toLowerCase().replace('_', ' '), grade: e.grade })),
    other_weak_areas: areas.filter((a) => a.area !== risk.area).map((a) => a.label),
  };
}

// ------------------------------------------------------------------------------------------------- the actions

async function myOverview({ userId }) { return overview(await loadStudent(userId), { withChat: true }); }
async function studentOverview({ studentRef }) { return overview(await loadStudent(studentRef), { withChat: false }); }

async function riskFor(profile, courseCode) {
  const analysis = await analyse(profile);
  const code = String(courseCode ?? '').trim();
  const risk = analysis.risky.find((r) => r.course_code === code);
  return { ...analysis, risk, code };
}

/** Makes (or remakes) the plan for one risky course. body = { course_code } */
async function createPlan({ userId, body = {} }) {
  const profile = await loadStudent(userId);
  const { risk, code, areas, catalogue } = await riskFor(profile, body.course_code);
  if (!risk) throw new HttpError(409, `${code || 'That course'} is not one of your current courses that builds on a weak area.`);

  let plan = null;
  let source = 'BUILT_IN';
  let model = null;
  let aiError = null;
  try {
    const raw = await ai.chatJson({ system: PLAN_PROMPT, user: JSON.stringify(factsFor(risk, areas, catalogue)), schema: PLAN_SCHEMA, maxTokens: 700, temperature: 0.3, timeoutMs: 120000 });
    plan = rules.sanitizePlan(raw);
    if (plan) { source = 'AI'; model = (await ai.status()).model; } else aiError = 'The AI plan was incomplete, so the built-in plan is used.';
  } catch (error) {
    if (!(error instanceof ai.AiUnavailableError)) throw error;
    aiError = error.message.replace('Use the checkboxes instead.', 'The built-in study plan is used instead.');
  }
  plan ??= rules.builtInPlan(risk);

  const week = rules.weekKey();
  const existing = await StudyPlan.findOne({ student_id: profile._id, course_code: code }).lean();
  // A new plan has new tasks, so this week's ticks start again; earlier weeks keep their history.
  const progress = (existing?.progress || []).filter((p) => p.week !== week);
  await StudyPlan.findOneAndUpdate(
    { student_id: profile._id, course_code: code },
    { $set: { area: risk.area, warning: risk.warning, plan, source, model, progress }, $setOnInsert: { chat: [] } },
    { upsert: true },
  );
  return { ...(await myOverview({ userId })), ai_error: aiError };
}

async function ownPlan(profile, courseCode) {
  const plan = await StudyPlan.findOne({ student_id: profile._id, course_code: String(courseCode ?? '').trim() });
  if (!plan) throw new HttpError(404, 'There is no study plan for that course yet.');
  return plan;
}

/** Tick or untick one of this week's tasks. body = { task: index, done: boolean } */
async function setProgress({ userId, courseCode, body = {} }) {
  const profile = await loadStudent(userId);
  const plan = await ownPlan(profile, courseCode);
  const task = Number(body.task);
  if (!Number.isInteger(task) || task < 0 || task >= plan.plan.weekly_routine.length) throw new HttpError(400, 'That task is not in the plan.');
  const week = rules.weekKey();
  const row = plan.progress.find((p) => p.week === week);
  const done = new Set(row?.done ?? []);
  if (body.done === false) done.delete(task); else done.add(task);
  if (row) row.done = [...done].sort(); else plan.progress.push({ week, done: [...done] });
  await plan.save();
  return presentPlan(plan.toObject(), { withChat: true });
}

/** Ask the coach about the course. body = { message }. 503 when the AI is not available (the plan still works). */
async function chat({ userId, courseCode, body = {} }) {
  const profile = await loadStudent(userId);
  const plan = await ownPlan(profile, courseCode);
  const message = String(body.message ?? '').trim();
  if (!message) throw new HttpError(400, 'Write a question first.', { errors: { message: 'Required.' } });
  if (message.length > MAX_MESSAGE) throw new HttpError(400, `A question can be at most ${MAX_MESSAGE} characters.`, { errors: { message: 'Too long.' } });

  const course = await Course.findOne({ course_code: plan.course_code }).select('course_name').lean();
  const context = JSON.stringify({ course: { code: plan.course_code, name: course?.course_name ?? null, area: rules.areaLabel(plan.area) },
    why_it_is_risky: plan.warning, study_plan: plan.plan });
  const history = (plan.chat || []).slice(-CHAT_CONTEXT).map((m) => `${m.role === 'user' ? 'Student' : 'Coach'}: ${m.content}`).join('\n');
  const reply = await ai.chat({
    system: `${CHAT_PROMPT}\n\nCourse and plan:\n${context}`,
    user: `${history ? `Conversation so far:\n${history}\n\n` : ''}Student: ${message}`,
    maxTokens: 400,
    temperature: 0.4,
    timeoutMs: 90000,
  }).catch((error) => {
    if (error instanceof ai.AiUnavailableError) throw new HttpError(503, error.message.replace('Use the checkboxes instead.', 'Your study plan and checklist still work.'));
    throw error;
  });
  plan.chat.push({ role: 'user', content: message }, { role: 'assistant', content: reply.slice(0, 4000) });
  if (plan.chat.length > MAX_CHAT) plan.chat.splice(0, plan.chat.length - MAX_CHAT);
  await plan.save();
  return { reply, chat: plan.toObject().chat };
}

// ------------------------------------------------------------------------------------------------------ reminders

/** One in-app reminder per plan per study week. Safe to run every hour, on several servers (notifyOnce). */
async function sendStudyReminders(now = new Date()) {
  const week = rules.weekKey(now);
  const since = new Date(+now - 150 * 864e5); // a plan from long ago (a past term) stops reminding
  const plans = await StudyPlan.find({ updated_at: { $gte: since } }).lean();
  let count = 0;
  for (const p of plans) {
    if (!await User.exists({ _id: p.student_id, account_status: 'ACTIVE' })) continue;
    const a = rules.adherence(p, now);
    const left = a.this_week.total - a.this_week.done;
    if (left <= 0) continue;
    await notifyOnce(p.student_id,
      `Study coach: ${left} task${left === 1 ? '' : 's'} left in your ${p.course_code} study plan this week. Open "Study coach" to tick them off.`,
      `study:${p._id}:${week}`);
    count += 1;
  }
  return count;
}

function startStudyReminders() {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try { await sendStudyReminders(); } catch (e) { console.error('Study reminders failed:', e.message); } finally { running = false; }
  };
  void run();
  const timer = setInterval(run, 3600000);
  timer.unref();
  return () => clearInterval(timer);
}

module.exports = { myOverview, studentOverview, createPlan, setProgress, chat, sendStudyReminders, startStudyReminders, PLAN_SCHEMA };
