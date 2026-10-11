const { SEASONS, SITTINGS } = require('../config/academic');
const { gradePoints, isPassingGrade } = require('../config/grades');

const round2 = (n) => Math.round(n * 100) / 100;

const yearStart = (academicYear) => {
  const m = /^(\d{4})-(\d{4})$/.exec(academicYear || '');
  return m ? parseInt(m[1], 10) : 0;
};

// Chronological order of attempts: year, then Winter < Spring < Summer, then regular < 1st makeup < 2nd makeup.
const attemptRank = (r) =>
  yearStart(r.academic_year) * 100 +
  Math.max(SEASONS.indexOf(r.semester_taken), 0) * 10 +
  Math.max(SITTINGS.indexOf(r.sitting || 'REGULAR'), 0);

// The latest finished attempt of each course is the one that counts (a retake replaces the old grade).
const latestAttempts = (records) => {
  const byCourse = new Map();
  records
    .filter((r) => r.status !== 'IN_PROGRESS')
    .forEach((r) => {
      const prev = byCourse.get(r.course_code);
      if (!prev || attemptRank(r) >= attemptRank(prev)) byCourse.set(r.course_code, r);
    });
  return [...byCourse.values()];
};

// catalogue: Map<course_code, course>
const computeGpa = (attempts, catalogue) => {
  let weighted = 0;
  let gradedHours = 0;
  let completedHours = 0;
  attempts.forEach((r) => {
    const hours = catalogue.get(r.course_code)?.credit_hours || 0;
    const pts = gradePoints(r.grade);
    if (pts === null || !hours) return;
    weighted += pts * hours;
    gradedHours += hours;
    if (isPassingGrade(r.grade)) completedHours += hours;
  });
  return {
    gpa: gradedHours ? round2(weighted / gradedHours) : null,
    completedHours,
    gradedHours,
  };
};

module.exports = { round2, yearStart, attemptRank, latestAttempts, computeGpa };
