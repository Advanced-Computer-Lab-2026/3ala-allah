// Person 8 (Sprint 2, Req 83-96): the rules of an extra-hours request. Pure functions, no database -> unit tested
// in tests/extraHours.rules.unit.test.js. Money is WHOLE PIASTRES (100 piastres = 1 EGP), like the wallet.
//
// Req 83 in one paragraph: probation students cannot receive extra hours. Everybody else may not exceed 34 total hours.
// A student who is NOT graduating within one year may add at most 3 hours above the standard allowance; a student who IS
// graduating within one year may add hours up to the 34-hour maximum. Repeated-course hours cost EGP 1,000 each,
// new-course hours EGP 800 each.
const { standardAllowance, isProbation, MAX_HOURS } = require('./graduationRules');

const PRICE_PER_HOUR = { NEW: 80000, REPEATED: 100000 }; // piastres: EGP 800 / EGP 1,000
const MAX_EXTRA_NOT_GRADUATING = 3; //                       hours above the standard allowance
const MAX_COURSES_PER_REQUEST = 8;
const GATEWAY_SESSION_MINUTES = 30;
const LOCK_SECONDS = 120; // a payment being applied holds the request this long at most

const egp = (piastres) => (piastres / 100).toFixed(2);

// ---------------------------------------------------------------------------------------------------------- statuses

const STATUS_LABEL = {
  PENDING_APPROVAL: 'Pending Coordinator Approval',
  REJECTED: 'Rejected',
  WITHDRAWN: 'Withdrawn',
  AWAITING_PAYMENT_CHOICE: 'Awaiting Payment Choice',
  PAID: 'Paid',
  DEFERRED: 'Deferred to Next Installment',
  FAILED: 'Failed',
  CANCELLED: 'Cancelled',
  REFUNDED: 'Refunded',
};
const OPTION_LABEL = { PAY_NOW: 'Pay now', NEXT_INSTALLMENT: 'Add to next installment' };
const METHOD_LABEL = { WALLET: 'Wallet', GATEWAY: 'Payment gateway' };

// The statuses a student can still settle from: approved and waiting, or the last gateway attempt failed / was cancelled.
const SETTLEABLE = ['AWAITING_PAYMENT_CHOICE', 'FAILED', 'CANCELLED'];
// Req 86 "settlement status": what happened after approval.
const SETTLEMENT_STATUSES = ['AWAITING_PAYMENT_CHOICE', 'PAID', 'DEFERRED', 'FAILED', 'CANCELLED', 'REFUNDED'];

/** Req 84 "Coordinator decision", derived from the status so older rows (without a decision field) work too. */
function decisionOf(status) {
  if (status === 'PENDING_APPROVAL') return 'PENDING';
  if (status === 'REJECTED') return 'REJECTED';
  if (status === 'WITHDRAWN') return 'WITHDRAWN';
  return 'APPROVED'; // everything after approval
}
const DECISION_LABEL = { PENDING: 'Pending', APPROVED: 'Approved', REJECTED: 'Rejected', WITHDRAWN: 'Withdrawn' };
const DECISION_STATUSES = {
  PENDING: ['PENDING_APPROVAL'],
  APPROVED: ['AWAITING_PAYMENT_CHOICE', 'PAID', 'DEFERRED', 'FAILED', 'CANCELLED', 'REFUNDED'],
  REJECTED: ['REJECTED'],
  WITHDRAWN: ['WITHDRAWN'],
};

// ------------------------------------------------------------------------------------------------------ cost (Req 83, 88)

const pricePerHour = (repeated) => (repeated ? PRICE_PER_HOUR.REPEATED : PRICE_PER_HOUR.NEW);

/** Adds price and subtotal to each course. `courses` = [{ course_code, course_name, credit_hours, repeated, offering_id }] */
function costCourses(courses) {
  const priced = courses.map((c) => {
    const price_per_hour = pricePerHour(Boolean(c.repeated));
    return { ...c, repeated: Boolean(c.repeated), price_per_hour, subtotal: c.credit_hours * price_per_hour };
  });
  return {
    courses: priced,
    total_hours: priced.reduce((s, c) => s + c.credit_hours, 0),
    total_amount: priced.reduce((s, c) => s + c.subtotal, 0),
  };
}

// ------------------------------------------------------------------------------------------------- eligibility (Req 83)

/**
 * The eligibility checks of Req 83 for one student.
 * @param semester            student_profiles.current_semester
 * @param standing            student_profiles.academic_standing
 * @param advisingReasons     student_profiles.advising_reasons (PROBATION also counts)
 * @param activeExtraHours    extra hours already paid / deferred for the SAME term
 * @param requestedHours      the hours of this request
 * @param graduatingWithinYear  true when the student has an accepted graduation plan (Req 113: "within one year")
 * @returns {{ passed, checks, standardAllowance, probation, activeExtraHours, requestedHours, totalAfter, maxTotal,
 *             graduatingWithinYear, maxExtraHours, remainingExtraHours }}
 */
function evaluateEligibility({ semester, standing, advisingReasons = [], activeExtraHours = 0, requestedHours = 0, graduatingWithinYear = false }) {
  const probation = isProbation(standing) || advisingReasons.includes('PROBATION');
  const allowance = standardAllowance(semester, false); // the NORMAL allowance: probation students get no extra at all
  const extraAfter = activeExtraHours + requestedHours;
  const totalAfter = allowance + extraAfter;

  // The most extra hours (in total, this term) the rules would ever allow this student.
  const maxExtraHours = probation ? 0 : Math.max(0, graduatingWithinYear ? MAX_HOURS - allowance : Math.min(MAX_EXTRA_NOT_GRADUATING, MAX_HOURS - allowance));
  const remainingExtraHours = Math.max(0, maxExtraHours - activeExtraHours);

  const checks = [
    {
      code: 'NOT_ON_PROBATION', passed: !probation,
      label: 'Not on probation',
      detail: probation ? 'Probation students cannot receive extra hours.' : 'The student is not on probation.',
    },
    {
      code: 'HOURS_REQUESTED', passed: requestedHours > 0,
      label: 'At least one extra hour requested',
      detail: requestedHours > 0 ? `${requestedHours} extra hour${requestedHours === 1 ? '' : 's'} requested.` : 'Choose at least one course.',
    },
    {
      code: 'WITHIN_MAX_TOTAL', passed: totalAfter <= MAX_HOURS,
      label: `Total of at most ${MAX_HOURS} hours`,
      detail: `${allowance} standard + ${extraAfter} extra = ${totalAfter} hours (maximum ${MAX_HOURS}).`,
    },
    graduatingWithinYear
      ? {
        code: 'WITHIN_EXTRA_LIMIT', passed: totalAfter <= MAX_HOURS,
        label: 'Graduating within one year: extra hours up to the 34-hour maximum',
        detail: `The student has an accepted graduation plan, so extra hours may go up to ${MAX_HOURS} in total.`,
      }
      : {
        code: 'WITHIN_EXTRA_LIMIT', passed: extraAfter <= MAX_EXTRA_NOT_GRADUATING,
        label: `Not graduating within one year: at most ${MAX_EXTRA_NOT_GRADUATING} hours above the standard allowance`,
        detail: `${extraAfter} extra hour${extraAfter === 1 ? '' : 's'} (limit ${MAX_EXTRA_NOT_GRADUATING}); there is no accepted graduation plan.`,
      },
  ];
  return {
    passed: checks.every((c) => c.passed),
    checks,
    standardAllowance: allowance,
    probation,
    activeExtraHours,
    requestedHours,
    totalAfter,
    maxTotal: MAX_HOURS,
    graduatingWithinYear,
    maxExtraHours,
    remainingExtraHours,
  };
}

// ------------------------------------------------------------------------------------------------ installment (Req 92)

/**
 * "My next university installment": the installment of the first academic term that has not started yet (the one the
 * student is being advised for). When every term has started, the request's own term is used.
 * @param terms         academic_terms rows
 * @param fallbackTerm  the term of the request
 */
function nextInstallment(terms, now = new Date(), fallbackTerm = null) {
  const upcoming = [...terms].filter((t) => new Date(t.term_start) > now).sort((a, b) => new Date(a.term_start) - new Date(b.term_start))[0];
  const term = upcoming ?? fallbackTerm;
  if (!term) return null;
  return { label: `${term.name} installment`, due_date: new Date(term.term_start), term_id: term._id };
}

/** The term whose advising season is open: the first term (by start) whose advising deadline has not passed. */
function advisingTerm(terms, now = new Date()) {
  const sorted = [...terms].sort((a, b) => new Date(a.term_start) - new Date(b.term_start));
  return sorted.find((t) => new Date(t.advising_deadline) >= now)
    ?? sorted.find((t) => new Date(t.term_end) >= now)
    ?? null;
}

// ----------------------------------------------------------------------------------------------------- workflow mapping

/**
 * The workflow action that makes `status` the student's status again. Used to put the student back where they were
 * when a request is rejected or withdrawn. A student who was "Not Started" is put back to "Draft": an Advisor asking
 * for extra hours has started on the schedule.
 */
function restoreActionFor(status, transitions) {
  const found = Object.entries(transitions).find(([, label]) => label === status);
  return found ? found[0] : 'DRAFT_CREATED';
}

module.exports = {
  PRICE_PER_HOUR, MAX_EXTRA_NOT_GRADUATING, MAX_COURSES_PER_REQUEST, GATEWAY_SESSION_MINUTES, LOCK_SECONDS, MAX_HOURS,
  STATUS_LABEL, OPTION_LABEL, METHOD_LABEL, SETTLEABLE, SETTLEMENT_STATUSES, DECISION_LABEL, DECISION_STATUSES,
  egp, decisionOf, pricePerHour, costCourses, evaluateEligibility, nextInstallment, advisingTerm, restoreActionFor,
};
