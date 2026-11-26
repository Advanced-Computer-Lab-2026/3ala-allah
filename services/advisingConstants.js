'use strict';
// Business constants taken from Advising_System requirements (59, 60, 63, 64, 70).

const PROBATION_GPA = 3.7; // GUC scale: 3.70 or above = probation (req 59)
const PROBATION_REDUCTION = 0.25; // 25% fewer hours, rounded up (req 59)
const MAKEUP_DEFERRAL_HOURS = 157; // req 64: deferral if completed hours > 157

// Standard allowances by semester (req 59)
function standardAllowance(semester) {
  if (!Number.isFinite(semester) || semester < 3) return null; // not defined for semesters 1-2
  if (semester <= 4) return 34;
  if (semester <= 6) return 30;
  if (semester === 7) return 28;
  return 24; // semester 8 onward
}

const ADVISING_REASONS = Object.freeze({
  PROBATION: 'PROBATION',
  FAILED_MORE_THAN_TWO: 'FAILED_MORE_THAN_TWO',
  UNATTENDED: 'UNATTENDED',
  UNDECLARED_MAJOR: 'UNDECLARED_MAJOR',
  TRANSFER: 'TRANSFER',
});

const REASON_LABELS = Object.freeze({
  PROBATION: 'Probation',
  FAILED_MORE_THAN_TWO: 'More than two failed courses in a season',
  UNATTENDED: 'Unattended courses',
  UNDECLARED_MAJOR: 'Undeclared CS/DMET major',
  TRANSFER: 'Transfer from another major/university',
});

const REMOVAL_REASONS = Object.freeze({
  MAKEUP_ELIGIBILITY: 'MAKEUP_ELIGIBILITY',
  DEFERRAL_OVER_157_HOURS: 'DEFERRAL_OVER_157_HOURS',
  DEFERRAL_RESTRICTED_PAIR: 'DEFERRAL_RESTRICTED_PAIR',
});

const REMOVAL_STATUS = Object.freeze({
  PENDING: 'Pending',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
});

const { SEASONS } = require('./academicConfig'); // the team's season list (WINTER, SPRING, SUMMER)

// Bachelor project (req 60)
const BACHELOR_MAX_COURSES = 4;
const BACHELOR_MAX_CORE = 2;
const BACHELOR_MAX_HUMANITIES = 2;
const BACHELOR_SEASONS = Object.freeze(['WINTER', 'SPRING']);

// Humanities = German courses, Seminar, Introduction to Management, Project Management
const HUMANITIES_NAME_PATTERNS = [/german/i, /^seminar$/i, /introduction to management/i, /project management/i];

// Families used for the "restricted pair" deferral (req 64): CS, Math, Physics.
const RESTRICTED_FAMILIES = Object.freeze({
  CS: ['CSEN', 'CSIS', 'DMET'],
  MATH: ['MATH'],
  PHYSICS: ['PHYS', 'PHYSP', 'PHYST'],
});


// ---- team-specific settings (3ala-allah repo) ----
const { ENGLISH_CODES } = require('../data/curriculum');
// "All English courses including RPW" (req 59) - the team's curriculum already lists them.
const englishCodes = ENGLISH_CODES;
// Extra restricted CS/Math/Physics pairs (req 64), besides pairs linked by a prerequisite. e.g. [['MATH 301','PHYS 301']]
const extraRestrictedPairs = [];
// BOTH in Course.offering_season means "Winter and Spring" here.
const seasonsOf = (course) => (course.offering_season === 'BOTH' || !course.offering_season ? ['WINTER', 'SPRING'] : [course.offering_season]);

module.exports = {
  englishCodes, extraRestrictedPairs, seasonsOf,
  PROBATION_GPA, PROBATION_REDUCTION, MAKEUP_DEFERRAL_HOURS, standardAllowance,
  ADVISING_REASONS, REASON_LABELS, REMOVAL_REASONS, REMOVAL_STATUS, SEASONS,
  BACHELOR_MAX_COURSES, BACHELOR_MAX_CORE, BACHELOR_MAX_HUMANITIES, BACHELOR_SEASONS,
  HUMANITIES_NAME_PATTERNS, RESTRICTED_FAMILIES,
};
