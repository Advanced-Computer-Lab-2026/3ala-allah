// GUC grading scale: LOWER is better (1.0 = A). Consistent with Req 59 "probation is GPA 3.70 or above".
// Keep the table here so it can be corrected in one place if the university scale differs.
const GRADE_POINTS = {
  'A+': 0.7, 'A': 1.0, 'A-': 1.3,
  'B+': 1.7, 'B': 2.0, 'B-': 2.3,
  'C+': 2.7, 'C': 3.0, 'C-': 3.3,
  'D+': 3.7, 'D': 4.0,
  'F': 5.0,
};
const PASSING_LIMIT = 4.0;

const gradePoints = (grade) =>
  grade && Object.prototype.hasOwnProperty.call(GRADE_POINTS, grade) ? GRADE_POINTS[grade] : null;

const isPassingGrade = (grade) => {
  const p = gradePoints(grade);
  return p !== null && p <= PASSING_LIMIT;
};

module.exports = { GRADE_POINTS, PASSING_LIMIT, gradePoints, isPassingGrade };
