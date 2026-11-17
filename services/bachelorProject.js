'use strict';
// Req 60: add bachelor project (Winter/Spring) with up to 4 accompanying courses (<=2 core, <=2 humanities).
const C = require('./advisingConstants');

function isHumanities(course) {
  if (!course) return false;
  if (String(course.type || '').toLowerCase() === 'huma') return true;
  return C.HUMANITIES_NAME_PATTERNS.some((re) => re.test(String(course.name || '').trim()));
}
const isCore = (course) => String(course.type || '').toLowerCase() === 'core' && !isHumanities(course);

/**
 * @returns {{ok:boolean, errors:string[], courses:Array}} each course gets `extraHours` (humanities are extra hours).
 */
function validateBachelorPlacement({ eligibility, season, courses = [] }) {
  const errors = [];
  if (!eligibility || !eligibility.eligible) errors.push('Student is not eligible for the bachelor project');
  if (!C.BACHELOR_SEASONS.includes(season)) errors.push('Season must be WINTER or SPRING');

  const codes = courses.map((c) => c.code);
  if (new Set(codes).size !== codes.length) errors.push('Duplicate courses selected');
  if (courses.length > C.BACHELOR_MAX_COURSES) errors.push(`At most ${C.BACHELOR_MAX_COURSES} courses may accompany the project`);

  const core = courses.filter(isCore).length;
  const huma = courses.filter(isHumanities).length;
  if (core > C.BACHELOR_MAX_CORE) errors.push(`At most ${C.BACHELOR_MAX_CORE} core courses allowed (got ${core})`);
  if (huma > C.BACHELOR_MAX_HUMANITIES) errors.push(`At most ${C.BACHELOR_MAX_HUMANITIES} humanities courses allowed (got ${huma})`);
  const other = courses.length - core - huma;
  if (other > 0) errors.push('Only core and humanities courses may accompany the bachelor project');

  const tagged = courses.map((c) => ({ ...c, category: isHumanities(c) ? 'humanities' : 'core', extraHours: isHumanities(c) }));
  return { ok: errors.length === 0, errors, courses: tagged };
}

module.exports = { isHumanities, isCore, validateBachelorPlacement };
