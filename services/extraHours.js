// Person 8 (Sprint 2): extra-hours requests, Coordinator review, status history, withdrawal.
//   Req 83  an Advisor requests extra credit hours for an advising student (courses + hours, eligibility, cost)
//   Req 84  the Coordinator views all requests and their details       Req 85 search by student ID
//   Req 86  filter by Advisor, Coordinator decision, settlement option and settlement status
//   Req 87  the Coordinator approves or rejects with a response note   Req 88 the student views the approved request
//   Req 95  status and decision history                                Req 96 the Advisor withdraws before approval
// The student's side (choose, pay, defer, retry: Req 90-93) is in services/extraHoursSettlement.js.
// The rules themselves are pure functions in services/extraHoursRules.js.
const { randomBytes } = require('node:crypto');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const StudentProfile = require('../models/StudentProfile');
const User = require('../models/User');
const AcademicTerm = require('../models/AcademicTerm');
const AcademicRecord = require('../models/AcademicRecord');
const AdvisingSchedule = require('../models/AdvisingSchedule');
const CourseOffering = require('../models/CourseOffering');
const Course = require('../models/Course');
const GraduationPlan = require('../models/GraduationPlan');
const { HttpError } = require('./httpError');
const { latestAttempts } = require('./gpa');
const { inScope } = require('./academicHistory');
const { isPassingGrade } = require('./grades');
const { createNotification } = require('./inAppNotifications');
const { ACTION_TYPES, computeWorkflow, recordWorkflowAction, defaultStatus } = require('./workflowStatus');
const rules = require('./extraHoursRules');

const { egp } = rules;
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ------------------------------------------------------------------------------------------------ small shared helpers

/** Runs a follow-up (notification, workflow, pending-request flag) that must never undo the action that already happened. */
async function safely(label, fn) {
  try { return await fn(); } catch (error) { console.error(`Extra-hours ${label} failed:`, error.message); return null; }
}
const notify = (userId, message) => (userId ? safely('notification', () => createNotification(userId, message)) : null);
async function notifyCoordinators(message) {
  const coordinators = await User.find({ role: 'COORDINATOR', account_status: 'ACTIVE' }).select('_id').lean();
  await Promise.all(coordinators.map((c) => notify(c._id, message)));
}

// workflow action -> the status it produces, for Advising Students (built from computeWorkflow so it never drifts).
const TRANSITIONS = Object.fromEntries(
  ACTION_TYPES.map((type) => [type, computeWorkflow('ADVISING', [{ action_type: type, created_at: new Date() }]).status])
    .filter(([, status]) => status !== defaultStatus('ADVISING')),
);

/** The request is open (somebody must act): keep the student's "pending request type" flag (Req 52) in step. */
const flagPending = (studentId) => safely('pending flag', () => StudentProfile.updateOne({ _id: studentId }, { $addToSet: { pending_request_types: 'EXTRA_HOURS' } }));
const clearPending = (studentId) => safely('pending flag', () => StudentProfile.updateOne({ _id: studentId }, { $pull: { pending_request_types: 'EXTRA_HOURS' } }));
const moveWorkflow = (studentId, action, by, note, context) => safely('workflow status', () => recordWorkflowAction(studentId, action, by, note, context));

const newRequestNumber = () => `EH-${new Date().getFullYear()}-${randomBytes(3).toString('hex').toUpperCase()}`;
const failMessage = (check) => (check.code === 'NOT_ON_PROBATION' ? check.detail : `${check.label}. ${check.detail}`);

// ------------------------------------------------------------------------------------------------ academic position

/** Everything about a student's past that the course rules need. */
async function academicPosition(profile) {
  const [records, courses] = await Promise.all([AcademicRecord.find({ student_id: profile._id }).lean(), Course.find().lean()]);
  const attempts = latestAttempts(records);
  return {
    catalogue: new Map(courses.map((c) => [c.course_code, c])),
    passed: new Set(attempts.filter((r) => isPassingGrade(r.grade)).map((r) => r.course_code)),
    // Repeated = the student already sat this course and did not pass it (failed or unattended); new = never taken.
    // Prices differ (Req 83). Passed courses cannot be requested at all (see whyNotRequestable).
    repeated: new Set(records.filter((r) => ['FAILED', 'UNATTENDED'].includes(r.status)).map((r) => r.course_code)),
    inProgress: new Set(records.filter((r) => r.status === 'IN_PROGRESS').map((r) => r.course_code)),
  };
}

async function resolveTerm(termId) {
  const terms = await AcademicTerm.find({}).lean();
  if (termId) {
    const term = terms.find((t) => t._id === String(termId));
    if (!term) throw new HttpError(404, 'That academic term does not exist.');
    if (new Date(term.term_end) < new Date()) throw new HttpError(409, `${term.name} has already finished.`);
    return { term, terms };
  }
  const term = rules.advisingTerm(terms);
  if (!term) throw new HttpError(409, 'There is no academic term to request extra hours for. Ask the Administrator to create one.');
  return { term, terms };
}

/** Published offerings of the term: Map<course_code, offering_id>. Empty when the term has none yet. */
async function publishedOfferings(term) {
  const rows = await CourseOffering.find({ term_id: term._id, is_published: true }).select('course_code').lean();
  return new Map(rows.map((o) => [o.course_code, o._id]));
}

/**
 * Why a course cannot be asked for as extra hours, or null when it can (Req 83). The form's course list and the server
 * check use this one rule: offered in the term, part of the student's major, not passed, not already taken or in
 * progress, prerequisites passed, and some credit hours.
 */
function whyNotRequestable(course, { profile, position, term, published, taken }) {
  const code = course.course_code;
  if (!isOfferedIn(course, term, published)) return `is not offered in ${term.name}`;
  if (!inScope(course, profile.major)) return `is not part of the ${profile.major} study plan`;
  if (position.passed.has(code)) return 'has already been passed';
  if (taken.has(code)) return taken.get(code);
  if (position.inProgress.has(code)) return 'is a course the student is taking right now';
  const missing = (course.prerequisites || []).filter((p) => !position.passed.has(p));
  if (missing.length) return `needs ${missing.join(', ')} to be passed first`;
  if (!(course.credit_hours > 0)) return 'has no credit hours in the catalogue';
  return null;
}

function isOfferedIn(course, term, published) {
  if (published.size) return published.has(course.course_code); // Req 27: only published offerings can be scheduled
  const season = course.offering_season || 'BOTH';
  return season === 'BOTH' ? ['WINTER', 'SPRING'].includes(term.season) : season === term.season;
}

/** Codes that are already in this term's schedule or in another open / active request, so they cannot be requested again. */
async function takenCodes(studentId, term, exceptRequestId = null) {
  const [schedule, requests] = await Promise.all([
    AdvisingSchedule.findOne({ student_id: studentId, term_id: term._id }).lean(),
    ExtraHoursRequest.find({ student_id: studentId, term_id: term._id, $or: [{ is_open: true }, { extra_hours_active: true }] }).lean(),
  ]);
  const taken = new Map();
  for (const e of schedule?.entries ?? []) taken.set(e.course_code, 'is already in the term schedule');
  for (const r of requests) if (r._id !== exceptRequestId) for (const c of r.courses) taken.set(c.course_code, `is already in extra-hours request ${r.request_number ?? r._id}`);
  return taken;
}

const activeExtraHours = async (studentId, termId) => {
  const rows = await ExtraHoursRequest.find({ student_id: studentId, term_id: termId, extra_hours_active: true }).select('total_hours').lean();
  return rows.reduce((s, r) => s + (r.total_hours || 0), 0);
};
const graduatingWithinYear = async (studentId) => Boolean(await GraduationPlan.exists({ student_id: studentId, status: 'ACCEPTED' }));

/** The Req 83 eligibility of a student for `requestedHours` more hours in `term`. */
async function eligibilityFor(profile, term, requestedHours, extra = {}) {
  const [active, graduating] = await Promise.all([activeExtraHours(profile._id, term._id), graduatingWithinYear(profile._id)]);
  return rules.evaluateEligibility({
    semester: profile.current_semester, standing: profile.academic_standing, advisingReasons: profile.advising_reasons || [],
    activeExtraHours: active, requestedHours, graduatingWithinYear: graduating, ...extra,
  });
}

// ------------------------------------------------------------------------------------------------------- assessing

/**
 * Checks a chosen set of courses for a student and a term WITHOUT saving anything.
 * Returns the costed courses, the problems found with individual courses and the eligibility result. The client's
 * prices are never used: hours and repeated / new are always read from the catalogue and the academic records.
 */
async function assess({ profile, term, courseCodes, exceptRequestId = null }) {
  const [position, published, taken] = await Promise.all([academicPosition(profile), publishedOfferings(term), takenCodes(profile._id, term, exceptRequestId)]);
  const problems = [];
  const chosen = [];
  for (const code of courseCodes) {
    const course = position.catalogue.get(code);
    if (!course) { problems.push(`${code} is not in the course catalogue.`); continue; }
    const why = whyNotRequestable(course, { profile, position, term, published, taken });
    if (why) { problems.push(`${code} ${why}.`); continue; }
    chosen.push({
      course_code: course.course_code, course_name: course.course_name, credit_hours: course.credit_hours,
      repeated: position.repeated.has(code), offering_id: published.get(code) ?? null,
    });
  }
  const costed = rules.costCourses(chosen);
  const eligibility = await eligibilityFor(profile, term, costed.total_hours);
  return { ...costed, problems, eligibility, published: published.size > 0 };
}

const presentCourse = (c) => ({
  course_code: c.course_code, course_name: c.course_name, credit_hours: c.credit_hours, repeated: c.repeated,
  price_per_hour: c.price_per_hour, price_per_hour_egp: egp(c.price_per_hour), subtotal: c.subtotal, subtotal_egp: egp(c.subtotal),
  schedule_addition: c.schedule_addition ?? null,
});

/** POST .../quote: the cost and eligibility of a selection, without saving (the form shows it live). */
async function quote({ profile, body = {} }) {
  const codes = cleanCodes(body.courseCodes, { allowEmpty: true });
  const { term } = await resolveTerm(body.termId);
  const a = await assess({ profile, term, courseCodes: codes });
  return {
    term: { id: term._id, name: term.name },
    courses: a.courses.map(presentCourse), problems: a.problems,
    total_hours: a.total_hours, total_amount: a.total_amount, total_amount_egp: egp(a.total_amount),
    eligibility: a.eligibility,
  };
}

function cleanCodes(raw, { allowEmpty = false } = {}) {
  if (raw === undefined || raw === null) raw = [];
  if (!Array.isArray(raw)) throw new HttpError(400, 'courseCodes must be a list of course codes.');
  const codes = [...new Set(raw.map((c) => String(c ?? '').trim()).filter(Boolean))];
  if (codes.some((c) => c.length > 20)) throw new HttpError(400, 'A course code is too long.');
  if (!allowEmpty && codes.length === 0) throw new HttpError(400, 'Choose at least one course.', { errors: { courseCodes: 'Choose at least one course.' } });
  if (codes.length > rules.MAX_COURSES_PER_REQUEST) throw new HttpError(400, `A request can include at most ${rules.MAX_COURSES_PER_REQUEST} courses.`);
  return codes;
}

// -------------------------------------------------------------------------------------- the form's data (Req 83)

/** GET /student/:studentRef : everything the "Request extra hours" form shows. */
async function studentContext({ profile, user, advisor, termId, viewerId }) {
  const { term, terms } = await resolveTerm(termId);
  const [position, published, taken, eligibility, open, requests] = await Promise.all([
    academicPosition(profile), publishedOfferings(term), takenCodes(profile._id, term), eligibilityFor(profile, term, 0),
    ExtraHoursRequest.findOne({ student_id: profile._id, term_id: term._id, is_open: true }).lean(),
    ExtraHoursRequest.find({ student_id: profile._id }).sort({ created_at: -1 }).lean(),
  ]);
  const candidates = [...position.catalogue.values()]
    .filter((c) => !whyNotRequestable(c, { profile, position, term, published, taken }))
    .sort((a, b) => a.course_code.localeCompare(b.course_code, undefined, { numeric: true }))
    .map((c) => ({
      course_code: c.course_code, course_name: c.course_name, credit_hours: c.credit_hours, course_type: c.course_type,
      repeated: position.repeated.has(c.course_code), price_per_hour_egp: egp(rules.pricePerHour(position.repeated.has(c.course_code))),
    }));
  return {
    student: {
      id: profile._id, student_id: profile.guc_student_id, name: user.full_name, email: user.guc_email, major: profile.major,
      current_semester: profile.current_semester, academic_standing: profile.academic_standing, advisor_name: advisor?.full_name ?? null,
      workflow_status: profile.workflow_status ?? defaultStatus('ADVISING'),
    },
    term: { id: term._id, name: term.name },
    terms: terms.filter((t) => new Date(t.term_end) >= new Date()).sort((a, b) => new Date(a.term_start) - new Date(b.term_start)).map((t) => ({ id: t._id, name: t.name })),
    eligibility,
    prices: { new_egp: egp(rules.PRICE_PER_HOUR.NEW), repeated_egp: egp(rules.PRICE_PER_HOUR.REPEATED) },
    open_request: open ? { id: open._id, request_number: open.request_number, status: open.status, status_label: rules.STATUS_LABEL[open.status] } : null,
    can_request: !eligibility.probation && !open && eligibility.remainingExtraHours > 0 && profile.workflow_status !== 'Processed',
    blocked_reason: eligibility.probation ? 'Probation students cannot receive extra hours.'
      : open ? `Request ${open.request_number} is still open (${rules.STATUS_LABEL[open.status].toLowerCase()}).`
        : profile.workflow_status === 'Processed' ? 'The schedule is already processed. Reopen it before requesting extra hours.'
          : eligibility.remainingExtraHours <= 0 ? `No extra hours are possible: ${eligibility.checks.find((c) => c.code === 'WITHIN_MAX_TOTAL').detail} ${eligibility.graduatingWithinYear ? '' : 'Without an accepted graduation plan the limit is 3 hours above the standard allowance.'}`.trim() : null,
    courses: candidates,
    requests: await presentMany(requests, { role: 'ADVISOR', _id: viewerId ?? null }),
  };
}

// --------------------------------------------------------------------------------------------------- create (Req 83)

/** Req 83: the Advisor submits a request. body = { courseCodes: ['MNGT 601'], termId?, reason? } */
async function createRequest({ profile, user, advisor, body = {} }) {
  const codes = cleanCodes(body.courseCodes);
  const reason = String(body.reason ?? '').trim();
  if (reason.length > 500) throw new HttpError(400, 'The reason must be at most 500 characters.', { errors: { reason: 'Too long.' } });
  const { term } = await resolveTerm(body.termId);

  if (profile.workflow_status === 'Processed') throw new HttpError(409, 'This student\'s schedule is already processed. Reopen it before requesting extra hours.');
  const open = await ExtraHoursRequest.findOne({ student_id: profile._id, term_id: term._id, is_open: true }).lean();
  if (open) throw new HttpError(409, `Request ${open.request_number} for ${term.name} is still ${rules.STATUS_LABEL[open.status].toLowerCase()}. Wait for it to finish or withdraw it first.`);

  const a = await assess({ profile, term, courseCodes: codes });
  if (a.problems.length) throw new HttpError(409, a.problems[0], { errors: { problems: a.problems } });
  const failed = a.eligibility.checks.find((c) => !c.passed);
  if (failed) throw new HttpError(409, failMessage(failed), { errors: { eligibility: a.eligibility } });

  const before = profile.workflow_status || defaultStatus('ADVISING');
  let created;
  for (let attempt = 0; attempt < 5 && !created; attempt += 1) {
    try {
      created = await ExtraHoursRequest.create({
        request_number: newRequestNumber(), student_id: profile._id, advisor_id: advisor._id, term_id: term._id,
        courses: a.courses, total_hours: a.total_hours, total_amount: a.total_amount,
        status: 'PENDING_APPROVAL', is_open: true, reason: reason || null, eligibility: a.eligibility,
        workflow_restore: rules.restoreActionFor(before, TRANSITIONS),
        history: [{ status: 'PENDING_APPROVAL', by: advisor._id, note: reason || 'Extra hours requested' }],
      });
    } catch (error) {
      if (error.code !== 11000) throw error;
      if (error.keyPattern?.student_id) throw new HttpError(409, 'This student already has an open extra-hours request for this term.');
      // otherwise the random request number collided: try another
    }
  }
  if (!created) throw new HttpError(503, 'Could not create the request. Please try again.');

  await moveWorkflow(profile._id, 'STUDENT_ACCEPTED', advisor._id, `Extra hours requested (${created.request_number})`); // -> Pending Approval
  await flagPending(profile._id);
  const summary = `${a.total_hours} extra hour${a.total_hours === 1 ? '' : 's'} (${a.courses.map((c) => c.course_code).join(', ')}), EGP ${egp(a.total_amount)}`;
  await notifyCoordinators(`Extra-hours request ${created.request_number} for ${user.full_name} (${profile.guc_student_id}): ${summary}. It needs your decision.`);
  await notify(profile._id, `Your advisor ${advisor.full_name} requested ${summary}. You will be notified of the Coordinator's decision.`);
  return details(created._id, { role: 'ADVISOR', _id: advisor._id });
}

// ----------------------------------------------------------------------------------------------------------- presenting

/** What this viewer may do with the request, decided on the server so the page only has to draw buttons. */
function actionsFor(r, viewer) {
  const a = { can_withdraw: false, can_decide: false, can_choose: false, can_pay: false, can_defer: false, can_retry: false };
  if (viewer.role === 'ADVISOR') a.can_withdraw = r.status === 'PENDING_APPROVAL' && r.advisor_id === viewer._id;
  if (viewer.role === 'COORDINATOR') a.can_decide = r.status === 'PENDING_APPROVAL';
  if (viewer.role === 'STUDENT' && r.student_id === viewer._id && r.is_open && rules.SETTLEABLE.includes(r.status)) {
    a.can_choose = a.can_pay = a.can_defer = true;
    a.can_retry = ['FAILED', 'CANCELLED'].includes(r.status);
  }
  return a;
}

/** One plain sentence about what happens next, written for whoever is reading it. */
function nextStep(r, role) {
  const student = role === 'STUDENT';
  switch (r.status) {
    case 'PENDING_APPROVAL': return 'Waiting for the Coordinator\'s decision.';
    case 'AWAITING_PAYMENT_CHOICE':
      return student ? 'Approved. Choose to pay now or add the amount to your next installment.'
        : 'Approved. Waiting for the student to pay now or add the amount to the next installment.';
    case 'FAILED': case 'CANCELLED':
      if (!r.is_open) return 'The deferred charge was cancelled by the Coordinator and the extra hours were revoked.';
      return student ? 'Your gateway payment did not complete and nothing was charged. Retry, pay from your wallet or add it to your next installment.'
        : 'The gateway payment did not complete. The student can retry, pay by wallet or add the amount to the next installment.';
    case 'PAID': return 'Paid. The extra hours are active.';
    case 'DEFERRED': return `Deferred${r.installment?.label ? ` to the ${r.installment.label}` : ' to the next installment'}. The extra hours are active.`;
    case 'REFUNDED': return student ? 'Refunded to your wallet and the extra hours were revoked.' : 'Refunded to the student\'s wallet and the extra hours were revoked.';
    case 'REJECTED': return 'Rejected by the Coordinator.';
    case 'WITHDRAWN': return 'Withdrawn by the Advisor before a decision.';
    default: return null;
  }
}

/** Loads the people / terms a set of requests refers to, once. */
async function loadRelated(requests) {
  const studentIds = [...new Set(requests.map((r) => r.student_id))];
  const termIds = [...new Set(requests.map((r) => r.term_id).filter(Boolean))];
  const profiles = await StudentProfile.find({ _id: { $in: studentIds } }).lean();
  const userIds = new Set(studentIds);
  for (const r of requests) {
    [r.advisor_id, r.decision?.by, ...(r.history || []).map((h) => h.by)].filter(Boolean).forEach((id) => userIds.add(id));
  }
  for (const p of profiles) if (p.assigned_advisor_id) userIds.add(p.assigned_advisor_id);
  const [users, terms] = await Promise.all([
    User.find({ _id: { $in: [...userIds] } }).select('full_name guc_email').lean(),
    termIds.length ? AcademicTerm.find({ _id: { $in: termIds } }).select('name').lean() : [],
  ]);
  return {
    users: new Map(users.map((u) => [u._id, u])),
    profiles: new Map(profiles.map((p) => [p._id, p])),
    terms: new Map(terms.map((t) => [t._id, t])),
  };
}

function presentOne(r, rel, viewer) {
  const person = (id) => (id && rel.users.get(id) ? { id, name: rel.users.get(id).full_name, email: rel.users.get(id).guc_email } : null);
  const profile = rel.profiles.get(r.student_id);
  const decision = rules.decisionOf(r.status);
  const settled = rules.SETTLEMENT_STATUSES.includes(r.status);
  const open = (r.gateway_sessions || []).find((s) => s.status === 'OPEN' && Date.now() - new Date(s.created_at).getTime() < rules.GATEWAY_SESSION_MINUTES * 60_000);
  return {
    id: r._id,
    request_number: r.request_number ?? null,
    status: r.status,
    status_label: rules.STATUS_LABEL[r.status],
    next_step: nextStep(r, viewer.role),
    submitted_at: r.created_at,
    updated_at: r.updated_at,
    student: {
      id: r.student_id, student_id: profile?.guc_student_id ?? null, name: person(r.student_id)?.name ?? null, email: person(r.student_id)?.email ?? null,
      major: profile?.major ?? null, current_semester: profile?.current_semester ?? null, academic_standing: profile?.academic_standing ?? null,
    },
    advisor: person(r.advisor_id),
    term: r.term_id ? { id: r.term_id, name: rel.terms.get(r.term_id)?.name ?? null } : null,
    reason: r.reason ?? null,
    courses: (r.courses || []).map(presentCourse),
    total_hours: r.total_hours,
    total_amount: r.total_amount,
    total_amount_egp: egp(r.total_amount),
    eligibility: r.eligibility ?? null, // the checks as they were when the request was made (Req 84)
    decision: {
      result: decision, label: rules.DECISION_LABEL[decision],
      note: r.decision?.note ?? null, by: person(r.decision?.by), at: r.decision?.at ?? null,
    },
    settlement: {
      status: settled ? r.status : null, status_label: settled ? rules.STATUS_LABEL[r.status] : null,
      option: r.settlement_option ?? null, option_label: r.settlement_option ? rules.OPTION_LABEL[r.settlement_option] : null,
      method: r.payment_method ?? null, method_label: r.payment_method ? rules.METHOD_LABEL[r.payment_method] : null,
      chosen: r.payment_choice ?? null, // picked but not confirmed yet (Req 90)
      installment: r.installment?.label ? { label: r.installment.label, due_date: r.installment.due_date ?? null } : null,
    },
    extra_hours_active: Boolean(r.extra_hours_active),
    open_gateway_session: open ? { session_id: open.session_id, reference: open.reference, checkout_path: `/gateway/${r._id}/${open.session_id}` } : null,
    gateway_attempts: (r.gateway_sessions || []).filter((s) => s.status !== 'OPEN').length,
    actions: actionsFor(r, viewer),
    history: (r.history || []).map((h) => ({ status: h.status, status_label: rules.STATUS_LABEL[h.status], at: h.at, by: person(h.by)?.name ?? null, note: h.note ?? null })),
  };
}

async function presentMany(requests, viewer) {
  if (!requests.length) return [];
  const rel = await loadRelated(requests);
  return requests.map((r) => presentOne(r, rel, viewer));
}

/** One request, scoped to who is asking. Admins have no business here (they see the financial records instead). */
async function details(id, viewer) {
  const r = await ExtraHoursRequest.findById(String(id)).lean();
  if (!r) throw new HttpError(404, 'Extra-hours request not found.');
  if (viewer.role === 'STUDENT' && r.student_id !== viewer._id) throw new HttpError(404, 'Extra-hours request not found.');
  if (!['STUDENT', 'ADVISOR', 'COORDINATOR'].includes(viewer.role)) throw new HttpError(403, 'You do not have access to extra-hours requests.');
  const [presented] = await presentMany([r], viewer);
  if (viewer.role === 'COORDINATOR' && r.status === 'PENDING_APPROVAL') {
    // The Coordinator decides on today's facts: show the checks again as they stand now.
    const [profile, term] = await Promise.all([StudentProfile.findById(r.student_id).lean(), AcademicTerm.findById(r.term_id).lean()]);
    if (profile && term) presented.eligibility_now = await eligibilityFor(profile, term, r.total_hours);
  }
  return presented;
}

// ------------------------------------------------------------------------------------------------ lists (Req 84-86, 95)

const clampInt = (v, d, lo, hi) => Math.min(Math.max(parseInt(v, 10) || d, lo), hi);

/**
 * Req 84-86 (Coordinator): every request, newest first.
 * query = { q, advisor, decision, settlementOption, settlementStatus, page, limit }
 *   q                 Req 85 student ID (starts with, e.g. 53-10) or request number
 *   advisor           Req 86 the requesting Advisor's id
 *   decision          Req 86 PENDING | APPROVED | REJECTED | WITHDRAWN
 *   settlementOption  Req 86 PAY_NOW | NEXT_INSTALLMENT
 *   settlementStatus  Req 86 AWAITING_PAYMENT_CHOICE | PAID | DEFERRED | FAILED | CANCELLED | REFUNDED
 * Unknown values answer 400, they are never silently ignored.
 */
async function listAll(query = {}, viewer) {
  const filter = {};
  const and = [];
  const q = typeof query.q === 'string' ? query.q.trim() : '';
  if (q) {
    if (q.length > 60) throw new HttpError(400, 'The search text is too long.');
    const rx = new RegExp(`^${escapeRegex(q)}`, 'i');
    const students = await StudentProfile.find({ guc_student_id: rx }).select('_id').lean();
    and.push({ $or: [{ student_id: { $in: students.map((s) => s._id) } }, { request_number: rx }] });
  }
  if (query.advisor) filter.advisor_id = String(query.advisor);
  if (query.decision) {
    const d = String(query.decision).toUpperCase();
    if (!rules.DECISION_STATUSES[d]) throw new HttpError(400, 'Unknown Coordinator decision.', { errors: { allowed: Object.keys(rules.DECISION_STATUSES) } });
    and.push({ status: { $in: rules.DECISION_STATUSES[d] } });
  }
  if (query.settlementOption) {
    const o = String(query.settlementOption).toUpperCase();
    if (!ExtraHoursRequest.SETTLEMENT_OPTIONS.includes(o)) throw new HttpError(400, 'Unknown settlement option.', { errors: { allowed: ExtraHoursRequest.SETTLEMENT_OPTIONS } });
    filter.settlement_option = o;
  }
  if (query.settlementStatus) {
    const s = String(query.settlementStatus).toUpperCase();
    if (!rules.SETTLEMENT_STATUSES.includes(s)) throw new HttpError(400, 'Unknown settlement status.', { errors: { allowed: rules.SETTLEMENT_STATUSES } });
    and.push({ status: s });
  }
  if (and.length) filter.$and = and;

  const limit = clampInt(query.limit, 20, 1, 100);
  const total = await ExtraHoursRequest.countDocuments(filter);
  const totalPages = Math.max(Math.ceil(total / limit), 1);
  const page = Math.min(clampInt(query.page, 1, 1, 1_000_000), totalPages);
  const [rows, pending] = await Promise.all([
    ExtraHoursRequest.find(filter).sort({ created_at: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    ExtraHoursRequest.countDocuments({ status: 'PENDING_APPROVAL' }),
  ]);
  return { requests: await presentMany(rows, viewer), total, page, limit, totalPages, pending };
}

/** Drop-down values for the Coordinator's filters (Req 86). */
async function filterOptions() {
  const advisorIds = await ExtraHoursRequest.distinct('advisor_id');
  const advisors = await User.find({ _id: { $in: advisorIds.filter(Boolean) } }).select('full_name').sort('full_name').lean();
  return {
    advisors: advisors.map((a) => ({ value: a._id, label: a.full_name })),
    decisions: Object.keys(rules.DECISION_STATUSES).map((value) => ({ value, label: rules.DECISION_LABEL[value] })),
    settlementOptions: ExtraHoursRequest.SETTLEMENT_OPTIONS.map((value) => ({ value, label: rules.OPTION_LABEL[value] })),
    settlementStatuses: rules.SETTLEMENT_STATUSES.map((value) => ({ value, label: rules.STATUS_LABEL[value] })),
  };
}

/** The requests an Advisor created (their list, with withdraw buttons). */
async function listMine(advisorId) {
  const rows = await ExtraHoursRequest.find({ advisor_id: advisorId }).sort({ created_at: -1 }).limit(200).lean();
  return presentMany(rows, { role: 'ADVISOR', _id: advisorId });
}

/** The student's own requests (Req 88, 95). */
async function listForStudent(studentId) {
  const profile = await StudentProfile.findById(studentId).lean();
  if (!profile || profile.student_type !== 'ADVISING') throw new HttpError(403, 'Extra hours are only available to Advising Students.');
  const rows = await ExtraHoursRequest.find({ student_id: studentId }).sort({ created_at: -1 }).lean();
  return presentMany(rows, { role: 'STUDENT', _id: studentId });
}

// ---------------------------------------------------------------------------------------------- decision (Req 87)

/**
 * Req 87: approve or reject a PENDING request with a response note.
 * Approval re-checks the eligibility rules on today's facts and confirms the itemised cost, then makes the request
 * available for the student to settle (status Awaiting Payment Choice). It does NOT activate the hours or add the
 * courses to the schedule: only a payment or a deferral does that.
 * One conditional update, so two Coordinators cannot both decide the same request.
 */
async function decide(id, { decision, note, by }) {
  const verb = { APPROVE: 'APPROVED', REJECT: 'REJECTED' }[String(decision ?? '').toUpperCase()];
  if (!verb) throw new HttpError(400, 'Choose approve or reject.', { errors: { decision: 'Choose approve or reject.' } });
  const text = String(note ?? '').trim();
  if (verb === 'REJECTED' && text.length < 3) throw new HttpError(400, 'Write the reason for rejecting, so the Advisor and the student know why.', { errors: { note: 'A response note is required when rejecting.' } });
  if (text.length > 500) throw new HttpError(400, 'The note must be at most 500 characters.', { errors: { note: 'Too long.' } });

  const request = await ExtraHoursRequest.findById(String(id)).lean();
  if (!request) throw new HttpError(404, 'Extra-hours request not found.');
  if (request.status !== 'PENDING_APPROVAL') throw new HttpError(409, `This request has already been ${request.status === 'WITHDRAWN' ? 'withdrawn by the Advisor' : 'decided'}.`);

  if (verb === 'APPROVED') {
    const [profile, term] = await Promise.all([StudentProfile.findById(request.student_id).lean(), AcademicTerm.findById(request.term_id).lean()]);
    if (!profile || !term) throw new HttpError(409, 'The student or the term of this request no longer exists.');
    const now = await eligibilityFor(profile, term, request.total_hours);
    const failed = now.checks.find((c) => !c.passed);
    if (failed) throw new HttpError(409, `Cannot approve: ${failMessage(failed)}`, { errors: { eligibility: now } });
  }

  const at = new Date();
  const status = verb === 'APPROVED' ? 'AWAITING_PAYMENT_CHOICE' : 'REJECTED';
  const updated = await ExtraHoursRequest.findOneAndUpdate(
    { _id: request._id, status: 'PENDING_APPROVAL' },
    {
      $set: { status, is_open: verb === 'APPROVED', decision: { result: verb, note: text || null, by, at } },
      $push: { history: { status, at, by, note: text || (verb === 'APPROVED' ? 'Approved by the Coordinator' : undefined) } },
    },
    { returnDocument: 'after' },
  ).lean();
  if (!updated) throw new HttpError(409, 'This request has already been decided.');

  const label = updated.request_number ?? 'Your extra-hours request';
  if (verb === 'APPROVED') {
    await moveWorkflow(updated.student_id, 'SCHEDULE_APPROVED', by, `Extra hours approved (${label})`); // -> Awaiting Payment Choice
    await notify(updated.student_id, `Your extra-hours request ${label} (EGP ${egp(updated.total_amount)}) was approved. Choose to pay now or add it to your next installment.${text ? ` Note: ${text}` : ''}`);
    await notify(updated.advisor_id, `Extra-hours request ${label} was approved.${text ? ` Note: ${text}` : ''}`);
  } else {
    if (updated.workflow_restore) await moveWorkflow(updated.student_id, updated.workflow_restore, by, `Extra hours rejected (${label})`, { restore: true });
    await clearPending(updated.student_id);
    await notify(updated.student_id, `Your extra-hours request ${label} was rejected. Note: ${text}`);
    await notify(updated.advisor_id, `Extra-hours request ${label} was rejected. Note: ${text}`);
  }
  return details(updated._id, { role: 'COORDINATOR', _id: by });
}

// -------------------------------------------------------------------------------------------------- withdraw (Req 96)

const WITHDRAW_BLOCKED = {
  AWAITING_PAYMENT_CHOICE: 'An approved request cannot be withdrawn. Ask the Coordinator to cancel or refund it.',
  FAILED: 'An approved request cannot be withdrawn. Ask the Coordinator to cancel or refund it.',
  CANCELLED: 'An approved request cannot be withdrawn. Ask the Coordinator to cancel or refund it.',
  REJECTED: 'A rejected request cannot be withdrawn.',
  PAID: 'A paid request cannot be withdrawn. Approved requests use the cancellation or refund flow.',
  DEFERRED: 'A deferred request cannot be withdrawn. Approved requests use the cancellation or refund flow.',
  REFUNDED: 'A refunded request cannot be withdrawn.',
  WITHDRAWN: 'This request has already been withdrawn.',
};

/** Req 96: the Advisor who made a request withdraws it before the Coordinator decides. */
async function withdraw(id, { advisorId, reason }) {
  const request = await ExtraHoursRequest.findById(String(id)).lean();
  if (!request) throw new HttpError(404, 'Extra-hours request not found.');
  if (request.advisor_id !== advisorId) throw new HttpError(403, 'You can only withdraw requests you submitted.');
  if (request.status !== 'PENDING_APPROVAL') throw new HttpError(409, WITHDRAW_BLOCKED[request.status] ?? 'This request cannot be withdrawn.');
  const note = String(reason ?? '').trim().slice(0, 500);

  const at = new Date();
  const updated = await ExtraHoursRequest.findOneAndUpdate(
    { _id: request._id, advisor_id: advisorId, status: 'PENDING_APPROVAL' }, // the Coordinator may be deciding right now
    { $set: { status: 'WITHDRAWN', is_open: false }, $push: { history: { status: 'WITHDRAWN', at, by: advisorId, note: note || 'Withdrawn by the Advisor' } } },
    { returnDocument: 'after' },
  ).lean();
  if (!updated) throw new HttpError(409, 'The Coordinator decided this request just now, so it can no longer be withdrawn.');

  if (updated.workflow_restore) await moveWorkflow(updated.student_id, updated.workflow_restore, advisorId, `Extra hours withdrawn (${updated.request_number})`, { restore: true });
  await clearPending(updated.student_id);
  await notify(updated.student_id, `Extra-hours request ${updated.request_number} was withdrawn by your advisor.`);
  // The Coordinators were told it "needs your decision" (Req 120); tell them it no longer does.
  await notifyCoordinators(`Extra-hours request ${updated.request_number} was withdrawn by the Advisor. No decision is needed.`);
  return details(updated._id, { role: 'ADVISOR', _id: advisorId });
}

// ------------------------------------------------------- for the other Sprint 2 features (Person 3, 4, 5, 10)

/** Extra hours the student may use in this term: paid or deferred requests (Req 73 "extra" hours). */
const activeExtraHoursFor = activeExtraHours;

/** The courses an active request adds to the term (Person 4 includes them when the draft schedule is built). */
async function activeExtraCourses(studentId, termId) {
  const rows = await ExtraHoursRequest.find({ student_id: studentId, term_id: termId, extra_hours_active: true }).lean();
  return rows.flatMap((r) => r.courses.filter((c) => c.schedule_addition !== 'REVOKED').map((c) => ({ ...c, request_id: r._id, request_number: r.request_number })));
}

/** The request that still needs somebody to act (Req 81: processing is blocked while an approval or payment choice is open). */
const openRequestFor = (studentId, termId = null) => ExtraHoursRequest.findOne({ student_id: studentId, is_open: true, ...(termId ? { term_id: termId } : {}) }).lean();

module.exports = {
  TRANSITIONS, safely, notify, notifyCoordinators, moveWorkflow, clearPending, loadRelated, presentOne, presentMany, presentCourse, details,
  assess, quote, studentContext, createRequest, listAll, filterOptions, listMine, listForStudent, decide, withdraw,
  eligibilityFor, activeExtraHoursFor, activeExtraCourses, openRequestFor, resolveTerm,
};
