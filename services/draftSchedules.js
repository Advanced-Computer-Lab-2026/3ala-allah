// Person 4 (Sprint 2): building an advising student's draft schedule.
//   Req 62  create an open draft schedule (the student's scheduling preferences are shown while it is created)
//   Req 71  add an eligible non-mandatory course           Req 72  remove a non-mandatory course
//   Req 73  selected / allowed / extra / remaining hours   Req 74  save an incomplete draft and continue later
//   Req 79  all validation issues of the draft             Req 80  mark it Ready for Student Review
// The rules are pure functions in services/draftScheduleRules.js. Slots (Req 75-78) and process / reopen (Req 81-82)
// belong to Person 5 and use the same advising_schedules document (see INTEGRATION-DRAFTS.md).
const AdvisingSchedule = require('../models/AdvisingSchedule');
const AcademicRecord = require('../models/AcademicRecord');
const AcademicTerm = require('../models/AcademicTerm');
const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const SchedulingPreference = require('../models/SchedulingPreference');
const StudentProfile = require('../models/StudentProfile');
const User = require('../models/User');
const WorkflowAction = require('../models/WorkflowAction');
const { HttpError } = require('./httpError');
const { latestAttempts } = require('./gpa');
const { isPassingGrade } = require('./grades');
const { computeWorkflow, recordWorkflowAction } = require('./workflowStatus');
const { createNotification } = require('./inAppNotifications');
const { advisingTerm } = require('./extraHoursRules');
const { withSchedulingTransaction } = require('./schedulingTransaction');
const { changeSeats } = require('../controllers/templateController');
const { slotLabel, TYPE_LABEL, remainingOf, byWeek } = require('./offeringRules');
const { GUC_STUDENT_ID_REGEX } = require('./academicConfig');
const rules = require('./draftScheduleRules');

const STALE = 'The draft was changed by someone else while you were editing. Reload it and try again.';

// --------------------------------------------------------------------------------------------------------- loading

/** The advising student named in the URL: their id (UUID) or GUC student ID (64-12345). */
async function loadStudent(studentRef) {
  const ref = String(studentRef ?? '').trim();
  const profile = GUC_STUDENT_ID_REGEX.test(ref)
    ? await StudentProfile.findOne({ guc_student_id: ref }).lean()
    : await StudentProfile.findById(ref).lean();
  if (!profile) throw new HttpError(404, 'Student not found.');
  if (profile.student_type !== 'ADVISING') throw new HttpError(400, 'Only Advising Students have a draft schedule.');
  const user = await User.findById(profile._id).select('full_name guc_email').lean();
  return { profile, user };
}

/**
 * Any Advisor or Coordinator may OPEN any advising student (the Req 50-53 directory rule). Only the student's
 * assigned Advisor or a Coordinator may CHANGE the draft.
 */
function canEdit(viewer, profile) {
  return viewer?.role === 'COORDINATOR' || (viewer?.role === 'ADVISOR' && profile.assigned_advisor_id === viewer._id);
}
function assertCanEdit(viewer, profile) {
  if (canEdit(viewer, profile)) return;
  throw new HttpError(403, 'Only the student\'s assigned Advisor or a Coordinator can change this schedule.');
}

/** The term the draft is for: the one asked for, else the term whose advising is open now (or the next one). */
async function resolveTerm(termId) {
  const terms = await AcademicTerm.find({}).lean();
  if (termId) {
    const term = terms.find((t) => t._id === String(termId));
    if (!term) throw new HttpError(404, 'That academic term does not exist.');
    return { term, terms };
  }
  const term = advisingTerm(terms);
  if (!term) throw new HttpError(409, 'There is no academic term to build a schedule for. Ask the Administrator to create one.');
  return { term, terms };
}

/** The workflow status, calculated from the completed actions (never trusted from a stored value). */
async function statusOf(profile) {
  const actions = await WorkflowAction.find({ student_id: profile._id }).select('action_type created_at').lean();
  return computeWorkflow('ADVISING', actions).status;
}

/** Does an academic record belong to `term`? Records write the year as 2026-2027, terms as 2026/2027. */
const recordInTerm = (r, term) => Boolean(term)
  && String(r.semester_taken ?? '').toUpperCase() === String(term.season ?? '').toUpperCase()
  && String(r.academic_year ?? '').replace('/', '-') === String(term.academic_year ?? '').replace('/', '-');

/**
 * What the course rules need from the student's past (the same reading as Req 54 and Req 61).
 * "In progress" means taken in ANOTHER term: an in-progress record of the term this draft is for is that term's own
 * schedule (the courses being registered now), so it must not stop a course from being added back after a removal.
 */
async function academicPosition(profileId, term = null) {
  const records = await AcademicRecord.find({ student_id: profileId }).lean();
  const passed = new Set(latestAttempts(records).filter((r) => isPassingGrade(r.grade)).map((r) => r.course_code));
  const inProgress = new Set(records.filter((r) => r.status === 'IN_PROGRESS' && !recordInTerm(r, term)).map((r) => r.course_code));
  // Req 61: a failed or unattended course the student has not passed since is mandatory, unless its removal was approved.
  const outstanding = records.filter((r) => ['FAILED', 'UNATTENDED'].includes(r.status) && !passed.has(r.course_code));
  const removed = new Set(outstanding.filter((r) => r.removal_approved).map((r) => r.course_code));
  const mandatory = new Set(outstanding.map((r) => r.course_code).filter((c) => !removed.has(c)));
  return { passed, inProgress, mandatory };
}

/** Approved extra hours that are active in this term (paid or deferred), and the courses they added. */
async function activeExtraHours(studentId, termId) {
  const rows = await ExtraHoursRequest.find({ student_id: studentId, term_id: termId, extra_hours_active: true }).lean();
  const codes = new Set();
  for (const r of rows) for (const c of r.courses || []) if (c.schedule_addition !== 'REVOKED') codes.add(c.course_code);
  return { hours: rows.reduce((s, r) => s + (r.total_hours || 0), 0), codes };
}

const loadPreferences = (studentId) => SchedulingPreference.find({ student_id: studentId }).sort({ priority: 1, created_at: 1 }).lean();

/** Everything needed to show, check or change one student's draft for one term. */
async function loadContext(studentRef, termId) {
  const { profile, user } = await loadStudent(studentRef);
  const { term, terms } = await resolveTerm(termId);
  const [status, schedule, position, extra, preferences, offerings, courses] = await Promise.all([
    statusOf(profile),
    AdvisingSchedule.findOne({ student_id: profile._id, term_id: term._id }).lean(),
    academicPosition(profile._id, term),
    activeExtraHours(profile._id, term._id),
    loadPreferences(profile._id),
    CourseOffering.find({ term_id: term._id }).lean(),
    Course.find().lean(),
  ]);
  const catalogue = new Map(courses.map((c) => [c.course_code, c]));
  const offeringsById = new Map(offerings.map((o) => [o._id, o]));
  const offeringsByCode = new Map(offerings.map((o) => [o.course_code, o]));
  const { allowed, probation } = rules.creditAllowance({
    semester: profile.current_semester, standing: profile.academic_standing, advisingReasons: profile.advising_reasons || [],
  });
  const entries = schedule?.entries || [];
  const selected = entries.reduce((s, e) => s + (Number(catalogue.get(e.course_code)?.credit_hours) || 0), 0);
  const credits = rules.creditSummary({ selected, allowed, extra: extra.hours, probation });
  return { profile, user, term, terms, status, schedule, position, extra, preferences, catalogue, offeringsById, offeringsByCode, credits };
}

/** A course is mandatory when the entry says so (Req 63) or the student's records make it one (Req 61). */
const isMandatory = (ctx, entry) => Boolean(entry.mandatory) || ctx.position.mandatory.has(entry.course_code);

/** Mandatory courses that are published in this term but not in the draft (a course not offered cannot be missing). */
function missingMandatory(ctx) {
  const inDraft = new Set((ctx.schedule?.entries || []).map((e) => e.course_code));
  return [...ctx.position.mandatory].filter((code) => !inDraft.has(code) && ctx.offeringsByCode.get(code)?.is_published);
}

/** Mandatory courses with no published offering in this term: they cannot be scheduled now, which staff must see. */
function unofferedMandatory(ctx) {
  const inDraft = new Set((ctx.schedule?.entries || []).map((e) => e.course_code));
  return [...ctx.position.mandatory].filter((code) => !inDraft.has(code) && !ctx.offeringsByCode.get(code)?.is_published);
}

function issuesOf(ctx) {
  return rules.validationIssues({
    entries: ctx.schedule?.entries || [], offeringsById: ctx.offeringsById, catalogue: ctx.catalogue,
    passed: ctx.position.passed, missingMandatory: missingMandatory(ctx), unofferedMandatory: unofferedMandatory(ctx),
    termName: ctx.term?.name, credits: ctx.credits, preferences: ctx.preferences,
  });
}

// ------------------------------------------------------------------------------------------------------- presenting

const presentPreferences = (rows) => rows.map((r) => ({ type: r.preference_type, value: r.value, priority: r.priority, updated_at: r.updated_at }));

function presentEntry(ctx, entry) {
  const offering = ctx.offeringsById.get(entry.offering_id);
  const course = ctx.catalogue.get(entry.course_code);
  const groups = new Map((offering?.groups || []).map((g) => [g._id, g]));
  const slots = (entry.slot_ids || []).map((id) => groups.get(id)).filter(Boolean).sort(byWeek).map((g) => ({
    slot_id: g._id, type: g.type, type_label: TYPE_LABEL[g.type], group_number: g.group_number, day: g.day,
    start_time: g.start_time, end_time: g.end_time, room: g.room, remaining_capacity: remainingOf(g), label: slotLabel(g),
  }));
  const required = rules.requiredSlotTypes(offering);
  const mandatory = isMandatory(ctx, entry);
  const fromExtraHours = ctx.extra.codes.has(entry.course_code);
  return {
    offering_id: entry.offering_id,
    course_code: entry.course_code,
    course_name: entry.course_name ?? course?.course_name ?? null,
    credit_hours: course?.credit_hours ?? null,
    course_type: course?.course_type ?? null,
    mandatory,
    from_extra_hours: fromExtraHours,
    is_published: Boolean(offering?.is_published),
    required_slot_types: required,
    missing_slot_types: required.filter((t) => !slots.some((s) => s.type === t)),
    slots,
    added_at: entry.added_at ?? null,
    // Req 72: only a non-mandatory course can be removed here. Extra-hours courses leave through a refund (Req 102).
    can_remove: !mandatory && !fromExtraHours,
    remove_blocked_reason: mandatory ? 'Mandatory: use a removal request (Req 64).'
      : fromExtraHours ? 'Added through paid extra hours: cancel or refund the request instead.' : null,
  };
}

async function presentDraft(ctx, viewer) {
  const s = ctx.schedule;
  const issues = issuesOf(ctx);
  // Without a viewer (internal callers) only the status decides; with one, a non-assigned Advisor only looks.
  const canChange = viewer ? canEdit(viewer, ctx.profile) : true;
  const editable = canChange && rules.EDITABLE_STATUSES.includes(ctx.status);
  const savedBy = s?.last_saved_by ? await User.findById(s.last_saved_by).select('full_name').lean() : null;
  return {
    student: {
      id: ctx.profile._id, student_id: ctx.profile.guc_student_id, name: ctx.user?.full_name ?? null, major: ctx.profile.major,
      current_semester: ctx.profile.current_semester, academic_standing: ctx.profile.academic_standing,
      assigned_advisor_id: ctx.profile.assigned_advisor_id ?? null,
    },
    term: { id: ctx.term._id, name: ctx.term.name, season: ctx.term.season },
    terms: ctx.terms.filter((t) => new Date(t.term_end) >= new Date() || t._id === ctx.term._id)
      .sort((a, b) => new Date(a.term_start) - new Date(b.term_start)).map((t) => ({ id: t._id, name: t.name })),
    workflow_status: ctx.status,
    preferences: presentPreferences(ctx.preferences), // Req 62: shown while the draft is created and edited
    can_change: canChange,
    can_create: canChange && !s && rules.CREATABLE_STATUSES.includes(ctx.status),
    draft: s ? {
      id: s._id,
      version: s.version ?? 0,
      notes: s.notes ?? '',
      created_at: s.created_at,
      last_saved_at: s.last_saved_at ?? s.updated_at ?? null,
      last_saved_by: savedBy?.full_name ?? null,
      editable,
      courses: [...s.entries].sort(rules.byCode).map((e) => presentEntry(ctx, e)),
      credit_hours: ctx.credits, //                                                   Req 73
      issues, //                                                                      Req 79
      blocking_issues: issues.filter((i) => i.blocking).length,
      ready_blocker: rules.readyBlocker(ctx.status, issues), //                       Req 80 (null = allowed)
    } : null,
  };
}

// --------------------------------------------------------------------------------------------------------- writing

/** A version the client sent back must match the stored one (two people editing the same draft). */
function checkVersion(schedule, version) {
  if (version === undefined || version === null || version === '') return;
  if (!Number.isInteger(Number(version)) || Number(version) !== (schedule.version ?? 0)) throw new HttpError(409, STALE);
}

function requireDraft(ctx) {
  if (!ctx.schedule) throw new HttpError(404, `There is no draft schedule for ${ctx.term.name} yet. Create one first.`);
  if (!rules.EDITABLE_STATUSES.includes(ctx.status)) {
    throw new HttpError(409, `The schedule is "${ctx.status}". Only a draft can be changed${ctx.status === 'Processed' ? '; reopen it first' : ''}.`);
  }
}

/** Updates the draft only if nobody changed it since it was read; every change counts as a save (Req 74). */
async function writeDraft(schedule, update, by, extraFilter = {}) {
  const result = await AdvisingSchedule.updateOne(
    { _id: schedule._id, version: schedule.version ?? 0, ...extraFilter },
    { ...update, $inc: { version: 1 }, $set: { ...(update.$set || {}), last_saved_at: new Date(), last_saved_by: by } },
  );
  if (result.matchedCount === 0) throw new HttpError(409, STALE);
}

const safely = async (label, fn) => {
  try { return await fn(); } catch (error) { console.error(`Draft schedule ${label} failed:`, error.message); return null; }
};

// ------------------------------------------------------------------------------------------------------- the actions

/** GET: the draft (or why there is none yet), with the student's preferences. Req 62, 73, 74, 79. */
async function getDraft({ studentRef, termId, viewer }) {
  return presentDraft(await loadContext(studentRef, termId), viewer);
}

/** Req 62: create an open draft schedule. Preferences are optional and never block it. */
async function createDraft({ studentRef, termId, viewer }) {
  const ctx = await loadContext(studentRef, termId);
  assertCanEdit(viewer, ctx.profile);
  if (ctx.schedule) throw new HttpError(409, `${ctx.user?.full_name ?? 'This student'} already has a schedule for ${ctx.term.name}.`);
  if (!rules.CREATABLE_STATUSES.includes(ctx.status)) {
    throw new HttpError(409, `The student's schedule is "${ctx.status}", so a new draft cannot be created.`);
  }
  if (new Date(ctx.term.term_end) < new Date()) throw new HttpError(409, `${ctx.term.name} has already finished.`);

  await AdvisingSchedule.create({
    student_id: ctx.profile._id, term_id: ctx.term._id, entries: [], created_by: viewer._id,
    last_saved_at: new Date(), last_saved_by: viewer._id, version: 0,
  });
  if (ctx.status === 'Not Started') {
    await recordWorkflowAction(ctx.profile._id, 'DRAFT_CREATED', viewer._id, `Draft schedule for ${ctx.term.name} created`);
  }
  return getDraft({ studentRef: ctx.profile._id, termId: ctx.term._id });
}

/** GET: the courses that can be added now (Req 71), and the others with the reason they cannot. */
async function eligibleCourses({ studentRef, termId }) {
  const ctx = await loadContext(studentRef, termId);
  const inDraft = new Set((ctx.schedule?.entries || []).map((e) => e.course_code));
  const student = { major: ctx.profile.major, semester: ctx.profile.current_semester };
  const eligible = [];
  const notEligible = [];
  for (const offering of [...ctx.offeringsByCode.values()].sort(rules.byCode)) {
    const course = ctx.catalogue.get(offering.course_code);
    if (!course) continue;
    const reason = rules.ineligibleReason({
      course, offering, student, passed: ctx.position.passed, inProgress: ctx.position.inProgress, inDraft,
      mandatory: ctx.position.mandatory, remainingHours: ctx.credits.remaining,
    });
    const row = {
      offering_id: offering._id, course_code: course.course_code, course_name: course.course_name,
      credit_hours: course.credit_hours, course_type: course.course_type, prerequisites: course.prerequisites || [],
    };
    if (reason) notEligible.push({ ...row, reason }); else eligible.push(row);
  }
  return {
    term: { id: ctx.term._id, name: ctx.term.name },
    has_draft: Boolean(ctx.schedule),
    credit_hours: ctx.credits,
    mandatory_courses: [...ctx.position.mandatory].sort(),
    eligible,
    not_eligible: notEligible,
  };
}

/** Req 71: add an eligible, non-mandatory course. body = { courseCode | offeringId, version? } */
async function addCourse({ studentRef, termId, body = {}, viewer }) {
  const ctx = await loadContext(studentRef, termId);
  assertCanEdit(viewer, ctx.profile);
  requireDraft(ctx);
  checkVersion(ctx.schedule, body.version);

  const offering = body.offeringId
    ? ctx.offeringsById.get(String(body.offeringId))
    : ctx.offeringsByCode.get(String(body.courseCode ?? '').trim());
  if (!offering) throw new HttpError(404, 'That course is not offered in this term.');
  const course = ctx.catalogue.get(offering.course_code);
  if (!course) throw new HttpError(409, `${offering.course_code} is not in the course catalogue.`);

  const inDraft = new Set(ctx.schedule.entries.map((e) => e.course_code));
  const reason = rules.ineligibleReason({
    course, offering, student: { major: ctx.profile.major, semester: ctx.profile.current_semester },
    passed: ctx.position.passed, inProgress: ctx.position.inProgress, inDraft, mandatory: ctx.position.mandatory,
    remainingHours: ctx.credits.remaining,
  });
  if (reason) throw new HttpError(409, `${course.course_code} cannot be added: ${reason}`);

  await writeDraft(ctx.schedule, {
    $push: { entries: {
      offering_id: offering._id, course_code: offering.course_code, course_name: offering.course_name,
      slot_ids: [], mandatory: false, added_by: viewer._id, added_at: new Date(),
    } },
  }, viewer._id, { 'entries.course_code': { $ne: offering.course_code } });
  return getDraft({ studentRef: ctx.profile._id, termId: ctx.term._id });
}

/**
 * Req 72: remove a non-mandatory course. Its assigned slots give their seats back in the same transaction
 * (the seat counts are what Req 75-78 show as remaining capacity).
 */
async function removeCourse({ studentRef, termId, courseCode, version, viewer }) {
  const ctx = await loadContext(studentRef, termId);
  assertCanEdit(viewer, ctx.profile);
  requireDraft(ctx);
  checkVersion(ctx.schedule, version);

  const code = String(courseCode ?? '').trim();
  const entry = ctx.schedule.entries.find((e) => e.course_code === code);
  if (!entry) throw new HttpError(404, `${code} is not in the draft schedule.`);
  if (isMandatory(ctx, entry)) {
    throw new HttpError(409, `${code} is a mandatory course. It can only be removed through a mandatory-course removal request.`);
  }
  if (ctx.extra.codes.has(code)) {
    throw new HttpError(409, `${code} was added through paid extra hours. Cancel or refund the extra-hours request instead.`);
  }

  const pull = { $pull: { entries: { course_code: code } } };
  if ((entry.slot_ids || []).length) {
    await withSchedulingTransaction(async () => {
      await writeDraft(ctx.schedule, pull, viewer._id);
      await changeSeats([entry], -1);
    });
  } else {
    await writeDraft(ctx.schedule, pull, viewer._id);
  }
  return getDraft({ studentRef: ctx.profile._id, termId: ctx.term._id });
}

/** Req 73 on its own (the draft response carries it too). */
async function creditHours({ studentRef, termId }) {
  const ctx = await loadContext(studentRef, termId);
  return { term: { id: ctx.term._id, name: ctx.term.name }, has_draft: Boolean(ctx.schedule), ...ctx.credits };
}

/** Req 74: save the incomplete draft (with the Advisor's notes) to continue later. Validation issues do not block it. */
async function saveDraft({ studentRef, termId, body = {}, viewer }) {
  const ctx = await loadContext(studentRef, termId);
  assertCanEdit(viewer, ctx.profile);
  requireDraft(ctx);
  checkVersion(ctx.schedule, body.version);
  const notes = body.notes === undefined ? ctx.schedule.notes ?? '' : String(body.notes ?? '').trim();
  if (notes.length > 1000) throw new HttpError(400, 'Notes can be at most 1000 characters.', { errors: { notes: 'Too long.' } });
  await writeDraft(ctx.schedule, { $set: { notes } }, viewer._id);
  return getDraft({ studentRef: ctx.profile._id, termId: ctx.term._id });
}

/** Req 79: all validation issues of the draft. */
async function validation({ studentRef, termId }) {
  const ctx = await loadContext(studentRef, termId);
  if (!ctx.schedule) throw new HttpError(404, `There is no draft schedule for ${ctx.term.name} yet.`);
  const issues = issuesOf(ctx);
  return {
    term: { id: ctx.term._id, name: ctx.term.name },
    workflow_status: ctx.status,
    valid: !issues.some((i) => i.blocking),
    blocking_issues: issues.filter((i) => i.blocking).length,
    issues,
  };
}

/**
 * Req 80: mark a complete and valid draft Ready for Student Review. Every required course and lecture, tutorial and
 * lab slot must be assigned and no blocking issue may remain. The student can then read the schedule
 * (GET /api/schedule/me) and send pre-processing slot-change requests (Person 1).
 */
async function markReady({ studentRef, termId, body = {}, viewer }) {
  const ctx = await loadContext(studentRef, termId);
  assertCanEdit(viewer, ctx.profile);
  if (!ctx.schedule) throw new HttpError(404, `There is no draft schedule for ${ctx.term.name} yet.`);
  checkVersion(ctx.schedule, body.version);
  const issues = issuesOf(ctx);
  const blocker = rules.readyBlocker(ctx.status, issues);
  if (blocker) throw new HttpError(409, blocker, { validation: issues.filter((i) => i.blocking) });

  // Claim the version first: of two clicks at the same moment only one moves the workflow.
  await writeDraft(ctx.schedule, { $set: {} }, viewer._id);
  await recordWorkflowAction(ctx.profile._id, 'SENT_FOR_STUDENT_REVIEW', viewer._id, `${ctx.term.name} schedule ready for student review`);
  await safely('notification', () => createNotification(ctx.profile._id,
    `Your ${ctx.term.name} schedule is ready for your review. Open "My schedule" to see it.`));
  return getDraft({ studentRef: ctx.profile._id, termId: ctx.term._id });
}

module.exports = {
  getDraft, createDraft, eligibleCourses, addCourse, removeCourse, creditHours, saveDraft, validation, markReady,
  // for Person 5 (slots, process, reopen) and Person 3 (mandatory courses), so the rules stay in one place:
  loadContext, issuesOf, canEdit, assertCanEdit, requireDraft, checkVersion, writeDraft,
};
