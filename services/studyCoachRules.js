// Sprint 3, Feature 2 (AI Study Coach): finding an advising student's weak spots, as pure functions (no database, no AI).
// Unit tested in tests/studyCoachRules.unit.test.js. The database / AI side is services/studyCoach.js.
//
// 1. Every past result that shows difficulty is an "event": a failed course, an unattended course, a course passed only
//    at a makeup sitting, or a low passing grade (D or D+). Events are grouped by subject AREA, the letters of the course
//    code (PHYSt 301 and PHYS 101 are both PHYS).
// 2. An area is weak when its events add up to WEAK_SCORE or more (a failure alone is enough; two low grades are not).
// 3. A current course is RISKY when it is in a weak area, or one of its prerequisites was failed or needed a makeup.
const { gradePoints } = require('./grades');

const EVENT_SCORE = { FAILED: 3, UNATTENDED: 2, MAKEUP_PASS: 2, LOW_GRADE: 1 };
const WEAK_SCORE = 3;
const HIGH_SCORE = 6;
const LOW_GRADE_POINTS = 3.7; // D+ and below (GUC scale: lower is better, 4.0 = D is the last pass)

const AREA_LABEL = {
  MATH: 'Mathematics', CSEN: 'Computer science', DMET: 'Media engineering', PHYS: 'Physics', ELCT: 'Electronics',
  CHEM: 'Chemistry', COMM: 'Communications', NETW: 'Networks', CSIS: 'Information systems', MNGT: 'Management',
  DE: 'German', AS: 'Academic skills', EDPT: 'Engineering drawing', ENGD: 'Engineering design', SM: 'Mechanics',
  CPS: 'Critical thinking', RPW: 'Research and writing',
};

/** "PHYSt 301" -> "PHYS", "CSEN 501" -> "CSEN". */
const areaOf = (code) => String(code ?? '').trim().split(/\s+/)[0].replace(/[a-z]+$/, '').toUpperCase();
const areaLabel = (area) => AREA_LABEL[area] ?? area;

const EVENT_TEXT = {
  FAILED: (c) => `failed ${c}`,
  UNATTENDED: (c) => `did not attend ${c}`,
  MAKEUP_PASS: (c) => `passed ${c} only at a makeup exam`,
  LOW_GRADE: (c, g) => `got ${g} in ${c}`,
};

/** The difficulty events in a student's records (IN_PROGRESS rows are ignored). Newest first within a course. */
function eventsOf(records = []) {
  const events = [];
  for (const r of records) {
    const code = r.course_code;
    if (!code || r.status === 'IN_PROGRESS') continue;
    const at = { course_code: code, grade: r.grade ?? null, sitting: r.sitting ?? 'REGULAR', term: `${r.semester_taken ?? ''} ${r.academic_year ?? ''}`.trim() };
    if (r.status === 'FAILED') events.push({ ...at, kind: 'FAILED' });
    else if (r.status === 'UNATTENDED') events.push({ ...at, kind: 'UNATTENDED' });
    else if (r.status === 'COMPLETED' && at.sitting !== 'REGULAR') events.push({ ...at, kind: 'MAKEUP_PASS' });
    else if (r.status === 'COMPLETED' && (gradePoints(r.grade) ?? 0) >= LOW_GRADE_POINTS) events.push({ ...at, kind: 'LOW_GRADE' });
  }
  return events.map((e) => ({ ...e, score: EVENT_SCORE[e.kind], text: EVENT_TEXT[e.kind](e.course_code, e.grade) }));
}

/** Weak areas, most serious first: { area, label, score, level, events }. */
function weakAreas(records = []) {
  const byArea = new Map();
  for (const e of eventsOf(records)) {
    const area = areaOf(e.course_code);
    if (!byArea.has(area)) byArea.set(area, []);
    byArea.get(area).push(e);
  }
  return [...byArea.entries()]
    .map(([area, events]) => ({ area, label: areaLabel(area), score: events.reduce((s, e) => s + e.score, 0),
      events: events.sort((a, b) => b.score - a.score || a.course_code.localeCompare(b.course_code)) }))
    .filter((a) => a.score >= WEAK_SCORE)
    .map((a) => ({ ...a, level: a.score >= HIGH_SCORE ? 'HIGH' : 'MEDIUM' }))
    .sort((a, b) => b.score - a.score || a.area.localeCompare(b.area));
}

const joinAnd = (list) => (list.length <= 1 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);

/**
 * The current courses that build on a weak spot, with the warning shown to the student.
 * @param {string[]} currentCodes  courses the student is taking now
 * @param {object[]} areas         weakAreas()
 * @param {Map<string, object>} catalogue  course_code -> course (for prerequisites and names)
 * @param {object[]} records
 */
function riskyCourses({ currentCodes = [], areas = [], catalogue = new Map(), records = [] }) {
  const byArea = new Map(areas.map((a) => [a.area, a]));
  const serious = new Map();
  for (const e of eventsOf(records)) if (e.kind !== 'LOW_GRADE' && !serious.has(e.course_code)) serious.set(e.course_code, e);
  const out = [];
  for (const code of [...new Set(currentCodes)].sort()) {
    const area = byArea.get(areaOf(code));
    const prereqEvents = (catalogue.get(code)?.prerequisites || []).map((p) => serious.get(p)).filter(Boolean);
    const areaEvents = (area?.events || []).filter((e) => e.course_code !== code);
    if (!prereqEvents.length && !areaEvents.length) continue;
    // The strongest evidence first: a prerequisite, then the area's worst events (at most two).
    const same = (a, b) => a.course_code === b.course_code && a.kind === b.kind;
    const evidence = [...prereqEvents, ...areaEvents.filter((e) => !prereqEvents.some((p) => same(p, e)))].slice(0, 3);
    const level = prereqEvents.length || area?.level === 'HIGH' ? 'HIGH' : 'MEDIUM';
    out.push({
      course_code: code,
      course_name: catalogue.get(code)?.course_name ?? null,
      area: areaOf(code),
      area_label: areaLabel(areaOf(code)),
      level,
      evidence,
      warning: `You ${joinAnd(evidence.map((e) => e.text))}, and you're taking ${code} now.`,
      via_prerequisite: prereqEvents.length > 0,
    });
  }
  return out.sort((a, b) => (a.level === b.level ? a.course_code.localeCompare(b.course_code) : a.level === 'HIGH' ? -1 : 1));
}

// ----------------------------------------------------------------------------------------- built-in plans (no AI)

const TIPS = {
  MATH: {
    reasons: ['Gaps in earlier topics that later courses assume', 'Too little practice solving problems without the solution next to you'],
    routine: ['Redo the week\'s lecture examples without looking (60 min)', 'Solve 5 sheet problems on your own, then check (90 min)',
      'Review the prerequisite topic the lecture relied on (45 min)', 'Bring your unsolved questions to the tutorial or office hours (30 min)'],
    topics: ['The prerequisite topics this course builds on', 'Definitions and theorems used in the lectures', 'Typical exam question types from past papers'],
    resources: ['Course textbook: worked examples at the end of each chapter', 'Past midterm and final papers', 'Khan Academy or MIT OpenCourseWare videos on the same topic', 'TA office hours'],
  },
  PHYS: {
    reasons: ['Weak link between the physics idea and the maths used to describe it', 'Learning formulas without practising problem setup'],
    routine: ['Summarise each lecture on one page: ideas, formulas, units (45 min)', 'Solve 4 problems, drawing the diagram first (90 min)',
      'Prepare the lab report or lab questions early (45 min)', 'Ask one question you could not solve in the tutorial (20 min)'],
    topics: ['Units and free-body / circuit diagrams', 'The calculus and vectors the course uses', 'Past exam problems by chapter'],
    resources: ['Course textbook end-of-chapter problems', 'Past exam papers', 'Lab manual', 'TA office hours'],
  },
  ELCT: {
    reasons: ['Circuit-analysis basics not fully solid', 'Not enough worked problems before exams'],
    routine: ['Re-derive the lecture circuits by hand (60 min)', 'Solve 5 sheet problems and check with a simulator (90 min)',
      'Revise the earlier circuits course topic this week relies on (45 min)', 'Discuss one problem with a classmate or TA (30 min)'],
    topics: ['KVL, KCL and equivalent circuits', 'The previous electronics course\'s core chapters', 'Past exam problems'],
    resources: ['Course textbook and problem sheets', 'A circuit simulator (e.g. LTspice or Falstad)', 'Past papers', 'TA office hours'],
  },
  CSEN: {
    reasons: ['Concepts understood in lectures but not practised in code', 'Starting assignments and projects too late'],
    routine: ['Re-implement the lecture example yourself (60 min)', 'Work on the assignment or project every week, not just before the deadline (120 min)',
      'Solve 2 practice problems on the week\'s topic (45 min)', 'Review your mistakes from the last lab or quiz (30 min)'],
    topics: ['The programming basics this course assumes', 'The week\'s data structures or algorithms, traced by hand', 'Past quiz and exam questions'],
    resources: ['Lecture slides and lab sheets', 'Official language or library documentation', 'Past papers', 'TA office hours and lab sessions'],
  },
};
const GENERIC = {
  reasons: ['Earlier topics in this area were not fully mastered', 'Studying mostly right before exams'],
  routine: ['Review this week\'s lecture notes the same day (45 min)', 'Solve the tutorial or practice sheet on your own (90 min)',
    'Revise one older topic this course builds on (45 min)', 'Write down open questions and ask them in the tutorial (20 min)'],
  topics: ['The topics from the earlier course in this area', 'This week\'s lecture content', 'Past exam questions'],
  resources: ['Lecture slides and course textbook', 'Past exam papers', 'TA office hours', 'A study group with classmates'],
};

/** A study plan without the AI: area tips plus the student's own evidence. Same shape as the AI plan. */
function builtInPlan(risk) {
  const tips = TIPS[risk.area] ?? GENERIC;
  return {
    summary: `${risk.course_code} builds on ${risk.area_label.toLowerCase()}, an area that was hard for you before. Keep a steady weekly routine from the start of the term instead of catching up before exams.`,
    likely_reasons: tips.reasons,
    weekly_routine: tips.routine.map((task) => ({ task })),
    review_topics: [...risk.evidence.map((e) => `What went wrong in ${e.course_code}`), ...tips.topics].slice(0, 6),
    resources: tips.resources,
  };
}

const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const texts = (v, n, max) => (Array.isArray(v) ? v : []).map((x) => text(typeof x === 'object' ? x?.task ?? x?.text : x, max)).filter(Boolean).slice(0, n);

/** Cleans a plan from the AI; returns null when too little is usable (the caller then uses the built-in plan). */
function sanitizePlan(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const plan = {
    summary: text(raw.summary, 400),
    likely_reasons: texts(raw.likely_reasons, 4, 200),
    weekly_routine: texts(raw.weekly_routine, 6, 160).map((task) => ({ task })),
    review_topics: texts(raw.review_topics, 6, 160),
    resources: texts(raw.resources, 5, 160),
  };
  return plan.weekly_routine.length >= 2 && plan.review_topics.length ? plan : null;
}

// --------------------------------------------------------------------------------------------- weekly progress

/** The study week a date is in, by its Saturday (the GUC week runs Saturday to Thursday), as "YYYY-MM-DD". */
function weekKey(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 1) % 7)); // Saturday = 6 -> 0 days back
  return d.toISOString().slice(0, 10);
}

/**
 * How well the student keeps up with a plan: this week's ticks, and the share of tasks done over the last
 * `weeks` weeks since the plan was made (the current week counts too).
 */
function adherence(plan, now = new Date(), weeks = 4) {
  const tasks = plan.plan?.weekly_routine?.length || 0;
  const current = weekKey(now);
  const created = weekKey(new Date(plan.created_at ?? now));
  const keys = [];
  for (let i = 0; i < weeks; i += 1) {
    const k = weekKey(new Date(Date.parse(`${current}T00:00:00Z`) - i * 7 * 864e5));
    if (k < created) break;
    keys.push(k);
  }
  const done = (k) => new Set(plan.progress?.find((p) => p.week === k)?.done ?? []).size;
  const history = keys.map((k) => ({ week: k, done: Math.min(done(k), tasks), total: tasks }));
  const total = history.reduce((s, h) => s + h.total, 0);
  const completed = history.reduce((s, h) => s + h.done, 0);
  return {
    this_week: history[0] ?? { week: current, done: 0, total: tasks },
    history,
    percent: total ? Math.round((completed / total) * 100) : 0,
    on_track: total ? completed / total >= 0.5 : false,
  };
}

module.exports = {
  EVENT_SCORE, WEAK_SCORE, areaOf, areaLabel, eventsOf, weakAreas, riskyCourses, builtInPlan, sanitizePlan, weekKey, adherence,
};
