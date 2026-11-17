'use strict';
// Reqs 61/63/64: mandatory-course candidates, hour consumption and removal-request validation.
const C = require('./advisingConstants');

const normCode = (c) => String(c || '').toUpperCase().replace(/\s+/g, '');
const familyOf = (code) => {
  const prefix = normCode(code).replace(/[0-9].*$/, '');
  return Object.keys(C.RESTRICTED_FAMILIES).find((f) => C.RESTRICTED_FAMILIES[f].includes(prefix)) || null;
};

/** Failed + unattended courses are mandatory unless an approved removal applies. */
function getMandatoryCandidates(transcript = [], approvedRemovalCodes = []) {
  const removed = new Set(approvedRemovalCodes.map(normCode));
  const seen = new Set();
  return transcript
    .filter((t) => t.status === 'failed' || t.status === 'unattended')
    .filter((t) => !removed.has(normCode(t.code)))
    .filter((t) => (seen.has(normCode(t.code)) ? false : seen.add(normCode(t.code))))
    .map((t) => ({ code: t.code, status: t.status, semester: t.semester, makeupsUsed: t.makeupsUsed || 0 }));
}

/**
 * Req 63: pick mandatory courses; they consume the allowed hours.
 * allowance: result of calculateAllowance; extraHoursApproved: hours already approved (0 for probation).
 */
function evaluateMandatorySelection({ candidates, selectedCodes, courseMap, allowance, extraHoursApproved = 0 }) {
  const errors = [];
  const candidateSet = new Set(candidates.map((c) => normCode(c.code)));
  const unique = [...new Set(selectedCodes.map(normCode))];

  unique.forEach((code) => {
    if (!candidateSet.has(code)) errors.push(`${code} is not a mandatory-course candidate (or its removal was approved)`);
    if (!courseMap[code]) errors.push(`${code} was not found in the course catalogue`);
  });

  const hoursOf = (code) => (courseMap[code] ? Number(courseMap[code].creditHours) || 0 : 0);
  const consumed = unique.reduce((sum, code) => sum + hoursOf(code), 0);
  const extra = allowance.canIncrease ? Math.max(0, extraHoursApproved) : 0;
  const limit = allowance.allowed === null ? null : allowance.allowed + extra;

  if (limit !== null && consumed > limit) {
    errors.push(`Mandatory courses need ${consumed} hours but only ${limit} are allowed. Extra hours must be approved first.`);
  }
  const remaining = limit === null ? null : Math.max(0, limit - consumed);
  return {
    ok: errors.length === 0,
    errors,
    selectedCodes: unique,
    consumedHours: consumed,
    allowedHours: limit,
    remainingHours: remaining,
    // If mandatory courses use every allowed hour, nothing else may be added without approved extra hours.
    otherCoursesLocked: remaining !== null && remaining === 0,
  };
}

/** Does `a` or `b` list the other as a prerequisite? */
function relatedByPrerequisite(a, b, courseMap) {
  const prereqs = (code) => (courseMap[normCode(code)]?.prerequisites || []).map(normCode);
  return prereqs(a).includes(normCode(b)) || prereqs(b).includes(normCode(a));
}

/**
 * Req 64: is the removal request valid for the chosen reason?
 * ctx: { student:{completedHours, transcript}, courseCode, reasonType, reasonText, plannedCodes, courseMap, extraRestrictedPairs }
 */
function validateRemovalRequest(ctx) {
  const errors = [];
  const { student, courseCode, reasonType, reasonText, plannedCodes = [], courseMap = {}, extraRestrictedPairs = [] } = ctx;
  const code = normCode(courseCode);

  if (!reasonText || String(reasonText).trim().length < 10) errors.push('A reason (at least 10 characters) is required');
  const candidates = getMandatoryCandidates(student.transcript || []);
  const entry = candidates.find((c) => normCode(c.code) === code);
  if (!entry) errors.push(`${code} is not currently a mandatory course for this student`);

  if (entry) {
    switch (reasonType) {
      case C.REMOVAL_REASONS.MAKEUP_ELIGIBILITY: {
        const failedCount = (student.transcript || []).filter((t) => t.status === 'failed').length;
        const firstMakeupOpen = entry.status === 'failed' && entry.makeupsUsed === 0; // students always get a first makeup
        const secondMakeupOpen = entry.status === 'failed' && entry.makeupsUsed === 1 && failedCount >= 1 && failedCount <= 2;
        if (!firstMakeupOpen && !secondMakeupOpen) {
          errors.push('Student has no first or second makeup left for this course (second makeup requires one or two failed courses)');
        }
        break;
      }
      case C.REMOVAL_REASONS.DEFERRAL_OVER_157_HOURS:
        if (!(Number(student.completedHours) > C.MAKEUP_DEFERRAL_HOURS)) {
          errors.push(`Deferral requires more than ${C.MAKEUP_DEFERRAL_HOURS} completed hours`);
        }
        break;
      case C.REMOVAL_REASONS.DEFERRAL_RESTRICTED_PAIR: {
        const fam = familyOf(code);
        const clash = plannedCodes.map(normCode).filter((o) => o !== code).find((o) => {
          if (!fam || familyOf(o) !== fam) return false;
          const configured = extraRestrictedPairs.some(([x, y]) => (normCode(x) === code && normCode(y) === o) || (normCode(y) === code && normCode(x) === o));
          return configured || relatedByPrerequisite(code, o, courseMap);
        });
        if (!clash) errors.push('No restricted CS/Math/Physics pair found in the same term for this course');
        break;
      }
      default:
        errors.push('Unknown removal reason type');
    }
  }
  return { ok: errors.length === 0, errors };
}

module.exports = { normCode, familyOf, getMandatoryCandidates, evaluateMandatorySelection, validateRemovalRequest };
