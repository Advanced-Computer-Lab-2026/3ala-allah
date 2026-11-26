'use strict';
// Req 70: other courses an advising student can take in the selected term.
const { normCode } = require('./mandatoryCourses');

/**
 * @param student { major, currentSemester, transcript }
 * @param catalogue [{ code, name, creditHours, type, major, recommendedSemester, offeringSeason, prerequisites[] }]
 * @param opts { season, publishedOfferingCodes:Set|Array, mandatoryCodes:Array }
 */
function getEligibleCourses(student, catalogue, opts) {
  const passed = new Set((student.transcript || []).filter((t) => t.status === 'passed').map((t) => normCode(t.code)));
  const mandatory = new Set((opts.mandatoryCodes || []).map(normCode));
  const published = new Set([...(opts.publishedOfferingCodes || [])].map(normCode));
  const season = String(opts.season || '').toLowerCase();
  const major = String(student.major || '').toUpperCase();

  return catalogue
    .map((course) => {
      const code = normCode(course.code);
      const reasons = [];
      if (passed.has(code)) reasons.push('Completed');
      if (mandatory.has(code)) reasons.push('Already mandatory');
      const unmet = (course.prerequisites || []).filter((p) => p && !passed.has(normCode(p)));
      if (unmet.length) reasons.push(`Unmet prerequisites: ${unmet.join(', ')}`);
      const seasons = [].concat(course.offeringSeason || []).map((s) => String(s).toLowerCase());
      if (seasons.length && !seasons.includes(season) && !seasons.includes('all')) reasons.push('Not offered in this season');
      if (!published.has(code)) reasons.push('No published offering this term');
      const courseMajor = String(course.major || 'ALL').toUpperCase();
      if (!['ALL', 'BOTH', 'MET'].includes(courseMajor) && courseMajor !== major && !courseMajor.includes(major)) reasons.push('Different major');
      if (course.recommendedSemester && Number(course.recommendedSemester) > Number(student.currentSemester)) reasons.push('Beyond current semester');
      return { course, reasons };
    })
    .filter((x) => x.reasons.length === 0)
    .map((x) => x.course);
}

module.exports = { getEligibleCourses };
