'use strict';
// Read-only access to the team's data (snake_case models). The ONLY file that knows their field names.
const StudentProfile = require('../models/StudentProfile');
const User = require('../models/User');
const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const AcademicRecord = require('../models/AcademicRecord');
const { latestAttempts, computeGpa } = require('./gpa');
const { semesterFor, inScope } = require('./academicHistory');
const { GUC_STUDENT_ID_REGEX, UUID_REGEX, SITTINGS } = require('./academicConfig');
const config = require('./advisingConstants');
const { normCode } = require('./mandatoryCourses');
const { httpError } = require('./advisingHelpers');

async function findProfile(ref) {
  if (UUID_REGEX.test(ref)) return StudentProfile.findById(ref).lean();
  if (GUC_STUDENT_ID_REGEX.test(ref)) return StudentProfile.findOne({ guc_student_id: ref }).lean();
  throw httpError(400, 'Use a student id or a GUC student ID such as 64-12345.');
}

/** Snapshot of an ADVISING student in the shape rules/ expects. Returns null when not found. */
async function getStudent(ref) {
  const profile = await findProfile(ref);
  if (!profile) return null;
  if (profile.student_type !== 'ADVISING') throw httpError(400, 'This is not an Advising Student.');
  const [user, records, courses] = await Promise.all([
    User.findById(profile._id).lean(), AcademicRecord.find({ student_id: profile._id }).lean(), Course.find().lean(),
  ]);
  const catalogue = new Map(courses.map((c) => [c.course_code, c]));
  const attempts = latestAttempts(records); // latest finished attempt per course (a passed retake replaces a failure)
  const { gpa, completedHours } = computeGpa(attempts, catalogue);
  const makeups = {};
  records.forEach((r) => { makeups[r.course_code] = Math.max(makeups[r.course_code] || 0, SITTINGS.indexOf(r.sitting || 'REGULAR')); });

  return {
    profileId: profile._id,
    studentId: profile.guc_student_id,
    fullName: user && user.full_name,
    email: user && user.guc_email,
    major: profile.major,
    gpa,
    academicStanding: profile.academic_standing,
    currentSemester: profile.current_semester,
    completedHours,
    transferred: (profile.advising_reasons || []).includes('TRANSFER'),
    workflowStatus: profile.workflow_status || 'Not Started',
    // records already flagged by an approved removal (also set by the team's req 61 endpoint logic)
    approvedRemovalCodes: records.filter((r) => r.removal_approved).map((r) => r.course_code),
    transcript: attempts.map((r) => ({
      code: r.course_code,
      semester: semesterFor(catalogue.get(r.course_code) || {}, profile.major),
      season: r.semester_taken,
      status: r.status === 'FAILED' ? 'failed' : r.status === 'UNATTENDED' ? 'unattended' : 'passed',
      makeupsUsed: makeups[r.course_code] || 0,
    })),
  };
}

/** Catalogue courses visible to this student's major, in the shape rules/ expects. */
async function getCatalogue(student) {
  const courses = await Course.find().lean();
  return courses.filter((c) => inScope(c, student.major)).map((c) => ({
    code: c.course_code,
    name: c.course_name,
    creditHours: c.credit_hours,
    type: String(c.course_type || '').toLowerCase(), // core | elective | huma
    major: 'ALL', // already filtered by inScope above
    recommendedSemester: semesterFor(c, student.major),
    offeringSeason: config.seasonsOf(c),
    prerequisites: c.prerequisites || [],
  }));
}

const toCourseMap = (catalogue) => Object.fromEntries(catalogue.map((c) => [normCode(c.code), {
  ...c, displayCode: c.code, code: normCode(c.code), prerequisites: (c.prerequisites || []).map(normCode),
}]));

/** Codes of published offerings of the selected term. The team stores "2026/2027" on terms but "2025-2026" on records. */
async function getPublishedOfferingCodes({ academicYear, season }) {
  const years = [...new Set([academicYear.replace('/', '-'), academicYear.replace('-', '/')])];
  const docs = await CourseOffering.find({ academic_year: { $in: years }, season, is_published: true }).select('course_code').lean();
  return docs.map((d) => d.course_code);
}

/** Courses of semesters 1-6 (non-electives, English excluded) and the English course codes. */
function buildBachelorCurriculum(student, catalogue) {
  const english = config.englishCodes.map(normCode);
  const semesters1to6 = catalogue
    .filter((c) => c.type !== 'elective' && Number(c.recommendedSemester) >= 1 && Number(c.recommendedSemester) <= 6)
    .map((c) => normCode(c.code)).filter((c) => !english.includes(c));
  return { semesters1to6, english };
}

module.exports = { getStudent, getCatalogue, toCourseMap, getPublishedOfferingCodes, buildBachelorCurriculum };
