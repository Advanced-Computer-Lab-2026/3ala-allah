// Person 7: graduation plans.
//   Req 103  Advisor creates a plan and assigns every remaining course to the next Winter, Spring or Summer term
//   Req 106  an unfinished plan is saved as a private draft, visible only to the creating Advisor
// The rules themselves are in services/graduationRules.js (pure, unit tested).
const GraduationPlan = require('../models/GraduationPlan');
const ExitExamRequest = require('../models/ExitExamRequest');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const AcademicTerm = require('../models/AcademicTerm');
const CourseOffering = require('../models/CourseOffering');
const StudentProfile = require('../models/StudentProfile');
const User = require('../models/User');
const { HttpError } = require('./httpError');
const { getCurrentTerm } = require('./termRules');
const { loadAcademics } = require('./studentAcademics');
const rules = require('./graduationRules');

const STATUS_LABEL = { DRAFT: 'Draft', SUBMITTED: 'Submitted', ACCEPTED: 'Accepted' };
// Coordinator-approved extra-hours requests (Req 87) raise that term's limit.
const APPROVED_EXTRA_HOURS = ['AWAITING_PAYMENT_CHOICE', 'PAID', 'DEFERRED'];

/** The three plan terms for a NEW plan: after the term running now (or the season of today's date). */
async function newPlanTerms(now = new Date()) {
  const current = await getCurrentTerm(now);
  const base = current && new Date(current.term_start) <= now
    ? { season: current.season, academicYear: current.academic_year }
    : rules.termFromDate(now);
  return rules.nextPlanTerms(base);
}

const storedTerms = (plan) => plan.terms.map((t) => ({ key: t.key, label: t.label, season: t.season, academicYear: t.academic_year }));

/**
 * Everything the rules need about the plan terms: the stored academic term (if the Administrator created it),
 * its published offerings, approved extra hours, and the credit-hour limit of each term.
 */
async function termContext(terms, profile) {
  const stored = await AcademicTerm.find({ $or: terms.map((t) => ({ season: t.season, academic_year: t.academicYear })) }).lean();
  const termIdByKey = new Map(stored.map((s) => [rules.termKey(s.season, s.academic_year), s._id]));
  const termIds = [...termIdByKey.values()];
  const [offerings, extra] = await Promise.all([
    termIds.length ? CourseOffering.find({ term_id: { $in: termIds }, is_published: true }).select('term_id course_code').lean() : [],
    termIds.length ? ExtraHoursRequest.find({ student_id: profile._id, term_id: { $in: termIds }, status: { $in: APPROVED_EXTRA_HOURS } }).select('term_id total_hours').lean() : [],
  ]);
  const keyByTermId = new Map([...termIdByKey].map(([k, id]) => [id, k]));
  const approvedExtra = new Map();
  for (const e of extra) {
    const key = keyByTermId.get(e.term_id);
    approvedExtra.set(key, (approvedExtra.get(key) || 0) + (e.total_hours || 0));
  }
  const limited = rules.termLimits(terms, { currentSemester: profile.current_semester, standing: profile.academic_standing, approvedExtra });
  return limited.map((t) => {
    const id = termIdByKey.get(t.key);
    const codes = offerings.filter((o) => o.term_id === id).map((o) => o.course_code);
    return { ...t, termId: id ?? null, published: codes.length ? new Set(codes) : null };
  });
}

/** The student's open exit-exam request (pending or approved), if any. */
const openExitExam = (studentId) => ExitExamRequest.findOne({ student_id: studentId, is_open: true }).lean();

/** Runs the rules for a student and a set of assignments. */
async function evaluate({ profile, terms, rawAssignments }) {
  const [{ remaining, history }, exam, withLimits] = await Promise.all([
    loadAcademics(profile), openExitExam(profile._id), termContext(terms, profile),
  ]);
  const normalized = rules.normalizeAssignments(rawAssignments, { remaining, terms });
  if (!normalized.ok) throw new HttpError(400, normalized.errors[0], { errors: { assignments: normalized.errors } });
  const validation = rules.validatePlan({
    remaining, terms: withLimits, assignments: normalized.value,
    exitExam: exam ? { courseCode: exam.course_code, status: exam.status, requestNumber: exam.request_number } : null,
  });
  return { remaining, history, exam, assignments: normalized.value, validation };
}

const toAssignments = (plan) => Object.fromEntries(plan.terms.flatMap((t) => t.courses.map((c) => [c, t.key])));
const toTermsDoc = (terms, assignments) => terms.map((t) => ({
  key: t.key, label: t.label, season: t.season, academic_year: t.academicYear,
  courses: [...assignments].filter(([, k]) => k === t.key).map(([c]) => c).sort(),
}));

const presentExam = (exam) => (exam ? {
  id: exam._id, requestNumber: exam.request_number, courseCode: exam.course_code, status: exam.status, coordinatorNote: exam.coordinator_note,
} : null);

async function studentSummary(profile) {
  const user = await User.findById(profile._id).select('full_name guc_email').lean();
  return {
    id: profile._id, studentId: profile.guc_student_id, fullName: user?.full_name ?? null, email: user?.guc_email ?? null,
    major: profile.major, currentSemester: profile.current_semester, academicStanding: profile.academic_standing,
  };
}

/** The JSON of one plan, validated against the student's CURRENT academic record. */
async function presentPlan(plan) {
  const profile = await StudentProfile.findById(plan.student_id).lean();
  if (!profile) throw new HttpError(404, 'The student of this plan no longer exists.');
  const [student, advisor, decider, evaluated] = await Promise.all([
    studentSummary(profile),
    User.findById(plan.advisor_id).select('full_name guc_email').lean(),
    plan.decision?.by ? User.findById(plan.decision.by).select('full_name').lean() : null,
    evaluate({ profile, terms: storedTerms(plan), rawAssignments: toAssignments(plan) }).catch((e) => ({ error: e.message })),
  ]);
  return {
    id: plan._id,
    status: plan.status,
    statusLabel: plan.status === 'DRAFT' && plan.decision?.result === 'REJECTED' ? 'Returned draft' : STATUS_LABEL[plan.status],
    student,
    advisor: advisor ? { id: advisor._id, fullName: advisor.full_name, email: advisor.guc_email } : null,
    assignments: toAssignments(plan),
    remaining: evaluated.remaining ?? [],
    validation: evaluated.validation ?? null,
    validationError: evaluated.error ?? null,
    exitExam: presentExam(evaluated.exam),
    createdAt: plan.created_at,
    updatedAt: plan.updated_at,
    submittedAt: plan.submitted_at,
    decision: plan.decision?.result ? { ...plan.decision, byName: decider?.full_name ?? null } : null,
    history: plan.history,
  };
}

// ------------------------------------------------------------------------------------------------ Advisor

/**
 * Req 103: what the Advisor needs to build a plan for one student - the plan terms and limits, the remaining courses,
 * the exit-exam request, the Advisor's own plan for this student (if any) and whether another plan is already
 * submitted or accepted. Other Advisors' drafts are never shown (Req 106).
 */
async function planningContext(profile, advisorId) {
  const [mine, locked] = await Promise.all([
    GraduationPlan.findOne({ student_id: profile._id, advisor_id: advisorId }).lean(),
    GraduationPlan.findOne({ student_id: profile._id, is_locked: true }).select('advisor_id status').lean(),
  ]);
  const terms = mine ? storedTerms(mine) : await newPlanTerms();
  const evaluated = await evaluate({ profile, terms, rawAssignments: mine ? toAssignments(mine) : {} });
  let lockedBy = null;
  if (locked && locked.advisor_id !== advisorId) {
    const other = await User.findById(locked.advisor_id).select('full_name').lean();
    lockedBy = { status: locked.status, statusLabel: STATUS_LABEL[locked.status], advisorName: other?.full_name ?? null };
  }
  return {
    student: await studentSummary(profile),
    gpa: evaluated.history.gpa,
    completedHours: evaluated.history.completedHours,
    remaining: evaluated.remaining,
    validation: evaluated.validation,
    exitExam: presentExam(evaluated.exam),
    plan: mine ? await presentPlan(mine) : null,
    otherPlan: lockedBy,
  };
}

/** Validates without saving, so the page can show the issues while the Advisor assigns courses. */
async function preview({ profile, advisorId, assignments }) {
  const mine = await GraduationPlan.findOne({ student_id: profile._id, advisor_id: advisorId }).lean();
  const terms = mine ? storedTerms(mine) : await newPlanTerms();
  const { validation } = await evaluate({ profile, terms, rawAssignments: assignments });
  return { validation };
}

/** Req 103 + 106: create the Advisor's plan for this student and save it as a private draft (finished or not). */
async function createPlan({ profile, advisorId, assignments }) {
  if (profile.student_type !== 'ADVISING') throw new HttpError(400, 'Graduation plans are for advising students.');
  const terms = await newPlanTerms();
  const evaluated = await evaluate({ profile, terms, rawAssignments: assignments });
  try {
    const plan = await GraduationPlan.create({
      student_id: profile._id,
      advisor_id: advisorId,
      status: 'DRAFT',
      terms: toTermsDoc(terms, evaluated.assignments),
      history: [{ action: 'CREATED', by: advisorId }],
    });
    return presentPlan(plan.toObject());
  } catch (error) {
    if (error.code === 11000) throw new HttpError(409, 'You already have a graduation plan for this student. Open it to continue editing.');
    throw error;
  }
}

/** The Advisor's own plans (drafts included), newest first. query.status narrows the list. */
async function listMine(advisorId, query = {}) {
  const filter = { advisor_id: advisorId };
  const status = String(query.status ?? '').toUpperCase();
  if (status) {
    if (!STATUS_LABEL[status]) throw new HttpError(400, 'Unknown status.');
    filter.status = status;
  }
  const plans = await GraduationPlan.find(filter).sort({ updated_at: -1 }).lean();
  const ids = plans.map((p) => p.student_id);
  const [profiles, users] = await Promise.all([
    StudentProfile.find({ _id: { $in: ids } }).select('guc_student_id major current_semester').lean(),
    User.find({ _id: { $in: ids } }).select('full_name').lean(),
  ]);
  const profileBy = new Map(profiles.map((p) => [p._id, p]));
  const nameBy = new Map(users.map((x) => [x._id, x.full_name]));
  return plans.map((p) => ({
    id: p._id,
    status: p.status,
    statusLabel: p.status === 'DRAFT' && p.decision?.result === 'REJECTED' ? 'Returned draft' : STATUS_LABEL[p.status],
    student: { id: p.student_id, studentId: profileBy.get(p.student_id)?.guc_student_id, fullName: nameBy.get(p.student_id),
      major: profileBy.get(p.student_id)?.major, currentSemester: profileBy.get(p.student_id)?.current_semester },
    terms: p.terms.map((t) => ({ key: t.key, label: t.label, courses: t.courses.length })),
    assignedCourses: p.terms.reduce((n, t) => n + t.courses.length, 0),
    updatedAt: p.updated_at,
    submittedAt: p.submitted_at,
    decision: p.decision?.result ? { result: p.decision.result, note: p.decision.note, at: p.decision.at } : null,
  }));
}

/**
 * One plan, if this user may see it. Req 106: a draft is visible only to its creating Advisor.
 * Req 110: the Coordinator sees every submitted (or accepted) plan.
 */
async function getPlanFor(id, user) {
  const plan = await GraduationPlan.findById(String(id)).lean();
  if (!plan || !canSee(plan, user)) throw new HttpError(404, 'Graduation plan not found.');
  return presentPlan(plan);
}

function canSee(plan, user) {
  if (user.role === 'ADVISOR') return plan.advisor_id === user._id;
  if (user.role === 'COORDINATOR') return plan.status !== 'DRAFT';
  if (user.role === 'STUDENT') return plan.student_id === user._id && plan.status === 'ACCEPTED'; // Req 114
  return false;
}

// ------------------------------------------------------------------------------ Req 104, 105, 107 (Advisor)

/** The Advisor's own plan, or 404 (other Advisors' plans are private, so they do not "exist" for this Advisor). */
async function ownPlan(id, advisorId) {
  const plan = await GraduationPlan.findOne({ _id: String(id), advisor_id: advisorId }).lean();
  if (!plan) throw new HttpError(404, 'Graduation plan not found.');
  return plan;
}

const notDraft = (plan, verb) => new HttpError(409, plan.status === 'ACCEPTED'
  ? `This plan was accepted by the Coordinator and cannot be ${verb}.`
  : `This plan has been submitted and cannot be ${verb} while it waits for the Coordinator's decision.`);

/** Req 104: change the course assignments of a draft. A submitted (or accepted) plan cannot be updated. */
async function updatePlan({ id, advisorId, assignments }) {
  const plan = await ownPlan(id, advisorId);
  if (plan.status !== 'DRAFT') throw notDraft(plan, 'updated');
  const profile = await StudentProfile.findById(plan.student_id).lean();
  const terms = storedTerms(plan);
  const evaluated = await evaluate({ profile, terms, rawAssignments: assignments });
  // Conditional on DRAFT: a submission that happened a moment ago wins and this update is refused.
  const updated = await GraduationPlan.findOneAndUpdate(
    { _id: plan._id, advisor_id: advisorId, status: 'DRAFT' },
    { $set: { terms: toTermsDoc(terms, evaluated.assignments) }, $push: { history: { action: 'UPDATED', by: advisorId } } },
    { returnDocument: 'after' },
  ).lean();
  if (!updated) throw notDraft(await ownPlan(id, advisorId), 'updated');
  return presentPlan(updated);
}

/** Req 105: delete a draft. A submitted (or accepted) plan cannot be deleted. */
async function deletePlan({ id, advisorId }) {
  const plan = await ownPlan(id, advisorId);
  if (plan.status !== 'DRAFT') throw notDraft(plan, 'deleted');
  const { deletedCount } = await GraduationPlan.deleteOne({ _id: plan._id, advisor_id: advisorId, status: 'DRAFT' });
  if (!deletedCount) throw notDraft(await ownPlan(id, advisorId), 'deleted');
  return { deleted: true, id: plan._id };
}

/**
 * Req 107: submit a finished plan. Allowed only when every remaining course is assigned to the next Winter, Spring or
 * Summer term (or the only unassigned failed course has an APPROVED exit exam) and no rule is broken. `assignments`
 * (optional) saves the latest changes in the same step. The plan becomes read-only (SUBMITTED, is_locked) and the
 * Coordinators are notified. Only one plan per student can be submitted or accepted at a time.
 */
async function submitPlan({ id, advisorId, assignments }) {
  const plan = await ownPlan(id, advisorId);
  if (plan.status !== 'DRAFT') throw notDraft(plan, 'submitted again');
  const profile = await StudentProfile.findById(plan.student_id).lean();
  const terms = storedTerms(plan);
  const evaluated = await evaluate({ profile, terms, rawAssignments: assignments ?? toAssignments(plan) });
  if (!evaluated.validation.canSubmit) {
    const first = evaluated.validation.issues[0];
    throw new HttpError(422, `The plan cannot be submitted yet: ${first.message}`, { validation: evaluated.validation });
  }
  const now = new Date();
  let updated;
  try {
    updated = await GraduationPlan.findOneAndUpdate(
      { _id: plan._id, advisor_id: advisorId, status: 'DRAFT' },
      {
        $set: {
          status: 'SUBMITTED', is_locked: true, submitted_at: now, terms: toTermsDoc(terms, evaluated.assignments),
          exit_exam_request_id: evaluated.validation.exitExamCourse ? evaluated.exam._id : null,
        },
        $push: { history: { action: 'SUBMITTED', by: advisorId, at: now } },
      },
      { returnDocument: 'after' },
    ).lean();
  } catch (error) {
    if (error.code === 11000) throw new HttpError(409, 'Another graduation plan for this student is already submitted or accepted.');
    throw error;
  }
  if (!updated) throw notDraft(await ownPlan(id, advisorId), 'submitted again');

  const student = await studentSummary(profile);
  const { notifyCoordinators } = require('./exitExams');
  await notifyCoordinators(`A graduation plan for ${student.fullName} (${student.studentId}) was submitted and needs your decision.`);
  return presentPlan(updated);
}

// ------------------------------------------------------------------------------ Req 110-113 (Coordinator)
const REVIEW_STATUSES = ['SUBMITTED', 'ACCEPTED']; // drafts are private to their Advisor (Req 106, 110, 111)
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function parseDate(value, endOfDay) {
  if (!value) return null;
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}` : value);
  if (Number.isNaN(d.getTime())) throw new HttpError(400, `"${value}" is not a valid date.`);
  return d;
}

/**
 * Req 110-112: every submitted plan for the Coordinator (never drafts).
 *   status     SUBMITTED | ACCEPTED                     (Req 111)
 *   advisorId  the creating Advisor                     (Req 111)
 *   from, to   submission date range, YYYY-MM-DD        (Req 111)
 *   q          student ID, or the Advisor's name / GUC email (Req 112); the student's name also matches
 */
async function listSubmitted(query = {}) {
  const filter = { status: { $in: REVIEW_STATUSES } };
  const status = String(query.status ?? '').toUpperCase();
  if (status) {
    if (!REVIEW_STATUSES.includes(status)) throw new HttpError(400, 'Status must be Submitted or Accepted. Drafts are private to their Advisor.');
    filter.status = status;
  }
  if (query.advisorId) filter.advisor_id = String(query.advisorId);
  const from = parseDate(query.from, false);
  const to = parseDate(query.to, true);
  if (from || to) filter.submitted_at = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
  if (from && to && from > to) throw new HttpError(400, 'The "from" date must be before the "to" date.');

  const q = String(query.q ?? '').trim();
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    const [profiles, advisors, students] = await Promise.all([
      StudentProfile.find({ guc_student_id: rx }).select('_id').lean(),
      User.find({ role: 'ADVISOR', $or: [{ full_name: rx }, { guc_email: rx }] }).select('_id').lean(),
      User.find({ role: 'STUDENT', full_name: rx }).select('_id').lean(),
    ]);
    filter.$or = [
      { student_id: { $in: [...profiles, ...students].map((p) => p._id) } },
      { advisor_id: { $in: advisors.map((a) => a._id) } },
    ];
  }

  const limit = Math.min(Math.max(parseInt(query.limit, 10) || 20, 1), 100);
  const total = await GraduationPlan.countDocuments(filter);
  const totalPages = Math.max(Math.ceil(total / limit), 1);
  const page = Math.min(Math.max(parseInt(query.page, 10) || 1, 1), totalPages);
  const plans = await GraduationPlan.find(filter).sort({ submitted_at: -1 }).skip((page - 1) * limit).limit(limit).lean();

  const ids = [...new Set(plans.flatMap((p) => [p.student_id, p.advisor_id]))];
  const [users, profiles] = await Promise.all([
    User.find({ _id: { $in: ids } }).select('full_name guc_email').lean(),
    StudentProfile.find({ _id: { $in: plans.map((p) => p.student_id) } }).select('guc_student_id major current_semester').lean(),
  ]);
  const userBy = new Map(users.map((x) => [x._id, x]));
  const profileBy = new Map(profiles.map((p) => [p._id, p]));
  const awaiting = await GraduationPlan.countDocuments({ status: 'SUBMITTED' });
  return {
    plans: plans.map((p) => ({
      id: p._id,
      status: p.status,
      statusLabel: STATUS_LABEL[p.status],
      student: { id: p.student_id, studentId: profileBy.get(p.student_id)?.guc_student_id, fullName: userBy.get(p.student_id)?.full_name,
        major: profileBy.get(p.student_id)?.major, currentSemester: profileBy.get(p.student_id)?.current_semester },
      advisor: { id: p.advisor_id, fullName: userBy.get(p.advisor_id)?.full_name, email: userBy.get(p.advisor_id)?.guc_email },
      assignedCourses: p.terms.reduce((n, t) => n + t.courses.length, 0),
      usesExitExam: Boolean(p.exit_exam_request_id),
      submittedAt: p.submitted_at,
      decision: p.decision?.result ? { result: p.decision.result, at: p.decision.at } : null,
    })),
    total, page, totalPages, awaiting,
  };
}

/** Filter drop-down values: statuses and the Advisors who have submitted plans. */
async function reviewFilterOptions() {
  const advisorIds = await GraduationPlan.distinct('advisor_id', { status: { $in: REVIEW_STATUSES } });
  const advisors = await User.find({ _id: { $in: advisorIds } }).select('full_name guc_email').sort({ full_name: 1 }).lean();
  return {
    statuses: REVIEW_STATUSES.map((value) => ({ value, label: STATUS_LABEL[value] })),
    advisors: advisors.map((a) => ({ value: a._id, label: a.full_name, email: a.guc_email })),
  };
}

/**
 * Req 113: accept or reject a SUBMITTED plan with a response note.
 *   accept -> ACCEPTED: the student can complete the remaining requirements within one year; the student can see it.
 *   reject -> back to DRAFT (private to its Advisor again, unlocked) so it can be corrected and resubmitted.
 * One conditional update, so two Coordinators cannot decide the same plan twice.
 */
async function decidePlan(id, { decision, note, by }) {
  const result = { ACCEPT: 'ACCEPTED', REJECT: 'REJECTED' }[String(decision ?? '').toUpperCase()];
  if (!result) throw new HttpError(400, 'Choose accept or reject.', { errors: { decision: 'Choose accept or reject.' } });
  const text = String(note ?? '').trim();
  if (!text) throw new HttpError(400, 'Write a response note for the Advisor.', { errors: { note: 'A response note is required.' } });
  if (text.length > 1000) throw new HttpError(400, 'The note must be at most 1000 characters.', { errors: { note: 'Too long.' } });

  const now = new Date();
  const updated = await GraduationPlan.findOneAndUpdate(
    { _id: String(id), status: 'SUBMITTED' },
    {
      $set: {
        status: result === 'ACCEPTED' ? 'ACCEPTED' : 'DRAFT',
        is_locked: result === 'ACCEPTED',
        decision: { result, note: text, by, at: now },
      },
      $push: { history: { action: result, by, at: now, note: text } },
    },
    { returnDocument: 'after' },
  ).lean();
  if (!updated) {
    const plan = await GraduationPlan.findById(String(id)).select('status decision').lean();
    // A draft that was never submitted stays private (404). A plan the Coordinator already accepted, or rejected back
    // to a draft (possibly a moment ago by another Coordinator), was decided (409).
    if (!plan || (plan.status === 'DRAFT' && !plan.decision?.result)) throw new HttpError(404, 'Submitted graduation plan not found.');
    throw new HttpError(409, 'This plan has already been decided.');
  }

  const profile = await StudentProfile.findById(updated.student_id).lean();
  const student = await studentSummary(profile);
  const { notify } = require('./exitExams');
  if (result === 'ACCEPTED') {
    await notify(updated.advisor_id, `The graduation plan for ${student.fullName} (${student.studentId}) was accepted. Note: ${text}`);
    await notify(updated.student_id, `Your graduation plan was accepted by the Coordinator. You can view it under "Graduation plan". Note: ${text}`);
  } else {
    await notify(updated.advisor_id, `The graduation plan for ${student.fullName} (${student.studentId}) was rejected and returned to your drafts. Note: ${text}`);
    await notify(updated.student_id, `Your graduation plan was rejected and returned to your advisor for correction. Note: ${text}`);
  }
  return presentPlan(updated);
}

module.exports = {
  STATUS_LABEL, newPlanTerms, storedTerms, termContext, evaluate, toAssignments, toTermsDoc, presentPlan, studentSummary,
  planningContext, preview, createPlan, listMine, getPlanFor, canSee, updatePlan, deletePlan, submitPlan,
  listSubmitted, reviewFilterOptions, decidePlan, myAcceptedPlan,
};

// ------------------------------------------------------------------------------------------ Req 114 (student)

/** Req 114: the Advising Student's accepted plan, or null. Drafts and plans waiting for the Coordinator are hidden. */
async function myAcceptedPlan(studentId) {
  const profile = await StudentProfile.findById(studentId).lean();
  if (!profile || profile.student_type !== 'ADVISING') throw new HttpError(403, 'Graduation plans are only available to Advising Students.');
  const plan = await GraduationPlan.findOne({ student_id: studentId, status: 'ACCEPTED' }).lean();
  return plan ? presentPlan(plan) : null;
}
