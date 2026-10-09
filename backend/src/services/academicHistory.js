// Req 54 - completed / current / remaining courses for one advising student.
const { latestAttempts, computeGpa } = require('./gpa');
const { isPassingGrade, gradePoints } = require('../config/grades');

const courseInfo = (catalogue, code) => catalogue.get(code) || {};

/**
 * @param records   academic_history rows for the student
 * @param catalogue Map<course_code, course_catalogue row>
 * @param major     'CSEN' | 'DMET' | 'UNDECLARED'
 */
const buildAcademicHistory = ({ records, catalogue, major }) => {
  const attempts = latestAttempts(records);
  const passed = attempts.filter((r) => isPassingGrade(r.grade));
  const passedCodes = new Set(passed.map((r) => r.course_code));
  const latestByCode = new Map(attempts.map((r) => [r.course_code, r]));

  const current = records.filter((r) => r.status === 'IN_PROGRESS');
  const currentCodes = new Set(current.map((r) => r.course_code));

  const completedCourses = passed
    .map((r) => {
      const c = courseInfo(catalogue, r.course_code);
      return {
        courseCode: r.course_code,
        courseName: c.course_name || r.course_code,
        creditHours: c.credit_hours ?? null,
        grade: r.grade,
        gradePoints: gradePoints(r.grade),
        academicYear: r.academic_year,
        season: r.semester_taken,
        sitting: r.sitting || 'REGULAR',
      };
    })
    .sort((a, b) => a.academicYear.localeCompare(b.academicYear) || a.courseCode.localeCompare(b.courseCode));

  const currentCourses = current
    .map((r) => {
      const c = courseInfo(catalogue, r.course_code);
      return {
        courseCode: r.course_code,
        courseName: c.course_name || r.course_code,
        creditHours: c.credit_hours ?? null,
        season: r.semester_taken,
        academicYear: r.academic_year,
      };
    })
    .sort((a, b) => a.courseCode.localeCompare(b.courseCode));

  // Remaining = every non-elective catalogue course for this major that is not passed and not in progress.
  // A course the student failed or never attended is flagged so the advisor can see why it is still open.
  const inScope = (c) => c.faculty === 'ALL' || !c.faculty || c.faculty === major || major === 'UNDECLARED';
  const remainingCourses = [...catalogue.values()]
    .filter((c) => c.course_type !== 'ELECTIVE' && inScope(c))
    .filter((c) => !passedCodes.has(c.course_code) && !currentCodes.has(c.course_code))
    .map((c) => {
      const last = latestByCode.get(c.course_code);
      let reason = 'NOT_TAKEN';
      if (last?.status === 'FAILED') reason = 'FAILED';
      else if (last?.status === 'UNATTENDED') reason = 'UNATTENDED';
      return {
        courseCode: c.course_code,
        courseName: c.course_name,
        creditHours: c.credit_hours,
        prerequisites: c.prerequisites || [],
        offeringSeason: c.offering_season || null,
        recommendedSemester: c.recommended_semester ?? null,
        reason,
      };
    })
    .sort((a, b) => (a.recommendedSemester || 99) - (b.recommendedSemester || 99) || a.courseCode.localeCompare(b.courseCode));

  const { gpa, completedHours } = computeGpa(attempts, catalogue);
  return { gpa, completedHours, completedCourses, currentCourses, remainingCourses };
};

module.exports = { buildAcademicHistory };
