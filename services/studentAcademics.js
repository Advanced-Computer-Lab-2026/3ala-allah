// Person 7: one place that loads an advising student's academic position for graduation planning (Req 103-115).
// It reuses Person 8's academic history (Req 54), so "remaining course" means exactly what the Academic history
// page shows: every non-elective course of the student's major that is not passed and not in progress.
const AcademicRecord = require('../models/AcademicRecord');
const Course = require('../models/Course');
const { buildAcademicHistory } = require('./academicHistory');

/** @returns {{ history, catalogue: Map<string, object>, remaining: object[], failedRemaining: object[] }} */
async function loadAcademics(profile) {
  const [records, courses] = await Promise.all([
    AcademicRecord.find({ student_id: profile._id }).lean(),
    Course.find().lean(),
  ]);
  const catalogue = new Map(courses.map((c) => [c.course_code, c]));
  const history = buildAcademicHistory({ records, catalogue, major: profile.major });
  const remaining = history.remainingCourses;
  return { history, catalogue, remaining, failedRemaining: remaining.filter((c) => c.reason === 'FAILED') };
}

module.exports = { loadAcademics };
