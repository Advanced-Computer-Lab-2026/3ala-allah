// Person 7 (Req 103, 106, 107): the rules of a graduation plan. Pure functions (no database) -> unit tested.
//
// A graduation plan places every remaining course in the NEXT Winter, Spring or Summer term (the three terms after
// the current one, i.e. within one year) so that:
//   * each course is offered in the season of its term (catalogue offering season; when the term already has
//     published offerings, the course must be one of them - Req 27 "only published offerings appear during
//     graduation planning"),
//   * every prerequisite that is itself a remaining course sits in an EARLIER plan term,
//   * each term stays within the student's standard credit-hour allowance (Req 59 numbers) or a separately approved
//     limit (an approved extra-hours request for that term, Req 83/87),
//   * an approved exit exam (Req 109) may replace the single failed course it covers.

const SEASONS = ['WINTER', 'SPRING', 'SUMMER'];
const SEASON_LABEL = { WINTER: 'Winter', SPRING: 'Spring', SUMMER: 'Summer' };
const MAX_HOURS = 34; // Req 83: nobody may exceed 34 hours in a term

const termKey = (season, academicYear) => `${season} ${academicYear}`;
const termLabel = (season, academicYear) => `${SEASON_LABEL[season]} ${academicYear}`;

/** The academic term running on `now` when no term is stored: Winter Sep-Jan, Spring Feb-Jun, Summer Jul-Aug. */
function termFromDate(now = new Date()) {
  const y = now.getFullYear();
  const m = now.getMonth(); // 0 = January
  if (m >= 8) return { season: 'WINTER', academicYear: `${y}/${y + 1}` };
  if (m === 0) return { season: 'WINTER', academicYear: `${y - 1}/${y}` };
  if (m <= 5) return { season: 'SPRING', academicYear: `${y - 1}/${y}` };
  return { season: 'SUMMER', academicYear: `${y - 1}/${y}` };
}

/** The next Winter, Spring and Summer terms after `current` ({ season, academicYear }), in order. */
function nextPlanTerms(current) {
  const terms = [];
  let { season, academicYear } = current;
  for (let i = 0; i < 3; i += 1) {
    const idx = SEASONS.indexOf(season);
    if (idx === SEASONS.length - 1) {
      const start = Number(academicYear.slice(0, 4)) + 1;
      academicYear = `${start}/${start + 1}`;
      season = SEASONS[0];
    } else {
      season = SEASONS[idx + 1];
    }
    terms.push({ key: termKey(season, academicYear), label: termLabel(season, academicYear), season, academicYear });
  }
  return terms;
}

/** Req 59 standard allowance: 34 h for semesters 1-4, 30 for 5-6, 28 for 7, 24 from 8; probation: 25% less, rounded up. */
function standardAllowance(semester, probation = false) {
  const s = Number(semester) || 1;
  const base = s <= 4 ? 34 : s <= 6 ? 30 : s === 7 ? 28 : 24;
  return probation ? Math.ceil(base * 0.75) : base;
}

const isProbation = (standing) => /probation/i.test(String(standing ?? ''));

/**
 * The credit-hour limit of each plan term. The student moves up one semester for every Winter or Spring term
 * (Summer does not count as a semester). `approvedExtra` = Map<termKey, hours> of approved extra hours.
 */
function termLimits(terms, { currentSemester, standing, approvedExtra = new Map() }) {
  const probation = isProbation(standing);
  let semester = Number(currentSemester) || 1;
  return terms.map((t) => {
    if (t.season !== 'SUMMER') semester += 1;
    const standard = standardAllowance(semester, probation);
    const extra = probation ? 0 : (approvedExtra.get(t.key) || 0); // Req 59: probation students cannot get an increase
    return { ...t, semester, standardLimit: standard, approvedExtra: extra, limit: Math.min(standard + extra, MAX_HOURS) };
  });
}

/** Is `course` offered in `term`? `published` = Set of course codes published in that term, or null if none yet. */
function isOffered(course, term, published = null) {
  if (published && published.size) return published.has(course.courseCode);
  const season = course.offeringSeason || 'BOTH';
  if (season === 'BOTH') return term.season === 'WINTER' || term.season === 'SPRING';
  return season === term.season;
}

/**
 * Checks the shape of the assignments sent by the browser. Hard errors (unknown course or term) are thrown by the
 * caller as 400; everything else is a validation issue shown on the page.
 * @param raw  { [courseCode]: termKey | '' }
 * @returns {{ ok: true, value: Map<string, string> } | { ok: false, errors: string[] }}
 */
function normalizeAssignments(raw, { remaining, terms }) {
  if (raw == null) return { ok: true, value: new Map() };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, errors: ['assignments must be an object of course code -> term.'] };
  const remainingCodes = new Set(remaining.map((c) => c.courseCode));
  const termKeys = new Set(terms.map((t) => t.key));
  const errors = [];
  const value = new Map();
  for (const [code, key] of Object.entries(raw)) {
    if (key === '' || key === null) continue; // left unassigned
    if (!remainingCodes.has(code)) errors.push(`${code} is not one of the student's remaining courses.`);
    else if (!termKeys.has(key)) errors.push(`${key} is not one of this plan's terms.`);
    else value.set(code, key);
  }
  return errors.length ? { ok: false, errors } : { ok: true, value };
}

/**
 * Validates a plan.
 * @param remaining    remaining courses from the academic history (courseCode, courseName, creditHours,
 *                     prerequisites, offeringSeason, reason)
 * @param terms        termLimits(...) output, each optionally with `published` (Set | null)
 * @param assignments  Map<courseCode, termKey>
 * @param exitExam     the student's open exit-exam request { courseCode, status } or null
 * @returns { issues, terms (with courses + hours), unassigned, exitExamCourse, complete, canSubmit }
 */
function validatePlan({ remaining, terms, assignments, exitExam = null }) {
  const issues = [];
  const byCode = new Map(remaining.map((c) => [c.courseCode, c]));
  const order = new Map(terms.map((t, i) => [t.key, i]));
  const approvedExam = exitExam?.status === 'APPROVED' && byCode.has(exitExam.courseCode) ? exitExam.courseCode : null;

  const termRows = terms.map((t) => ({ ...t, courses: [], hours: 0 }));
  const rowByKey = new Map(termRows.map((t) => [t.key, t]));
  for (const [code, key] of assignments) {
    const course = byCode.get(code);
    const row = rowByKey.get(key);
    row.courses.push(course);
    row.hours += Number(course.creditHours) || 0;
  }
  termRows.forEach((t) => t.courses.sort((a, b) => a.courseCode.localeCompare(b.courseCode)));

  // Offering season (and published offerings).
  for (const [code, key] of assignments) {
    const term = rowByKey.get(key);
    if (!isOffered(byCode.get(code), term, term.published)) {
      const how = term.published?.size ? `has no published offering in ${term.label}` : `is offered in ${String(byCode.get(code).offeringSeason || 'BOTH').toLowerCase()} only, not ${term.label}`;
      issues.push({ type: 'SEASON', courseCode: code, termKey: key, message: `${code} ${how}.` });
    }
  }

  // Prerequisite order: a prerequisite that is itself remaining must be in an earlier term (or covered by the exit exam).
  for (const [code, key] of assignments) {
    for (const pre of byCode.get(code).prerequisites || []) {
      if (!byCode.has(pre) || pre === approvedExam) continue; // passed, in progress, outside the major, or replaced by the exam
      const preKey = assignments.get(pre);
      if (!preKey) issues.push({ type: 'PREREQUISITE', courseCode: code, termKey: key, message: `${code} needs ${pre}, which is not in the plan yet.` });
      else if (order.get(preKey) >= order.get(key)) {
        issues.push({ type: 'PREREQUISITE', courseCode: code, termKey: key, message: `${code} needs ${pre} first, but ${pre} is in ${rowByKey.get(preKey).label}.` });
      }
    }
  }

  // Credit-hour limit per term.
  for (const t of termRows) {
    if (t.hours > t.limit) {
      issues.push({ type: 'CREDIT_LIMIT', termKey: t.key, message: `${t.label} has ${t.hours} credit hours; the limit is ${t.limit}.` });
    }
  }

  // Completeness (Req 107): every remaining course is assigned, except the failed course an approved exit exam replaces.
  const unassigned = remaining.filter((c) => !assignments.has(c.courseCode) && c.courseCode !== approvedExam);
  for (const c of unassigned) {
    const pendingExam = exitExam?.status === 'PENDING' && exitExam.courseCode === c.courseCode;
    issues.push({
      type: 'UNASSIGNED', courseCode: c.courseCode,
      message: pendingExam
        ? `${c.courseCode} is not assigned; its exit-exam request is still pending, so it must be placed unless the Coordinator approves the exam.`
        : `${c.courseCode} is not assigned to a term yet.`,
    });
  }

  const blocking = issues.filter((i) => i.type !== 'UNASSIGNED');
  return {
    issues,
    terms: termRows.map(({ published, ...t }) => ({ ...t, publishedOfferings: Boolean(published?.size) })),
    unassigned: unassigned.map((c) => c.courseCode),
    exitExamCourse: approvedExam && !assignments.has(approvedExam) ? approvedExam : null,
    complete: unassigned.length === 0,
    valid: blocking.length === 0,
    canSubmit: issues.length === 0,
  };
}

module.exports = {
  SEASONS, SEASON_LABEL, MAX_HOURS, termKey, termLabel, termFromDate, nextPlanTerms, standardAllowance, isProbation,
  termLimits, isOffered, normalizeAssignments, validatePlan,
};
