// Person 4 (Sprint 2, Req 62, 71-74, 79, 80): the rules of an advising student's draft schedule.
// Pure functions, no database -> unit tested in tests/draftScheduleRules.unit.test.js.
// The database side (load, save, workflow) is services/draftSchedules.js.
const { standardAllowance, isProbation } = require('./graduationRules');
const { inScope, semesterFor } = require('./academicHistory');
const { timetableClashes } = require('./templateRules');
const { slotLabel, TYPE_LABEL, DAY_LABEL } = require('./offeringRules');

// Courses and notes can only change while the schedule is a draft: before Ready for Student Review (Req 80), or
// after a processed schedule was reopened (Req 82: "Reopening returns the schedule to Draft status").
const EDITABLE_STATUSES = ['Draft', 'Reopened'];
// A draft can be created when the student has none yet. "Draft" / "Reopened" are allowed too, for a student whose
// status moved (seed data, an extra-hours request) before the schedule document existed.
const CREATABLE_STATUSES = ['Not Started', 'Draft', 'Reopened'];
const SLOT_TYPES = ['LECTURE', 'TUTORIAL', 'LAB'];

const byCode = (a, b) => String(a.course_code).localeCompare(String(b.course_code), undefined, { numeric: true });

// --------------------------------------------------------------------------------------------- credit hours (Req 73)

/**
 * Req 59 allowance: 34 h for semesters 1-4, 30 for 5-6, 28 for 7, 24 from 8. Probation: 25% less, rounded up,
 * and no increase. Probation comes from the academic standing or the PROBATION advising reason.
 */
function creditAllowance({ semester, standing, advisingReasons = [] }) {
  const probation = isProbation(standing) || advisingReasons.includes('PROBATION');
  return { allowed: standardAllowance(semester, probation), probation };
}

/**
 * Req 73: selected, allowed, extra and remaining credit hours.
 *   extra     = approved extra hours that are active for this term (paid or deferred, Req 91-92). Probation: always 0.
 *   remaining = allowed + extra - selected. Negative = over the limit (a blocking validation issue, Req 79).
 */
function creditSummary({ selected = 0, allowed = 0, extra = 0, probation = false }) {
  const approvedExtra = probation ? 0 : Math.max(0, Number(extra) || 0);
  const limit = allowed + approvedExtra;
  return { selected, allowed, extra: approvedExtra, limit, remaining: limit - selected, over_limit: selected > limit, probation };
}

// ------------------------------------------------------------------------------------------- course eligibility (Req 71)

/**
 * Why `course` cannot be added to the draft, or null when it can. Req 70 (Person 3) is the full list of eligible
 * courses; these are the same rules, applied to one course at the moment the Advisor adds it:
 *   published offering in the term, part of the student's major, not later than the student's semester,
 *   not passed, not being taken right now, prerequisites passed, not already in the draft, not mandatory
 *   (mandatory courses are selected with Req 63), and the hours fit the allowance plus approved extra hours.
 * @param {object} p
 * @param {object} p.course       course_catalogue row
 * @param {object|null} p.offering course_offerings row of the term, or null when the course is not offered
 * @param {object} p.student      { major, semester }
 * @param {Set<string>} p.passed       course codes whose latest attempt passed
 * @param {Set<string>} p.inProgress   course codes the student is taking right now
 * @param {Set<string>} p.inDraft      course codes already in the draft
 * @param {Set<string>} p.mandatory    the student's mandatory course codes
 * @param {number|null} p.remainingHours  hours left (Req 73); null = do not check hours (listing only)
 */
function ineligibleReason({ course, offering, student, passed, inProgress, inDraft, mandatory, remainingHours = null }) {
  const code = course.course_code;
  if (inDraft.has(code)) return 'Already in the draft schedule.';
  if (!offering) return 'Not offered in this term.';
  if (!offering.is_published) return 'The offering is not published yet.';
  if (mandatory.has(code)) return 'A mandatory course. Add it from the mandatory courses (Req 63).';
  if (passed.has(code)) return 'Already passed.';
  if (inProgress.has(code)) return 'The student is taking it right now.';
  if (!inScope(course, student.major)) return `Not part of the ${student.major} study plan.`;
  const semester = semesterFor(course, student.major);
  if (semester && student.semester && Number(semester) > Number(student.semester)) {
    return `A semester ${semester} course; the student is in semester ${student.semester}.`;
  }
  const missing = (course.prerequisites || []).filter((p) => !passed.has(p));
  if (missing.length) return `Needs ${missing.join(', ')} to be passed first.`;
  if (!(course.credit_hours > 0)) return 'Has no credit hours in the catalogue.';
  if (remainingHours !== null && course.credit_hours > remainingHours) {
    return remainingHours <= 0
      ? 'No credit hours are left. Approved extra hours are needed first.'
      : `Needs ${course.credit_hours} credit hours but only ${remainingHours} are left.`;
  }
  return null;
}

// --------------------------------------------------------------------------------------------- validation (Req 79, 80)

/** The kinds of class an offering has: a course with labs needs a lab slot, a course without tutorials needs none. */
const requiredSlotTypes = (offering) => SLOT_TYPES.filter((t) => (offering?.groups || []).some((g) => g.type === t));

const issue = (code, message, { course_code = null, blocking = true } = {}) => ({ code, blocking, course_code, message });

const ISSUE_LABEL = {
  EMPTY_SCHEDULE: 'Empty schedule',
  MISSING_MANDATORY: 'Missing mandatory course',
  MANDATORY_NOT_OFFERED: 'Mandatory course not offered',
  UNPUBLISHED_OFFERING: 'Unpublished offering',
  MISSING_SLOT: 'Missing slot',
  EXTRA_SLOT: 'Too many slots',
  PREREQUISITE: 'Prerequisite not met',
  TIMETABLE_CLASH: 'Timetable clash',
  CAPACITY: 'Over capacity',
  CREDIT_HOURS: 'Credit hours',
  PREFERENCE: 'Preference not met',
};

/**
 * Req 79: every validation issue of a draft. Blocking issues stop Ready for Student Review (Req 80) and processing
 * (Req 81). Preferences are only shown as warnings: they are never guaranteed (Req 57).
 * @param {object} p
 * @param {object[]} p.entries          advising_schedules.entries
 * @param {Map<string, object>} p.offeringsById  the entries' offerings
 * @param {Map<string, object>} p.catalogue      course_code -> course_catalogue row
 * @param {Set<string>} p.passed
 * @param {string[]} p.missingMandatory  mandatory course codes offered in the term but not in the draft
 * @param {string[]} [p.unofferedMandatory] mandatory course codes with no published offering in the term (warning only)
 * @param {string} [p.termName]
 * @param {object} p.credits             creditSummary()
 * @param {object[]} [p.preferences]     scheduling_preferences rows
 */
function validationIssues({ entries = [], offeringsById = new Map(), catalogue = new Map(), passed = new Set(),
  missingMandatory = [], unofferedMandatory = [], termName = 'this term', credits, preferences = [] }) {
  const issues = [];
  if (!entries.length) issues.push(issue('EMPTY_SCHEDULE', 'The schedule has no courses yet.'));

  for (const code of [...missingMandatory].sort()) {
    issues.push(issue('MISSING_MANDATORY', `${code} is a mandatory course and is not in the schedule.`, { course_code: code }));
  }
  // Not blocking: the course cannot be scheduled this term, but staff must not lose sight of it (Req 61, 64, 79).
  for (const code of [...unofferedMandatory].sort()) {
    issues.push(issue('MANDATORY_NOT_OFFERED', `${code} is a mandatory course but has no published offering in ${termName}. `
      + 'Plan it for a term that offers it, or request its removal.', { course_code: code, blocking: false }));
  }

  const allSlots = [];
  for (const entry of [...entries].sort(byCode)) {
    const code = entry.course_code;
    const offering = offeringsById.get(entry.offering_id);
    if (!offering) {
      issues.push(issue('UNPUBLISHED_OFFERING', `${code} is no longer offered in this term.`, { course_code: code }));
      continue;
    }
    if (!offering.is_published) {
      issues.push(issue('UNPUBLISHED_OFFERING', `The ${code} offering is not published.`, { course_code: code }));
    }

    const course = catalogue.get(code);
    const missingPre = (course?.prerequisites || []).filter((p) => !passed.has(p));
    if (missingPre.length) {
      issues.push(issue('PREREQUISITE', `${code} needs ${missingPre.join(', ')} to be passed first.`, { course_code: code }));
    }

    const groups = new Map((offering.groups || []).map((g) => [g._id, g]));
    const slots = [];
    for (const id of entry.slot_ids || []) {
      const g = groups.get(id);
      if (!g) {
        issues.push(issue('MISSING_SLOT', `A slot of ${code} was deleted from the offering. Assign another one.`, { course_code: code }));
        continue;
      }
      slots.push({ ...g, course_code: code });
    }
    for (const type of requiredSlotTypes(offering)) {
      const count = slots.filter((s) => s.type === type).length;
      if (count === 0) issues.push(issue('MISSING_SLOT', `${code} has no ${TYPE_LABEL[type].toLowerCase()} slot assigned.`, { course_code: code }));
      if (count > 1) issues.push(issue('EXTRA_SLOT', `${code} has ${count} ${TYPE_LABEL[type].toLowerCase()} slots; keep one.`, { course_code: code }));
    }
    for (const s of slots) {
      // The student's own seat is already counted in assigned_count, so only MORE than the capacity is a problem.
      if (Number(s.assigned_count || 0) > Number(s.max_capacity || 0)) {
        issues.push(issue('CAPACITY', `${code} ${slotLabel(s)} has ${s.assigned_count} students for ${s.max_capacity} seats.`, { course_code: code }));
      }
    }
    allSlots.push(...slots);
  }

  for (const message of timetableClashes(allSlots)) issues.push(issue('TIMETABLE_CLASH', `${message}.`));

  if (credits?.over_limit) {
    const extra = credits.extra ? ` + ${credits.extra} approved extra` : '';
    issues.push(issue('CREDIT_HOURS', `${credits.selected} credit hours are selected but the limit is ${credits.limit} (${credits.allowed} allowed${extra}).`));
  }

  // Warnings only: a day the student asked to keep free, or to avoid, has classes.
  const busyDays = new Set(allSlots.map((s) => DAY_LABEL[s.day]));
  for (const p of preferences) {
    if (['DAY_OFF', 'AVOIDED_DAY'].includes(p.preference_type) && busyDays.has(p.value)) {
      const what = p.preference_type === 'DAY_OFF' ? 'as a day off' : 'to avoid';
      issues.push(issue('PREFERENCE', `The student asked for ${p.value} ${what}, but it has classes.`, { blocking: false }));
    }
  }

  return issues.map((i) => ({ ...i, label: ISSUE_LABEL[i.code] ?? i.code }));
}

/** Req 80: may the draft be marked Ready for Student Review? Returns the reason it may not, or null. */
function readyBlocker(status, issues) {
  if (!EDITABLE_STATUSES.includes(status)) return `The schedule is "${status}", not a draft.`;
  const blocking = issues.filter((i) => i.blocking);
  if (blocking.length) return `Fix ${blocking.length} blocking validation issue${blocking.length === 1 ? '' : 's'} first.`;
  return null;
}

module.exports = {
  EDITABLE_STATUSES, CREATABLE_STATUSES, SLOT_TYPES, ISSUE_LABEL,
  creditAllowance, creditSummary, ineligibleReason, requiredSlotTypes, validationIssues, readyBlocker, byCode,
};
