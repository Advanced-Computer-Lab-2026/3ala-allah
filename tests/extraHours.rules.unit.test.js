// Person 8 (Req 83, 92): the pure rules of extra-hours requests. No database.
const test = require('node:test');
const assert = require('node:assert');
const r = require('../services/extraHoursRules');

const base = { semester: 5, standing: 'Good Academic Standing' }; // standard allowance 30

test('cost: repeated hours EGP 1,000, new hours EGP 800, in piastres', () => {
  const { courses, total_hours, total_amount } = r.costCourses([
    { course_code: 'A', credit_hours: 2, repeated: true }, { course_code: 'B', credit_hours: 1, repeated: false },
  ]);
  assert.equal(courses[0].price_per_hour, 100000);
  assert.equal(courses[0].subtotal, 200000);
  assert.equal(courses[1].subtotal, 80000);
  assert.equal(total_hours, 3);
  assert.equal(total_amount, 280000);
  assert.equal(r.egp(total_amount), '2800.00');
});

test('eligibility: probation students never get extra hours', () => {
  const e = r.evaluateEligibility({ ...base, standing: 'Probation', requestedHours: 1 });
  assert.equal(e.passed, false);
  assert.equal(e.checks.find((c) => c.code === 'NOT_ON_PROBATION').passed, false);
  assert.equal(e.maxExtraHours, 0);
  assert.equal(r.evaluateEligibility({ ...base, advisingReasons: ['PROBATION'], requestedHours: 1 }).passed, false);
});

test('eligibility: not graduating within a year -> at most 3 hours above the standard allowance', () => {
  assert.equal(r.evaluateEligibility({ ...base, requestedHours: 3 }).passed, true);
  const four = r.evaluateEligibility({ ...base, requestedHours: 4 });
  assert.equal(four.passed, false);
  assert.equal(four.checks.find((c) => c.code === 'WITHIN_EXTRA_LIMIT').passed, false);
  // hours already paid / deferred in the same term count towards the 3
  assert.equal(r.evaluateEligibility({ ...base, activeExtraHours: 2, requestedHours: 2 }).passed, false);
  assert.equal(r.evaluateEligibility({ ...base, activeExtraHours: 2, requestedHours: 1 }).passed, true);
});

test('eligibility: graduating within a year -> up to the 34-hour maximum', () => {
  const e = r.evaluateEligibility({ ...base, requestedHours: 4, graduatingWithinYear: true });
  assert.equal(e.passed, true);
  assert.equal(e.totalAfter, 34);
  assert.equal(r.evaluateEligibility({ ...base, requestedHours: 5, graduatingWithinYear: true }).passed, false); // 35 > 34
});

test('eligibility: nobody exceeds 34, and a student already at 34 cannot get any', () => {
  const e = r.evaluateEligibility({ semester: 3, standing: 'Good', requestedHours: 1, graduatingWithinYear: true }); // allowance 34
  assert.equal(e.passed, false);
  assert.equal(e.maxExtraHours, 0);
  assert.equal(e.remainingExtraHours, 0);
});

test('eligibility: asking for nothing is not a request', () => {
  assert.equal(r.evaluateEligibility({ ...base, requestedHours: 0 }).checks.find((c) => c.code === 'HOURS_REQUESTED').passed, false);
});

test('remaining extra hours shrink with active ones', () => {
  assert.equal(r.evaluateEligibility({ ...base, activeExtraHours: 1 }).remainingExtraHours, 2);
  assert.equal(r.evaluateEligibility({ semester: 8, standing: 'Good', graduatingWithinYear: true }).maxExtraHours, 10); // 34 - 24
});

test('decision is derived from the status (older rows have no decision field)', () => {
  assert.equal(r.decisionOf('PENDING_APPROVAL'), 'PENDING');
  assert.equal(r.decisionOf('REJECTED'), 'REJECTED');
  assert.equal(r.decisionOf('WITHDRAWN'), 'WITHDRAWN');
  for (const s of ['AWAITING_PAYMENT_CHOICE', 'PAID', 'DEFERRED', 'FAILED', 'CANCELLED', 'REFUNDED']) assert.equal(r.decisionOf(s), 'APPROVED');
});

test('next installment: the first term that has not started; else the request\'s own term', () => {
  const terms = [
    { _id: 'w', name: 'Winter 2026/2027', term_start: '2026-09-12' }, { _id: 's', name: 'Spring 2026/2027', term_start: '2027-02-06' },
  ];
  const a = r.nextInstallment(terms, new Date('2026-11-15'));
  assert.equal(a.label, 'Spring 2026/2027 installment');
  assert.equal(a.due_date.toISOString().slice(0, 10), '2027-02-06');
  assert.equal(r.nextInstallment(terms, new Date('2026-08-01')).label, 'Winter 2026/2027 installment');
  assert.equal(r.nextInstallment(terms, new Date('2027-03-01'), terms[1]).label, 'Spring 2026/2027 installment');
  assert.equal(r.nextInstallment([], new Date()), null);
});

test('advising term: the first term whose advising deadline has not passed', () => {
  const terms = [
    { _id: 'w', name: 'Winter', term_start: '2026-09-12', term_end: '2027-01-31', advising_deadline: '2026-10-31T23:59:00' },
    { _id: 's', name: 'Spring', term_start: '2027-02-06', term_end: '2027-06-30', advising_deadline: '2027-02-28T23:59:00' },
  ];
  assert.equal(r.advisingTerm(terms, new Date('2026-10-01')).name, 'Winter');
  assert.equal(r.advisingTerm(terms, new Date('2026-11-15')).name, 'Spring');
  assert.equal(r.advisingTerm(terms, new Date('2027-05-01')).name, 'Spring'); // deadline passed: still the running term
  assert.equal(r.advisingTerm(terms, new Date('2028-01-01')), null);
});

test('restore action: the inverse of a status, "Not Started" falls back to Draft', () => {
  const transitions = { DRAFT_CREATED: 'Draft', SENT_FOR_STUDENT_REVIEW: 'Ready for Student Review' };
  assert.equal(r.restoreActionFor('Ready for Student Review', transitions), 'SENT_FOR_STUDENT_REVIEW');
  assert.equal(r.restoreActionFor('Not Started', transitions), 'DRAFT_CREATED');
});
