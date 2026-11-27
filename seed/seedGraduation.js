// Person 7 (Req 103-115) + Req 64-69: demo data for exit exams, graduation plans and mandatory-course removal requests,
// so the Coordinator's queues are not empty. Needs seedStudents, seedCatalogue, seedAcademicRecords and seedOfferings
// first (npm run seed:all runs everything in order).
//   npm run seed:graduation
// Safe to run again: the demo rows below are replaced. seedStudents.js re-creates every user with new ids, so rows of
// students that no longer exist are removed (they would show without a name).
//
//   Malak Sherif (54-1005)  failed MNGT 601 (her only failed course) -> a PENDING exit-exam request (Req 108, 109)
//   Jana Hesham  (51-1009)  a graduation plan the Coordinator ACCEPTED, which she can see (Req 103-114)
//   Malak Sherif (54-1005)  also a graduation plan SUBMITTED and waiting for the Coordinator (Req 110-113)
//   Ali Tarek    (53-1004)  a PENDING mandatory-course removal request; Omar Khaled (52-1001) a REJECTED one (Req 64-69)
// Plans and exit exams are made through the app's own services, so they pass the same rules as the real pages.
const mongoose = require('mongoose');
const StudentProfile = require('../models/StudentProfile');
const User = require('../models/User');
const AcademicRecord = require('../models/AcademicRecord');
const ExitExamRequest = require('../models/ExitExamRequest');
const GraduationPlan = require('../models/GraduationPlan');
const Removal = require('../models/MandatoryRemovalRequest');
const { loadAcademics } = require('../services/studentAcademics');
const exitExams = require('../services/exitExams');
const plans = require('../services/graduationPlans');
const { latestAttempts } = require('../services/gpa');
const { setPendingRemovalFlag } = require('../services/advisingIntegration');

const EXIT_EXAM_STUDENT = '54-1005';
const EXIT_EXAM_COURSE = 'MNGT 601'; // a semester-6 course that is nobody's prerequisite, so failing it blocks nothing
const ACCEPTED_PLAN = '51-1009';
const SUBMITTED_PLAN = '54-1005';
const REMOVALS = [
  // [student ID, status, reason type, reason, Coordinator note]
  ['53-1004', 'Pending', 'MAKEUP_ELIGIBILITY', 'He failed only this course in its season and still has the first makeup, so it should not be mandatory now.', null],
  ['52-1001', 'Rejected', 'DEFERRAL_OVER_157_HOURS', 'Requesting a deferral of this failed course to a later term.', 'The student has far fewer than 157 completed hours, so a deferral does not apply.'],
];
const DAY = 864e5;
const profileOf = (gucId) => StudentProfile.findOne({ guc_student_id: gucId }).lean();

/** Malak fails MNGT 601 (her semester-6 attempt becomes an F), so she has exactly one failed remaining course. */
async function giveOneFailedCourse() {
  const profile = await profileOf(EXIT_EXAM_STUDENT);
  if (!profile) throw new Error(`Student ${EXIT_EXAM_STUDENT} not found. Run: npm run seed:all`);
  await ExitExamRequest.deleteMany({ student_id: profile._id });
  const record = await AcademicRecord.findOne({ student_id: profile._id, course_code: EXIT_EXAM_COURSE }).sort({ academic_year: -1 });
  if (record) await AcademicRecord.updateOne({ _id: record._id }, { $set: { grade: 'F', status: 'FAILED', sitting: 'REGULAR' } });
  const { failedRemaining } = await loadAcademics(profile);
  if (failedRemaining.length !== 1) throw new Error(`${EXIT_EXAM_STUDENT} should have one failed course, has ${failedRemaining.length}.`);
  return { profile, course: failedRemaining[0].courseCode };
}

/** Req 108: the Advisor asks for the exit exam (left pending for the Coordinator). */
async function requestExitExam(profile, course) {
  const user = await User.findById(profile._id).lean();
  const request = await exitExams.createRequest({
    profile, user, advisorId: profile.assigned_advisor_id,
    body: { courseCode: course, reasonType: 'NO_VALID_PLACEMENT', explanation: 'Her remaining terms are already full with the courses she needs to graduate.' },
  });
  return request.requestNumber ?? request.request_number ?? course;
}

/**
 * Every remaining course in the first plan term whose season offers it and that comes after the terms of its remaining
 * prerequisites, so the plan passes the Req 103 rules (season and prerequisite order).
 */
async function autoAssign(profile) {
  const context = await plans.planningContext(profile, profile.assigned_advisor_id);
  const terms = await plans.newPlanTerms();
  const remaining = new Map(context.remaining.map((c) => [c.courseCode, c]));
  const termIndex = new Map(); // course code -> index of its plan term
  for (let pass = 0; pass < remaining.size && termIndex.size < remaining.size; pass += 1) {
    for (const course of remaining.values()) {
      if (termIndex.has(course.courseCode)) continue;
      const prereqs = (course.prerequisites || []).filter((p) => remaining.has(p));
      if (prereqs.some((p) => !termIndex.has(p))) continue; // place its prerequisites first
      const earliest = Math.max(-1, ...prereqs.map((p) => termIndex.get(p))) + 1;
      const season = course.offeringSeason || 'BOTH';
      const index = terms.findIndex((t, i) => i >= earliest && (season === 'BOTH' ? t.season !== 'SUMMER' : t.season === season));
      if (index >= 0) termIndex.set(course.courseCode, index);
    }
  }
  return Object.fromEntries([...termIndex].map(([code, i]) => [code, terms[i].key]));
}

/** Req 103 + 107 (+ 113): a plan made, submitted and optionally accepted, the same way the pages do it. */
async function makePlan(gucId, accept, coordinator) {
  const profile = await profileOf(gucId);
  if (!profile) return `${gucId}: no such student`;
  await GraduationPlan.deleteMany({ student_id: profile._id });
  const assignments = await autoAssign(profile);
  const plan = await plans.createPlan({ profile, advisorId: profile.assigned_advisor_id, assignments });
  try {
    await plans.submitPlan({ id: plan.id, advisorId: profile.assigned_advisor_id, assignments });
  } catch (error) {
    return `${gucId}: saved as a draft (${error.message})`;
  }
  if (!accept) return `${gucId}: submitted`;
  await plans.decidePlan(plan.id, { decision: 'ACCEPT', note: 'Accepted: every remaining course fits within one year.', by: coordinator._id });
  return `${gucId}: accepted`;
}

/** Req 64-69: removal requests for a failed course of each student, as the Advisor would file them. */
async function makeRemovals(coordinator) {
  await Removal.deleteMany({ studentId: { $in: REMOVALS.map((r) => r[0]) } });
  const made = [];
  for (const [i, [gucId, status, reasonType, reasonText, note]] of REMOVALS.entries()) {
    const profile = await profileOf(gucId);
    if (!profile) continue;
    const failed = latestAttempts(await AcademicRecord.find({ student_id: profile._id }).lean()).find((r) => r.status === 'FAILED');
    if (!failed) { made.push(`${gucId}: no failed course`); continue; }
    const [user, advisor] = await Promise.all([User.findById(profile._id).lean(), User.findById(profile.assigned_advisor_id).lean()]);
    const created = new Date(Date.now() - (3 + i * 4) * DAY);
    await Removal.collection.insertOne({
      _id: require('node:crypto').randomUUID(), studentId: gucId, studentName: user?.full_name, courseCode: failed.course_code,
      advisorId: advisor?._id, advisorName: advisor?.full_name, advisorEmail: advisor?.guc_email,
      academicYear: '2026-2027', season: 'WINTER', reasonType, reasonText, status,
      ...(status !== 'Pending' ? {
        responseNote: note, decidedAt: new Date(created.getTime() + DAY),
        decidedBy: { id: coordinator._id, name: coordinator.full_name, email: coordinator.guc_email },
      } : {}),
      createdAt: created, updatedAt: created, __v: 0,
    });
    if (status === 'Pending') await setPendingRemovalFlag(profile._id, true);
    made.push(`${gucId} ${failed.course_code} ${status.toLowerCase()}`);
  }
  return made;
}

/** Removes P7 rows whose student was deleted by an earlier seed run. */
async function removeLeftovers() {
  const gone = { student_id: { $nin: await StudentProfile.distinct('_id') } };
  const [requests, planned] = await Promise.all([ExitExamRequest.deleteMany(gone), GraduationPlan.deleteMany(gone)]);
  return { requests: requests.deletedCount, plans: planned.deletedCount };
}

async function run() {
  await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/guc_schedule');
  await Promise.all([ExitExamRequest.init(), GraduationPlan.init()]);
  const removed = await removeLeftovers();
  if (removed.requests || removed.plans) {
    console.log(`Graduation demo: removed ${removed.requests} exit-exam request(s) and ${removed.plans} graduation plan(s) of students that no longer exist.`);
  }
  const coordinator = await User.findOne({ role: 'COORDINATOR' }).lean();
  const { profile, course } = await giveOneFailedCourse();
  const exam = await requestExitExam(profile, course);
  const planResults = [await makePlan(ACCEPTED_PLAN, true, coordinator), await makePlan(SUBMITTED_PLAN, false, coordinator)];
  const removals = await makeRemovals(coordinator);
  console.log(`Graduation demo: ${EXIT_EXAM_STUDENT} failed ${course} with a pending exit-exam request (${exam}). ` +
    `Plans: ${planResults.join('; ')}. Removal requests: ${removals.join('; ')}.`);
  await mongoose.disconnect();
}

run().catch((e) => { console.error(e); process.exit(1); });
