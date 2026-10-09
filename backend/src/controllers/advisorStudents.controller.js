const mongoose = require('mongoose');
const StudentProfile = require('../models/StudentProfile');
const User = require('../models/User');
const AcademicHistory = require('../models/AcademicHistory');
const CourseCatalogue = require('../models/CourseCatalogue');
const asyncHandler = require('../utils/asyncHandler');
const { buildDirectoryPipeline } = require('../services/studentQuery');
const { presentDirectoryRow, presentStudentCore, lastUpdate } = require('../services/presenters');
const { blockingStepFor } = require('../services/workflow');
const { latestAttempts, computeGpa } = require('../services/gpa');
const {
  ADVISING_STATUSES, ADVISING_REASONS, PENDING_REQUEST_TYPES, MAJORS,
} = require('../config/academic');

// Req 50 + 51 + 52: GET /api/advisor/students?q=&advisorId=&major=&advisingReason=&scheduleStatus=&pendingRequestType=&page=&limit=
exports.listAdvisingStudents = asyncHandler(async (req, res) => {
  const { pipeline, page, limit } = buildDirectoryPipeline(req.query, req.user.id);
  const [result] = await StudentProfile.aggregate(pipeline).collation({ locale: 'en', strength: 2 });
  const total = result.total[0]?.n || 0;
  res.json({
    data: result.data.map(presentDirectoryRow),
    page,
    limit,
    total,
    totalPages: Math.max(Math.ceil(total / limit), 1),
  });
});

// Options for the filter drop-downs (Req 52). Advisors come from the database, the rest are fixed lists.
exports.getFilterOptions = asyncHandler(async (req, res) => {
  const advisors = await User.find({ role: 'ADVISOR', account_status: 'ACTIVE' }).sort({ full_name: 1 }).lean();
  res.json({
    advisors: advisors.map((a) => ({ id: String(a._id), fullName: a.full_name, isMe: String(a._id) === req.user.id })),
    majors: MAJORS,
    advisingReasons: ADVISING_REASONS,
    scheduleStatuses: ADVISING_STATUSES,
    pendingRequestTypes: PENDING_REQUEST_TYPES,
  });
});

// Req 53: open one student's advising details. GET /api/advisor/students/:studentRef
exports.getAdvisingStudentDetails = asyncHandler(async (req, res) => {
  const { profile, user, advisor } = req.target;
  const [records, courses] = await Promise.all([
    AcademicHistory.find({ student_id: profile._id }).lean(),
    CourseCatalogue.find().lean(),
  ]);
  const catalogue = new Map(courses.map((c) => [c.course_code, c]));
  const { gpa, completedHours } = computeGpa(latestAttempts(records), catalogue);
  const failed = latestAttempts(records).filter((r) => r.status === 'FAILED').length;
  const unattended = latestAttempts(records).filter((r) => r.status === 'UNATTENDED').length;

  res.json({
    student: presentStudentCore({ profile, user, advisor }),
    advising: {
      reasons: profile.advising_reasons || [],
      workflowStatus: profile.workflow_status,
      blockingStep: blockingStepFor(profile.workflow_status),
      pendingRequestTypes: profile.pending_request_types || [],
      lastUpdate: lastUpdate(profile),
    },
    academicSummary: { gpa, completedHours, failedCourses: failed, unattendedCourses: unattended },
  });
});
