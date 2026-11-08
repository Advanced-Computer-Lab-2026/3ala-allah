// Unit tests for Person 7's graduation-plan rules (Req 103, 106, 107). No database.
const test = require('node:test');
const assert = require('node:assert');
const r = require('../services/graduationRules');

const course = (courseCode, creditHours, offeringSeason, prerequisites = [], reason = 'NOT_TAKEN') =>
  ({ courseCode, courseName: courseCode, creditHours, offeringSeason, prerequisites, reason });
const REMAINING = [
  course('CSEN 701', 4, 'WINTER', [], 'FAILED'),
  course('CSEN 702', 4, 'WINTER'),
  course('CSEN 801', 4, 'SPRING', ['CSEN 702']),
  course('CSEN 802', 4, 'BOTH'),
  course('CSEN 901', 2, 'SUMMER'),
];
const TERMS = r.termLimits(r.nextPlanTerms({ season: 'SPRING', academicYear: '2026/2027' }), { currentSemester: 8, standing: 'Good' });
const [SUMMER, WINTER, SPRING] = TERMS.map((t) => t.key);
const plan = (pairs, exitExam) => r.validatePlan({ remaining: REMAINING, terms: TERMS, assignments: new Map(pairs), exitExam });

test('the plan terms are the next Winter, Spring and Summer after the current term', () => {
  assert.deepStrictEqual(r.nextPlanTerms({ season: 'WINTER', academicYear: '2026/2027' }).map((t) => t.label),
    ['Spring 2026/2027', 'Summer 2026/2027', 'Winter 2027/2028']);
  assert.deepStrictEqual(r.nextPlanTerms({ season: 'SUMMER', academicYear: '2026/2027' }).map((t) => t.key),
    ['WINTER 2027/2028', 'SPRING 2027/2028', 'SUMMER 2027/2028']);
  assert.deepStrictEqual(r.termFromDate(new Date('2026-11-08')), { season: 'WINTER', academicYear: '2026/2027' });
  assert.deepStrictEqual(r.termFromDate(new Date('2027-01-15')), { season: 'WINTER', academicYear: '2026/2027' });
  assert.deepStrictEqual(r.termFromDate(new Date('2027-03-01')), { season: 'SPRING', academicYear: '2026/2027' });
  assert.deepStrictEqual(r.termFromDate(new Date('2027-07-20')), { season: 'SUMMER', academicYear: '2026/2027' });
});

test('standard allowance follows Req 59, probation is 25% less rounded up', () => {
  assert.deepStrictEqual([3, 4, 5, 6, 7, 8, 10].map((s) => r.standardAllowance(s)), [34, 34, 30, 30, 28, 24, 24]);
  assert.strictEqual(r.standardAllowance(7, true), 21);
  assert.strictEqual(r.standardAllowance(5, true), 23); // 22.5 -> 23
});

test('each term limit uses the semester the student will be in; Summer does not count; extra hours need approval', () => {
  const terms = r.nextPlanTerms({ season: 'WINTER', academicYear: '2026/2027' }); // Spring, Summer, Winter
  const limits = r.termLimits(terms, { currentSemester: 6, standing: 'Good Academic Standing', approvedExtra: new Map([[terms[0].key, 10]]) });
  assert.deepStrictEqual(limits.map((t) => t.semester), [7, 7, 8]);
  assert.deepStrictEqual(limits.map((t) => t.limit), [34, 28, 24], 'Spring 28 + 10 approved is capped at 34');
  const probation = r.termLimits(terms, { currentSemester: 6, standing: 'Probation', approvedExtra: new Map([[terms[0].key, 10]]) });
  assert.deepStrictEqual(probation.map((t) => t.limit), [21, 21, 18], 'probation students get no increase');
});

test('offering seasons: BOTH means Winter or Spring; published offerings, when a term has them, decide', () => {
  const [spring, summer, winter] = r.nextPlanTerms({ season: 'WINTER', academicYear: '2026/2027' });
  const both = course('X 100', 2, 'BOTH');
  assert.deepStrictEqual([spring, summer, winter].map((t) => r.isOffered(both, t)), [true, false, true]);
  assert.strictEqual(r.isOffered(course('X 200', 2, 'SUMMER'), summer), true);
  assert.strictEqual(r.isOffered(both, spring, new Set(['Y 1'])), false, 'not among the published offerings');
  assert.strictEqual(r.isOffered(course('X 200', 2, 'SUMMER'), spring, new Set(['X 200'])), true);
});

test('assignments may only use remaining courses and the plan terms', () => {
  assert.strictEqual(r.normalizeAssignments({ 'CSEN 701': WINTER, 'CSEN 702': '' }, { remaining: REMAINING, terms: TERMS }).value.size, 1);
  assert.match(r.normalizeAssignments({ 'MATH 101': WINTER }, { remaining: REMAINING, terms: TERMS }).errors[0], /not one of the student's remaining/);
  assert.match(r.normalizeAssignments({ 'CSEN 701': 'WINTER 2030/2031' }, { remaining: REMAINING, terms: TERMS }).errors[0], /not one of this plan's terms/);
  assert.strictEqual(r.normalizeAssignments([], { remaining: REMAINING, terms: TERMS }).ok, false);
});

test('a complete and valid plan can be submitted', () => {
  const v = plan([['CSEN 701', WINTER], ['CSEN 702', WINTER], ['CSEN 801', SPRING], ['CSEN 802', SPRING], ['CSEN 901', SUMMER]]);
  assert.deepStrictEqual(v.issues, []);
  assert.strictEqual(v.canSubmit, true);
  assert.deepStrictEqual(v.terms.map((t) => t.hours), [2, 8, 8]);
});

test('wrong season, prerequisite order and credit limit are reported', () => {
  const v = plan([['CSEN 701', SUMMER], ['CSEN 702', SPRING], ['CSEN 801', SPRING], ['CSEN 802', WINTER], ['CSEN 901', SUMMER]]);
  const types = v.issues.map((i) => `${i.type}:${i.courseCode ?? i.termKey}`);
  assert.ok(types.includes('SEASON:CSEN 701'));
  assert.ok(types.includes('SEASON:CSEN 702'));
  assert.ok(types.includes('PREREQUISITE:CSEN 801'), 'same term as its prerequisite is not allowed');
  assert.strictEqual(v.canSubmit, false);
  const tight = r.validatePlan({ remaining: REMAINING, terms: TERMS.map((t) => ({ ...t, limit: 4 })),
    assignments: new Map([['CSEN 701', WINTER], ['CSEN 702', WINTER]]) });
  assert.ok(tight.issues.some((i) => i.type === 'CREDIT_LIMIT' && i.termKey === WINTER));
});

test('an unfinished plan lists what is missing (allowed as a draft, blocks submission)', () => {
  const v = plan([['CSEN 702', WINTER]]);
  assert.deepStrictEqual(v.unassigned, ['CSEN 701', 'CSEN 801', 'CSEN 802', 'CSEN 901']);
  assert.strictEqual(v.valid, true, 'nothing placed is wrong');
  assert.strictEqual(v.complete, false);
  assert.strictEqual(v.canSubmit, false);
  assert.ok(v.issues.some((i) => i.type === 'PREREQUISITE') === false);
  assert.match(plan([['CSEN 801', SPRING]]).issues.find((i) => i.type === 'PREREQUISITE').message, /not in the plan yet/);
});

test('an approved exit exam replaces the single failed course; a pending one does not', () => {
  const rest = [['CSEN 702', WINTER], ['CSEN 801', SPRING], ['CSEN 802', SPRING], ['CSEN 901', SUMMER]];
  const approved = plan(rest, { courseCode: 'CSEN 701', status: 'APPROVED' });
  assert.strictEqual(approved.canSubmit, true);
  assert.strictEqual(approved.exitExamCourse, 'CSEN 701');
  const pending = plan(rest, { courseCode: 'CSEN 701', status: 'PENDING' });
  assert.strictEqual(pending.canSubmit, false);
  assert.match(pending.issues[0].message, /still pending/);
});
