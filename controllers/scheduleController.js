// Req 31-34 and 49 (Person 7): a student's weekly schedule, registered courses, credit hours, the groups they
// could swap into, and a download/print copy. All read-only.
const StudentProfile = require('../models/StudentProfile');
const User = require('../models/User');
const { HttpError } = require('../services/httpError');
const { loadSchedule, listEligibleGroups } = require('../services/scheduleService');
const { toCsv, toHtml } = require('../services/scheduleExport');

const NO_ADVISING_SCHEDULE = 'An advising schedule is not available here yet. Advising drafts are shown once they are ready for student review.';

// Whose schedule is this request about? A student only ever gets their own; staff name a student in the URL.
async function loadNormalStudent(studentId) {
  const profile = await StudentProfile.findById(String(studentId)).lean();
  if (!profile) throw new HttpError(404, 'Student not found.');
  if (profile.student_type !== 'NORMAL') throw new HttpError(404, NO_ADVISING_SCHEDULE);
  return profile;
}

async function scheduleOf(studentId) {
  await loadNormalStudent(studentId);
  const schedule = await loadSchedule(String(studentId));
  if (!schedule) throw new HttpError(404, 'No standard schedule has been assigned yet.');
  return schedule;
}

// GET /api/schedule/me   (Req 31)
async function mySchedule(req, res) { res.json(await scheduleOf(req.user._id)); }

// GET /api/schedule/student/:studentId   (Req 31: Advisor, Coordinator, Administrator)
async function studentSchedule(req, res) { res.json(await scheduleOf(req.params.studentId)); }

// GET /api/schedule/me/courses   (Req 32: registered courses, credit hours, total)
async function myCourses(req, res) {
  const s = await scheduleOf(req.user._id);
  res.json({
    term: s.term,
    courses: s.courses.map(({ offering_id, course_code, course_name, credit_hours }) => ({ offering_id, course_code, course_name, credit_hours })),
    total_credit_hours: s.total_credit_hours,
  });
}

// GET /api/schedule/me/courses/:offeringId   (Req 33: lecture, tutorial and lab details of one course)
async function myCourse(req, res) {
  const s = await scheduleOf(req.user._id);
  const course = s.courses.find((c) => c.offering_id === req.params.offeringId);
  if (!course) throw new HttpError(404, 'This course is not in your registered courses.');
  const of = (type) => course.slots.filter((x) => x.type === type);
  res.json({ ...course, lectures: of('LECTURE'), tutorials: of('TUTORIAL'), labs: of('LAB') });
}

// GET /api/schedule/swap-groups   (Req 34: groups with exactly the same courses, with their weekly schedules)
async function swapGroups(req, res) {
  await loadNormalStudent(req.user._id);
  const result = await listEligibleGroups(req.user._id);
  if (!result) throw new HttpError(404, 'No standard schedule has been assigned yet.');
  res.json(result);
}

// GET /api/schedule/me/export?format=html|csv   (Req 49: print or download)
async function exportSchedule(req, res) {
  const s = await scheduleOf(req.user._id);
  const format = req.query.format === 'csv' ? 'csv' : 'html';
  res.set('Cache-Control', 'no-store');
  if (format === 'csv') {
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', 'attachment; filename="weekly-schedule.csv"');
    return res.send(toCsv(s));
  }
  const user = await User.findById(req.user._id).select('full_name').lean();
  res.set('Content-Type', 'text/html; charset=utf-8');
  res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'");
  return res.send(toHtml(s, { studentName: user?.full_name }));
}

module.exports = { mySchedule, studentSchedule, myCourses, myCourse, swapGroups, exportSchedule };
