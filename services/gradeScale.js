// GUC grading scale: LOWER is better. 0.7 (A+) is the best grade, 4.0 (D) is the last
// passing grade and 5.0 (F) is a fail. Probation = cumulative GPA 3.70 or above.
const GRADE_POINTS = {
  'A+': 0.7, A: 1.0, 'A-': 1.3,
  'B+': 1.7, B: 2.0, 'B-': 2.3,
  'C+': 2.7, C: 3.0, 'C-': 3.3,
  'D+': 3.7, D: 4.0,
  F: 5.0,
  FA: 5.0, // failed due to absence
};
const PASS_MAX_POINTS = 4.0;
const PROBATION_GPA = 3.7;

const pointsFor = (letter) => GRADE_POINTS[String(letter || '').toUpperCase()] ?? null;

function letterFor(points) {
  if (points == null) return null;
  let best = null;
  for (const [letter, p] of Object.entries(GRADE_POINTS)) {
    if (letter === 'FA') continue;
    if (best === null || Math.abs(p - points) < Math.abs(GRADE_POINTS[best] - points)) best = letter;
  }
  return best;
}

/**
 * Credit-hour weighted GPA.  gpa = Σ(points × hours) / Σ(hours)
 * @param {Array<{points:number, hours:number}>} entries
 * @returns {number|null} rounded to 2 decimals, null if nothing is graded
 */
function computeGpa(entries) {
  let weighted = 0;
  let hours = 0;
  for (const { points, hours: h } of entries) {
    if (points == null || !h) continue;
    weighted += points * h;
    hours += h;
  }
  return hours ? Math.round((weighted / hours) * 100) / 100 : null;
}

const isProbationGpa = (gpa) => gpa != null && gpa >= PROBATION_GPA;

module.exports = { GRADE_POINTS, PASS_MAX_POINTS, PROBATION_GPA, pointsFor, letterFor, computeGpa, isProbationGpa };
