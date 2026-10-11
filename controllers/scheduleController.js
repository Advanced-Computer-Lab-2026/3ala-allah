// Req 31-34, 49 (Person 7): students view their schedule, registered courses, course details,
// eligible swap groups and print/download their schedule. Read only.
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const { HttpError } = require('../services/httpError');
const { loadStudentSchedule, eligibleSwapGroups, printableHtml, scheduleCsv } = require('../services/studentSchedule');

const NO_SCHEDULE = 'No processed schedule is available yet.';
const termOf = (req) => (typeof req.query.term_id === 'string' && req.query.term_id ? req.query.term_id : undefined);

/** Normal students have a processed standard schedule; advising drafts are not part of this yet. */
async function requireProfile(studentId) {
  const profile = await StudentProfile.findById(studentId).lean();
  if (!profile) throw new HttpError(404, 'Student not found.');
  return profile;
}

async function scheduleOf(studentId, termId) {
  const profile = await requireProfile(studentId);
  if (profile.student_type !== 'NORMAL') return null;
  return loadStudentSchedule(studentId, termId);
}

// GET /api/schedule/me            Req 31 (the student's own weekly calendar, days off included)
async function mySchedule(req, res, next) {
  try {
    const schedule = await scheduleOf(req.user._id, termOf(req));
    res.json(schedule ? { schedule } : { schedule: null, message: NO_SCHEDULE });
  } catch (error) { next(error); }
}

// GET /api/schedule/student/:studentId   Req 31 (Advisor, Coordinator, Administrator read-only)
async function studentSchedule(req, res, next) {
  try {
    const user = await User.findById(req.params.studentId).select('full_name role').lean();
    if (!user || user.role !== 'STUDENT') throw new HttpError(404, 'Student not found.');
    const schedule = await scheduleOf(user._id, termOf(req));
    res.json({ student: { user_id: user._id, full_name: user.full_name },
      ...(schedule ? { schedule } : { schedule: null, message: NO_SCHEDULE }) });
  } catch (error) { next(error); }
}

// GET /api/schedule/me/courses    Req 32 (registered courses, credit hours of each, total)
async function myCourses(req, res, next) {
  try {
    const schedule = await scheduleOf(req.user._id, termOf(req));
    if (!schedule) return res.json({ courses: [], total_credit_hours: 0, message: NO_SCHEDULE });
    res.json({
      term: schedule.term,
      courses: schedule.courses.map(({ course_code, course_name, credit_hours }) => ({ course_code, course_name, credit_hours })),
      total_credit_hours: schedule.total_credit_hours,
    });
  } catch (error) { next(error); }
}

// GET /api/schedule/me/courses/:courseCode   Req 33 (lecture, tutorial and lab details of one course)
async function myCourse(req, res, next) {
  try {
    const schedule = await scheduleOf(req.user._id, termOf(req));
    const code = String(req.params.courseCode).trim().toUpperCase();
    const course = schedule?.courses.find((c) => c.course_code.toUpperCase() === code);
    if (!course) throw new HttpError(404, 'This course is not one of your registered courses.');
    res.json({ term: schedule.term, course });
  } catch (error) { next(error); }
}

// GET /api/schedule/me/swap-options   Req 34 (normal students; same course-code set, same term)
async function mySwapOptions(req, res, next) {
  try {
    const profile = await requireProfile(req.user._id);
    if (profile.student_type !== 'NORMAL') throw new HttpError(403, 'Schedule swaps are only for Normal Students.');
    const options = await eligibleSwapGroups(req.user._id, termOf(req));
    res.json(options ?? { current_group: null, eligible_groups: [], message: NO_SCHEDULE });
  } catch (error) { next(error); }
}

// GET /api/schedule/me/print        Req 49 (a page the browser prints or saves as PDF)
async function printSchedule(req, res, next) {
  try {
    const schedule = await scheduleOf(req.user._id, termOf(req));
    if (!schedule) throw new HttpError(404, NO_SCHEDULE);
    res.set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.send(printableHtml(req.user.full_name, schedule));
  } catch (error) { next(error); }
}

// GET /api/schedule/me/download     Req 49 (CSV file)
async function downloadSchedule(req, res, next) {
  try {
    const schedule = await scheduleOf(req.user._id, termOf(req));
    if (!schedule) throw new HttpError(404, NO_SCHEDULE);
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store',
      'Content-Disposition': 'attachment; filename="my-schedule.csv"', 'X-Content-Type-Options': 'nosniff' });
    res.send(scheduleCsv(schedule));
  } catch (error) { next(error); }
}

module.exports = { mySchedule, studentSchedule, myCourses, myCourse, mySwapOptions, printSchedule, downloadSchedule };
