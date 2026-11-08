// Person 7: exit-exam requests.
//   Req 108  Advisor requests an exit exam for an advising student with exactly one remaining failed course
//            that cannot be repeated before graduation, and explains why it cannot be placed.
const { randomBytes } = require('crypto');
const ExitExamRequest = require('../models/ExitExamRequest');
const { EXIT_EXAM_REASONS } = require('../models/ExitExamRequest');
const User = require('../models/User');
const { HttpError } = require('./httpError');
const { loadAcademics } = require('./studentAcademics');
const { createNotification } = require('./inAppNotifications');

const REASON_LABEL = {
  NOT_OFFERED: 'Not offered in the next Winter, Spring or Summer term',
  NO_VALID_PLACEMENT: 'No valid placement remains (prerequisites or credit-hour limit)',
  OTHER: 'Other reason',
};
const STATUS_LABEL = { PENDING: 'Pending', APPROVED: 'Approved', REJECTED: 'Rejected' };
const MIN_EXPLANATION = 10;

const newRequestNumber = () => `EX-${new Date().getFullYear()}-${randomBytes(3).toString('hex').toUpperCase()}`;

/** Tells every active Coordinator something; a failed notification never undoes the action itself. */
async function notifyCoordinators(message) {
  try {
    const coordinators = await User.find({ role: 'COORDINATOR', account_status: 'ACTIVE' }).select('_id').lean();
    await Promise.all(coordinators.map((c) => createNotification(c._id, message)));
  } catch (error) {
    console.error('Exit-exam notification failed:', error.message);
  }
}

async function notify(userId, message) {
  try { if (userId) await createNotification(userId, message); } catch (error) { console.error('Exit-exam notification failed:', error.message); }
}

/** JSON shape for the frontend. `users` = Map<id, user> for names. */
function presentRequest(r, users = new Map()) {
  const person = (id) => {
    const u = users.get(id);
    return u ? { id: u._id, fullName: u.full_name, email: u.guc_email } : null;
  };
  return {
    id: r._id,
    requestNumber: r.request_number,
    studentId: r.student_id,
    course: { code: r.course_code, name: r.course_name, creditHours: r.credit_hours },
    reasonType: r.reason_type,
    reasonLabel: REASON_LABEL[r.reason_type],
    explanation: r.explanation,
    status: r.status,
    statusLabel: STATUS_LABEL[r.status],
    requestedBy: person(r.requested_by),
    requestedAt: r.created_at,
    coordinatorNote: r.coordinator_note,
    decidedBy: person(r.decided_by),
    decidedAt: r.decided_at,
  };
}

async function usersFor(requests) {
  const ids = [...new Set(requests.flatMap((r) => [r.requested_by, r.decided_by]).filter(Boolean))];
  const users = await User.find({ _id: { $in: ids } }).select('full_name guc_email').lean();
  return new Map(users.map((u) => [u._id, u]));
}

/**
 * Req 108 eligibility for one student: exactly one remaining failed course, and no open (pending or approved)
 * exit-exam request already.
 */
async function eligibility(profile) {
  const [{ failedRemaining }, requests] = await Promise.all([
    loadAcademics(profile),
    ExitExamRequest.find({ student_id: profile._id }).sort({ created_at: -1 }).lean(),
  ]);
  const open = requests.find((r) => r.is_open);
  let eligible = true;
  let reason = null;
  if (failedRemaining.length === 0) {
    eligible = false; reason = 'This student has no remaining failed course.';
  } else if (failedRemaining.length > 1) {
    eligible = false;
    reason = `An exit exam is only possible for exactly one remaining failed course; this student has ${failedRemaining.length} (${failedRemaining.map((c) => c.courseCode).join(', ')}).`;
  } else if (open) {
    eligible = false;
    reason = `Request ${open.request_number} for ${open.course_code} is already ${STATUS_LABEL[open.status].toLowerCase()}.`;
  }
  const users = await usersFor(requests);
  return {
    eligible,
    reason,
    failedCourse: failedRemaining.length === 1 ? failedRemaining[0] : null,
    failedRemaining,
    reasonTypes: EXIT_EXAM_REASONS.map((value) => ({ value, label: REASON_LABEL[value] })),
    requests: requests.map((r) => presentRequest(r, users)),
  };
}

/** Req 108: the Advisor submits a request. body = { courseCode, reasonType, explanation } */
async function createRequest({ profile, user, advisorId, body = {} }) {
  const errors = {};
  const courseCode = String(body.courseCode ?? '').trim();
  const reasonType = String(body.reasonType ?? '').trim().toUpperCase();
  const explanation = String(body.explanation ?? '').trim();
  if (!courseCode) errors.courseCode = 'Choose the failed course.';
  if (!EXIT_EXAM_REASONS.includes(reasonType)) errors.reasonType = 'Choose why the course cannot be placed.';
  // The listed reasons already say why (Req 108's own examples); only "Other" needs a written explanation.
  if (reasonType === 'OTHER' && explanation.length < MIN_EXPLANATION) {
    errors.explanation = `With "Other reason", explain why the course cannot be placed (at least ${MIN_EXPLANATION} characters).`;
  } else if (explanation.length > 1000) errors.explanation = 'The explanation must be at most 1000 characters.';
  if (Object.keys(errors).length) throw new HttpError(400, Object.values(errors)[0], { errors });

  const { failedRemaining } = await loadAcademics(profile);
  if (failedRemaining.length !== 1) {
    throw new HttpError(409, failedRemaining.length
      ? `An exit exam is only possible for exactly one remaining failed course; this student has ${failedRemaining.length}.`
      : 'This student has no remaining failed course.');
  }
  const failed = failedRemaining[0];
  if (failed.courseCode !== courseCode) {
    throw new HttpError(400, `${courseCode} is not this student's remaining failed course (${failed.courseCode}).`, { errors: { courseCode: 'Not the failed course.' } });
  }

  let created;
  try {
    created = await ExitExamRequest.create({
      request_number: newRequestNumber(),
      student_id: profile._id,
      course_code: failed.courseCode,
      course_name: failed.courseName,
      credit_hours: failed.creditHours,
      reason_type: reasonType,
      explanation,
      requested_by: advisorId,
      history: [{ status: 'PENDING', by: advisorId, note: explanation }],
    });
  } catch (error) {
    // The partial unique index: another pending or approved request exists (possibly created a moment ago).
    if (error.code === 11000) throw new HttpError(409, 'This student already has a pending or approved exit-exam request.');
    throw error;
  }

  await notifyCoordinators(`Exit-exam request ${created.request_number} for ${user.full_name} (${profile.guc_student_id}), ${created.course_code}, needs your decision.`);
  await notify(profile._id, `Your advisor requested an exit exam for ${created.course_code}. You will be notified of the Coordinator's decision.`);
  const users = await usersFor([created]);
  return presentRequest(created.toObject ? created.toObject() : created, users);
}

/** Requests the Advisor created (for their "Exit-exam requests" list). */
async function listByAdvisor(advisorId) {
  const requests = await ExitExamRequest.find({ requested_by: advisorId }).sort({ created_at: -1 }).lean();
  return presentWithStudents(requests);
}

/** Adds student name / GUC ID to each presented request. */
async function presentWithStudents(requests) {
  const StudentProfile = require('../models/StudentProfile');
  const studentIds = [...new Set(requests.map((r) => r.student_id))];
  const [users, profiles, students] = await Promise.all([
    usersFor(requests),
    StudentProfile.find({ _id: { $in: studentIds } }).select('guc_student_id major').lean(),
    User.find({ _id: { $in: studentIds } }).select('full_name guc_email').lean(),
  ]);
  const profileBy = new Map(profiles.map((p) => [p._id, p]));
  const studentBy = new Map(students.map((s) => [s._id, s]));
  return requests.map((r) => ({
    ...presentRequest(r, users),
    student: {
      id: r.student_id,
      studentId: profileBy.get(r.student_id)?.guc_student_id ?? null,
      fullName: studentBy.get(r.student_id)?.full_name ?? null,
      email: studentBy.get(r.student_id)?.guc_email ?? null,
      major: profileBy.get(r.student_id)?.major ?? null,
    },
  }));
}

module.exports = {
  REASON_LABEL, STATUS_LABEL, presentRequest, presentWithStudents, usersFor, notify, notifyCoordinators,
  eligibility, createRequest, listByAdvisor,
};
