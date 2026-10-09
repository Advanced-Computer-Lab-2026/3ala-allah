// The ONLY place that reads course documents. If the catalogue person's Course model uses
// different field names, change normalizeCourse() and everything else keeps working.
const Course = require('../models/Course');

const SEASONS_BY_SEMESTER = (sem) => (sem % 2 === 1 ? 'WINTER' : 'SPRING');

function normalizeCourse(doc) {
  const majors = doc.majors || (doc.major ? [].concat(doc.major) : []);
  let curriculum = (doc.curriculum || []).map((c) => ({ major: c.major, semester: Number(c.semester) }));
  // Fallback for catalogues that only store one recommended semester per course.
  if (!curriculum.length && doc.course_type !== 'ELECTIVE' && doc.recommended_semester) {
    curriculum = majors.map((major) => ({ major, semester: Number(doc.recommended_semester) }));
  }
  const recommended =
    doc.recommended_semester ?? (curriculum.length ? Math.min(...curriculum.map((c) => c.semester)) : null);
  return {
    code: doc.course_code,
    name: doc.course_name,
    creditHours: Number(doc.credit_hours) || 0,
    type: doc.course_type,
    majors,
    curriculum,
    recommendedSemester: recommended,
    offeringSeason: doc.offering_season || (recommended ? SEASONS_BY_SEMESTER(recommended) : 'BOTH'),
    prerequisites: doc.prerequisites || [],
  };
}

/** @returns {Promise<Map<string, ReturnType<typeof normalizeCourse>>>} course_code -> course */
async function loadCatalogue() {
  const docs = await Course.find({}).lean();
  return new Map(docs.map((d) => [d.course_code, normalizeCourse(d)]));
}

module.exports = { normalizeCourse, loadCatalogue };
