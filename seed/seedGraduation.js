// Person 7 (Req 103-115): demo data for exit exams and graduation plans. Needs seedStudents, seedCatalogue and
// seedAcademicRecords first (npm run seed:all runs everything in order).
//   npm run seed:graduation
// Safe to run again: the demo rows below are replaced. seedStudents.js re-creates every user with new ids, so exit-exam
// requests and graduation plans of students that no longer exist are removed (they would show without a name).
//
// Malak Sherif (54-1005) gets exactly ONE failed remaining course, so an Advisor can request an exit exam for her
// (Req 108). Everyone else keeps the records seedAcademicRecords.js gave them.
const mongoose = require('mongoose');
const StudentProfile = require('../models/StudentProfile');
const AcademicRecord = require('../models/AcademicRecord');
const ExitExamRequest = require('../models/ExitExamRequest');
const GraduationPlan = require('../models/GraduationPlan');
const { loadAcademics } = require('../services/studentAcademics');

const EXIT_EXAM_STUDENT = '54-1005';
const DEMO_YEAR = '2025-2026';

async function giveOneFailedCourse() {
  const profile = await StudentProfile.findOne({ guc_student_id: EXIT_EXAM_STUDENT }).lean();
  if (!profile) throw new Error(`Student ${EXIT_EXAM_STUDENT} not found. Run: npm run seed:all`);
  // Undo an earlier run so the same course is picked again.
  await AcademicRecord.deleteMany({ student_id: profile._id, status: 'FAILED', academic_year: DEMO_YEAR, semester_taken: 'SPRING', grade: 'F' });
  await ExitExamRequest.deleteMany({ student_id: profile._id });

  const { remaining, failedRemaining } = await loadAcademics(profile);
  if (failedRemaining.length === 1) return { profile, course: failedRemaining[0].courseCode };
  if (failedRemaining.length > 1) throw new Error(`${EXIT_EXAM_STUDENT} already has ${failedRemaining.length} failed courses.`);
  const course = remaining.find((c) => c.offeringSeason === 'WINTER') || remaining[0];
  await AcademicRecord.create({
    student_id: profile._id, course_code: course.courseCode, grade: 'F', status: 'FAILED',
    semester_taken: 'SPRING', academic_year: DEMO_YEAR, sitting: 'REGULAR',
  });
  return { profile, course: course.courseCode };
}

/** Removes P7 rows whose student was deleted by an earlier seed run. */
async function removeLeftovers() {
  const gone = { student_id: { $nin: await StudentProfile.distinct('_id') } };
  const [requests, plans] = await Promise.all([ExitExamRequest.deleteMany(gone), GraduationPlan.deleteMany(gone)]);
  return { requests: requests.deletedCount, plans: plans.deletedCount };
}

async function run() {
  await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/guc_schedule');
  await Promise.all([ExitExamRequest.init(), GraduationPlan.init()]);
  const removed = await removeLeftovers();
  if (removed.requests || removed.plans) {
    console.log(`Graduation demo: removed ${removed.requests} exit-exam request(s) and ${removed.plans} graduation plan(s) of students that no longer exist.`);
  }
  const { course } = await giveOneFailedCourse();
  console.log(`Graduation demo: ${EXIT_EXAM_STUDENT} (Malak Sherif) has one failed remaining course (${course}) for an exit-exam request.`);
  await mongoose.disconnect();
}

run().catch((e) => { console.error(e); process.exit(1); });
