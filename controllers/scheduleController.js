// Req 31-34 and 49 (Person 7): a student's (normal or advising) weekly schedule, registered courses, credit hours, the groups they
// could swap into, and a download/print copy. All read-only.
const StudentProfile = require('../models/StudentProfile');
const User = require('../models/User');
const { HttpError } = require('../services/httpError');
const { loadSchedule, loadAdvisingSchedule, listEligibleGroups } = require('../services/scheduleService');
const { toCsv, toHtml } = require('../services/scheduleExport');

const WorkflowAction = require('../models/WorkflowAction');
const { computeWorkflow } = require('../services/workflowStatus');

// Req 31: an Advising Student never sees an incomplete draft. The schedule appears once an Advisor or
// Coordinator marks it Ready for Student Review, and stays visible through to the processed schedule.
// Req 82 (P5): a reopened schedule is hidden again until it is marked Ready for Student Review again.
const HIDDEN_FROM_STUDENT = ['Not Started', 'Draft', 'Reopened'];
const NOT_READY = 'Your schedule is not ready yet. It appears here once your Advisor marks it Ready for Student Review.';

async function loadNormalStudent(studentId) {
  const profile = await StudentProfile.findById(String(studentId)).lean();
  if (!profile) throw new HttpError(404, 'Student not found.');
  if (profile.student_type !== 'NORMAL') throw new HttpError(404, 'Only normal students have a standard schedule group.');
  return profile;
}

// The workflow status is calculated from completed actions, never read from a hand-set value.
async function workflowOf(profile) {
  const actions = await WorkflowAction.find({ student_id: profile._id }).select('action_type created_at').lean();
  return computeWorkflow(profile.student_type, actions).status;
}

/**
 * Whose schedule is this request about, and may the caller see it? A student only ever gets their own
 * (`asStudent`); staff name a student in the URL and may read an advising draft at any stage.
 */
async function scheduleOf(studentId, { asStudent = false } = {}) {
  const profile = await StudentProfile.findById(String(studentId)).lean();
  if (!profile) throw new HttpError(404, 'Student not found.');

  if (profile.student_type === 'NORMAL') {
    const schedule = await loadSchedule(String(studentId));
    if (!schedule) throw new HttpError(404, 'No standard schedule has been assigned yet.');
    return schedule;
  }

  const workflow_status = await workflowOf(profile);
  if (asStudent && HIDDEN_FROM_STUDENT.includes(workflow_status)) throw new HttpError(404, NOT_READY);
  const schedule = await loadAdvisingSchedule(String(studentId));
  if (!schedule) throw new HttpError(404, asStudent ? 'No schedule has been created for you yet.' : 'No schedule has been created for this student yet.');
  return { ...schedule, workflow_status, is_final: workflow_status === 'Processed' };
}

// GET /api/schedule/me   (Req 31)
async function mySchedule(req, res) { res.json(await scheduleOf(req.user._id, { asStudent: true })); }

// GET /api/schedule/student/:studentId   (Req 31: Advisor, Coordinator, Administrator)
async function studentSchedule(req, res) { res.json(await scheduleOf(req.params.studentId)); }

// GET /api/schedule/me/courses   (Req 32: registered courses, credit hours, total)
async function myCourses(req, res) {
  const s = await scheduleOf(req.user._id, { asStudent: true });
  res.json({
    term: s.term,
    courses: s.courses.map(({ offering_id, course_code, course_name, credit_hours }) => ({ offering_id, course_code, course_name, credit_hours })),
    total_credit_hours: s.total_credit_hours,
  });
}

// GET /api/schedule/me/courses/:offeringId   (Req 33: lecture, tutorial and lab details of one course)
async function myCourse(req, res) {
  const s = await scheduleOf(req.user._id, { asStudent: true });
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
  const s = await scheduleOf(req.user._id, { asStudent: true });
  // Req 49 asks for the processed schedule: an Advising Student's review copy is not downloadable yet.
  if (s.workflow_status && !s.is_final) throw new HttpError(409, 'Only a processed schedule can be downloaded or printed.');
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

module.exports = { scheduleOf, mySchedule, studentSchedule, myCourses, myCourse, swapGroups, exportSchedule };
