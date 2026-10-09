// Req 55 - transcript for one attended academic year, grouped Winter / Spring / Summer, with makeup sittings.
const { SEASONS, SITTINGS } = require('../config/academic');
const { gradePoints, isPassingGrade } = require('../config/grades');
const { yearStart, latestAttempts, computeGpa } = require('./gpa');

// Years that have at least one finished result. In-progress courses have no result yet.
const listAttendedYears = (records) =>
  [...new Set(records.filter((r) => r.status !== 'IN_PROGRESS').map((r) => r.academic_year))].sort(
    (a, b) => yearStart(a) - yearStart(b)
  );

const resultRow = (r, catalogue) => {
  const c = catalogue.get(r.course_code) || {};
  return {
    courseCode: r.course_code,
    courseName: c.course_name || r.course_code,
    creditHours: c.credit_hours ?? null,
    sitting: r.sitting || 'REGULAR',
    grade: r.grade || null,
    gradePoints: gradePoints(r.grade),
    status: r.status,
    passed: isPassingGrade(r.grade),
  };
};

/** Returns null when the student did not attend `academicYear`. */
const buildTranscript = ({ records, catalogue, academicYear }) => {
  const years = listAttendedYears(records);
  if (!years.includes(academicYear)) return null;

  const finished = records.filter((r) => r.status !== 'IN_PROGRESS');
  const inYear = finished.filter((r) => r.academic_year === academicYear);

  const seasons = SEASONS.map((season) => ({
    season,
    results: inYear
      .filter((r) => r.semester_taken === season)
      .map((r) => resultRow(r, catalogue))
      .sort(
        (a, b) =>
          SITTINGS.indexOf(a.sitting) - SITTINGS.indexOf(b.sitting) || a.courseCode.localeCompare(b.courseCode)
      ),
  })).filter((s) => s.results.length > 0);

  const yearSummary = computeGpa(latestAttempts(inYear), catalogue);
  const upToYear = finished.filter((r) => yearStart(r.academic_year) <= yearStart(academicYear));
  const cumulative = computeGpa(latestAttempts(upToYear), catalogue);

  return {
    academicYear,
    seasons,
    summary: {
      yearGpa: yearSummary.gpa,
      cumulativeGpa: cumulative.gpa,
      cumulativeCompletedHours: cumulative.completedHours,
    },
  };
};

module.exports = { listAttendedYears, buildTranscript };
