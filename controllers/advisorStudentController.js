// Person 8 - advisor-side student directory (Req 50-53).
//   Req 50  list advising students (all advisors' students, with advisor, status, blocking step, last update)
//   Req 51  search by student ID, full name or GUC email
//   Req 52  filter by advisor ("me" = My assigned students), major, advising reason, schedule status, pending-request type
//   Req 53  open one student's advising details
// It reuses Person 3's list/search/filter code (controllers/studentController.js) so there is ONE implementation;
// this controller only limits it to Advising Students and adds the advisor-specific filters.
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const AcademicRecord = require('../models/AcademicRecord');
const Course = require('../models/Course');
const { HttpError } = require('../services/httpError');
const {
  buildStudentQuery, buildSort, WITH_USER, WITH_LAST_UPDATED, WITH_ADVISOR, toListItem, UUID_RX,
} = require('./studentController');
const { BLOCKING_STEP } = require('../services/workflowStatus');
const { latestAttempts, computeGpa } = require('../services/gpa');
const { presentStudentCore } = require('../services/presenters');
const {
  MAJORS, ADVISING_STATUSES, ADVISING_REASONS, PENDING_REQUEST_TYPES,
} = require('../services/academicConfig');

const one = (v) => (v === undefined || v === '' ? undefined : String(v));
const upper = (v) => (one(v) === undefined ? undefined : one(v).toUpperCase());

// Unknown filter values are a mistake in the request, not "no filter": answer 400 so it is noticed.
function checked(value, allowed, label) {
  if (value !== undefined && !allowed.includes(value)) {
    throw new HttpError(400, `Unknown ${label}: ${value}.`, { errors: { allowed } });
  }
  return value;
}

/** Turns the advisor's query string into the shared directory query. Pure apart from reading req. */
function toDirectoryQuery(query, currentUserId) {
  const q = { ...query, studentType: 'ADVISING', accountStatus: undefined };
  const advisor = one(query.advisor);
  if (advisor === 'me') q.advisor = currentUserId;
  else if (advisor !== undefined && advisor !== 'none' && !UUID_RX.test(advisor)) {
    throw new HttpError(400, `Invalid advisor: ${advisor}. Use "me", "none" or an advisor id.`);
  }
  q.major = checked(upper(query.major), MAJORS, 'major');
  q.status = checked(one(query.scheduleStatus) ?? one(query.status), ADVISING_STATUSES, 'schedule status');
  q.advisingReason = checked(upper(query.advisingReason), ADVISING_REASONS, 'advising reason');
  q.pendingRequestType = checked(upper(query.pendingRequestType), PENDING_REQUEST_TYPES, 'pending-request type');
  return q;
}

const toAdvisingRow = (p) => ({
  ...toListItem(p),
  advisingReasons: p.advising_reasons || [],
  pendingRequestTypes: p.pending_request_types || [],
});

// GET /api/advisor/students?search=&advisor=&major=&advisingReason=&scheduleStatus=&pendingRequestType=&sort=&page=&limit=
async function listAdvisingStudents(req, res) {
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
  const q = toDirectoryQuery(req.query, req.user._id);

  const [result] = await StudentProfile.aggregate([
    ...WITH_USER,
    { $match: buildStudentQuery(q) },
    ...WITH_LAST_UPDATED,
    { $sort: buildSort(req.query.sort) },
    {
      $facet: {
        students: [{ $skip: (page - 1) * limit }, { $limit: limit }, ...WITH_ADVISOR],
        total: [{ $count: 'n' }],
      },
    },
  ]);
  const total = result.total[0]?.n ?? 0;
  res.json({
    students: result.students.map(toAdvisingRow),
    page,
    limit,
    total,
    totalPages: Math.max(Math.ceil(total / limit), 1),
  });
}

// GET /api/advisor/students/filter-options - values for the filter drop-downs (Req 52)
async function getFilterOptions(req, res) {
  const advisors = await User.find({ role: 'ADVISOR', account_status: 'ACTIVE' }).sort('full_name').lean();
  res.json({
    advisors: advisors.map((a) => ({ value: a._id, label: a.full_name, isMe: a._id === req.user._id })),
    majors: MAJORS,
    advisingReasons: ADVISING_REASONS,
    scheduleStatuses: ADVISING_STATUSES,
    pendingRequestTypes: PENDING_REQUEST_TYPES,
  });
}

// GET /api/advisor/students/:studentRef (Req 53). resolveStudent has already checked the role and found the student.
async function getAdvisingStudentDetails(req, res) {
  const { profile, user, advisor } = req.target;
  const [records, courses] = await Promise.all([
    AcademicRecord.find({ student_id: profile._id }).lean(),
    Course.find().lean(),
  ]);
  const catalogue = new Map(courses.map((c) => [c.course_code, c]));
  const attempts = latestAttempts(records);
  const { gpa, completedHours } = computeGpa(attempts, catalogue);
  const [last] = await StudentProfile.aggregate([
    { $match: { _id: profile._id } }, ...WITH_USER, ...WITH_LAST_UPDATED,
  ]);

  res.json({
    student: presentStudentCore({ profile, user, advisor }),
    advising: {
      reasons: profile.advising_reasons || [],
      workflowStatus: last?.workflow_status ?? profile.workflow_status,
      blockingStep: BLOCKING_STEP[last?.workflow_status ?? profile.workflow_status] ?? null,
      pendingRequestTypes: profile.pending_request_types || [],
      lastUpdate: last?.last_updated ?? null,
    },
    academicSummary: {
      gpa,
      completedHours,
      failedCourses: attempts.filter((r) => r.status === 'FAILED').length,
      unattendedCourses: attempts.filter((r) => r.status === 'UNATTENDED').length,
    },
  });
}

module.exports = { listAdvisingStudents, getFilterOptions, getAdvisingStudentDetails, toDirectoryQuery };
