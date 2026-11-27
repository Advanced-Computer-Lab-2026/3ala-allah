'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../services/advisingAllowance');
const B = require('../services/bachelorProject');
const M = require('../services/mandatoryCourses');
const E = require('../services/eligibleCourses');
const Q = require('../services/removalSearch');

const student = (over = {}) => ({ studentId: '64-12345', fullName: 'Test', major: 'CS', gpa: 2.0, currentSemester: 5, completedHours: 100, transcript: [], ...over });

// ---- Req 59: allowance ----
test('allowance: standard hours by semester', () => {
  assert.equal(A.calculateAllowance(student({ currentSemester: 3 })).allowed, 34);
  assert.equal(A.calculateAllowance(student({ currentSemester: 4 })).allowed, 34);
  assert.equal(A.calculateAllowance(student({ currentSemester: 6 })).allowed, 30);
  assert.equal(A.calculateAllowance(student({ currentSemester: 7 })).allowed, 28);
  assert.equal(A.calculateAllowance(student({ currentSemester: 8 })).allowed, 24);
  assert.equal(A.calculateAllowance(student({ currentSemester: 10 })).allowed, 24);
});
test('probation: the recorded standing decides when there is one, like the rest of the app; else GPA >= 3.70', () => {
  // A recorded standing wins over the GPA in both directions, so the summary agrees with drafts and extra hours.
  assert.equal(A.calculateAllowance(student({ gpa: 3.36, academicStanding: 'Probation', currentSemester: 7 })).probation, true);
  assert.equal(A.calculateAllowance(student({ gpa: 3.36, academicStanding: 'Probation', currentSemester: 7 })).allowed, 21);
  assert.equal(A.calculateAllowance(student({ gpa: 3.9, academicStanding: 'Good Academic Standing' })).probation, false);
  assert.deepEqual(A.getAdvisingReasons(student({ gpa: 3.36, academicStanding: 'Probation' })), ['PROBATION']);
  assert.equal(A.calculateAllowance(student({ gpa: 3.9 })).probation, true); //  no standing recorded: the GPA rule
});

test('allowance: probation gets 25% less, rounded up, and cannot increase', () => {
  const sem3 = A.calculateAllowance(student({ gpa: 3.7, currentSemester: 3 }));
  assert.equal(sem3.allowed, 26); // 25.5 -> 26
  assert.equal(sem3.canIncrease, false);
  assert.equal(A.calculateAllowance(student({ gpa: 4.1, currentSemester: 5 })).allowed, 23); // 22.5 -> 23
  assert.equal(A.calculateAllowance(student({ gpa: 3.9, currentSemester: 7 })).allowed, 21);
  assert.equal(A.calculateAllowance(student({ gpa: 3.9, currentSemester: 9 })).allowed, 18);
  assert.equal(A.calculateAllowance(student({ gpa: 3.69 })).probation, false);
});
test('allowance: semesters below 3 have no allowance', () => {
  assert.equal(A.calculateAllowance(student({ currentSemester: 2 })).allowed, null);
});
test('advising reasons detected', () => {
  const s = student({
    gpa: 3.8, major: 'Undeclared', transferred: true,
    transcript: [
      { code: 'A1', status: 'failed', season: 'WINTER' }, { code: 'A2', status: 'failed', season: 'WINTER' }, { code: 'A3', status: 'failed', season: 'WINTER' },
      { code: 'A4', status: 'unattended' },
    ],
  });
  assert.deepEqual(A.getAdvisingReasons(s).sort(), ['FAILED_MORE_THAN_TWO', 'PROBATION', 'TRANSFER', 'UNATTENDED', 'UNDECLARED_MAJOR']);
  assert.deepEqual(A.getAdvisingReasons(student()), []);
});
test('two failed courses do not count as "more than two"', () => {
  const s = student({ transcript: [{ code: 'A', status: 'failed', season: 'WINTER' }, { code: 'B', status: 'failed', season: 'WINTER' }] });
  assert.ok(!A.getAdvisingReasons(s).includes('FAILED_MORE_THAN_TWO'));
});
test('workflow status is derived from flags', () => {
  assert.equal(A.calculateWorkflowStatus({}), 'Not Started');
  assert.equal(A.calculateWorkflowStatus({ hasDraft: true }), 'Draft');
  assert.equal(A.calculateWorkflowStatus({ hasDraft: true, draftReady: true }), 'Ready for Student Review');
  assert.equal(A.calculateWorkflowStatus({ draftReady: true, hasPendingSlotChange: true }), 'Change Request Pending');
  assert.equal(A.calculateWorkflowStatus({ processed: true, draftReady: true }), 'Processed');
  assert.equal(A.calculateWorkflowStatus({ reopened: true }), 'Reopened');
});

// ---- Req 59: bachelor eligibility ----
const curriculum = { semesters1to6: ['CSEN102', 'MATH103', 'CSEN202'], english: ['AS102', 'RPW401'] };
const passedAll = ['CSEN102', 'MATH103', 'CSEN202', 'AS102', 'RPW401'].map((code) => ({ code, status: 'passed' }));
test('bachelor: eligible when everything is complete', () => {
  assert.equal(A.bachelorEligibility(student({ transcript: passedAll }), curriculum).eligible, true);
});
test('bachelor: one or two failed courses still eligible when English is complete', () => {
  const t = passedAll.filter((x) => x.code !== 'MATH103').concat([{ code: 'MATH103', status: 'failed' }]);
  assert.equal(A.bachelorEligibility(student({ transcript: t }), curriculum).eligible, true);
});
test('bachelor: missing RPW makes the student ineligible', () => {
  const t = passedAll.filter((x) => x.code !== 'RPW401');
  const r = A.bachelorEligibility(student({ transcript: t }), curriculum);
  assert.equal(r.eligible, false);
  assert.deepEqual(r.missingEnglish, ['RPW401']);
});
test('bachelor: record codes with a space ("MATH 103") match the space-free curriculum codes', () => {
  // academic_records store "MATH 103"; buildBachelorCurriculum strips the space. Both must still match.
  const spaced = passedAll.map((x) => ({ ...x, code: x.code.replace(/^([A-Za-z]+)(\d)/, '$1 $2') }));
  assert.ok(spaced.some((x) => x.code.includes(' ')));
  const r = A.bachelorEligibility(student({ transcript: spaced }), curriculum);
  assert.equal(r.eligible, true);
  assert.deepEqual(r.missingEnglish, []);
});
test('bachelor: three missing courses is ineligible', () => {
  const r = A.bachelorEligibility(student({ transcript: [{ code: 'AS102', status: 'passed' }, { code: 'RPW401', status: 'passed' }] }), curriculum);
  assert.equal(r.eligible, false);
});

// ---- Req 60: bachelor placement ----
const core = (code) => ({ code, name: code, type: 'core' });
const huma = (code, name) => ({ code, name, type: 'huma' });
test('placement: accepts 2 core + 2 humanities and flags humanities as extra hours', () => {
  const r = B.validateBachelorPlacement({ eligibility: { eligible: true }, season: 'WINTER', courses: [core('C1'), core('C2'), huma('H1', 'German 3'), huma('H2', 'Seminar')] });
  assert.equal(r.ok, true);
  assert.deepEqual(r.courses.map((c) => c.extraHours), [false, false, true, true]);
});
test('placement: rejects 3 core courses, 3 humanities, ineligible student and bad season', () => {
  assert.equal(B.validateBachelorPlacement({ eligibility: { eligible: true }, season: 'SPRING', courses: [core('1'), core('2'), core('3')] }).ok, false);
  assert.equal(B.validateBachelorPlacement({ eligibility: { eligible: true }, season: 'SPRING', courses: [huma('1', 'German 1'), huma('2', 'German 2'), huma('3', 'Seminar')] }).ok, false);
  assert.equal(B.validateBachelorPlacement({ eligibility: { eligible: false }, season: 'SPRING', courses: [] }).ok, false);
  assert.equal(B.validateBachelorPlacement({ eligibility: { eligible: true }, season: 'SUMMER', courses: [] }).ok, false);
});
test('placement: humanities detected by name even if type is missing', () => {
  assert.equal(B.isHumanities({ name: 'Project Management' }), true);
  assert.equal(B.isHumanities({ name: 'Introduction to Management' }), true);
  assert.equal(B.isHumanities({ name: 'Operating Systems', type: 'core' }), false);
});

// ---- Reqs 61/63: mandatory ----
const courseMap = {
  CSEN301: { code: 'CSEN301', creditHours: 6, prerequisites: ['CSEN102', 'CSEN202'] },
  CSEN202: { code: 'CSEN202', creditHours: 6, prerequisites: ['CSEN102'] },
  MATH301: { code: 'MATH301', creditHours: 8, prerequisites: ['MATH103', 'MATH203'] },
  MATH203: { code: 'MATH203', creditHours: 8, prerequisites: ['MATH103'] },
  PHYS202: { code: 'PHYS202', creditHours: 5, prerequisites: [] },
};
test('mandatory candidates: failed + unattended, minus approved removals, no duplicates', () => {
  const t = [{ code: 'CSEN 301', status: 'failed' }, { code: 'CSEN301', status: 'failed' }, { code: 'MATH203', status: 'unattended' }, { code: 'PHYS202', status: 'passed' }];
  assert.deepEqual(M.getMandatoryCandidates(t).map((c) => c.code), ['CSEN 301', 'MATH203']);
  assert.deepEqual(M.getMandatoryCandidates(t, ['math 203']).map((c) => c.code), ['CSEN 301']);
});
test('mandatory selection consumes hours and locks other courses when allowance is used up', () => {
  const candidates = [{ code: 'CSEN301' }, { code: 'MATH301' }];
  const allowance = { allowed: 14, canIncrease: true };
  const r = M.evaluateMandatorySelection({ candidates, selectedCodes: ['CSEN301', 'MATH301'], courseMap, allowance });
  assert.equal(r.ok, true);
  assert.equal(r.consumedHours, 14);
  assert.equal(r.remainingHours, 0);
  assert.equal(r.otherCoursesLocked, true);
});
test('mandatory selection over the allowance is rejected unless extra hours approved (never for probation)', () => {
  const candidates = [{ code: 'CSEN301' }, { code: 'MATH301' }];
  const base = { candidates, selectedCodes: ['CSEN301', 'MATH301'], courseMap };
  assert.equal(M.evaluateMandatorySelection({ ...base, allowance: { allowed: 10, canIncrease: true } }).ok, false);
  assert.equal(M.evaluateMandatorySelection({ ...base, allowance: { allowed: 10, canIncrease: true }, extraHoursApproved: 4 }).ok, true);
  assert.equal(M.evaluateMandatorySelection({ ...base, allowance: { allowed: 10, canIncrease: false }, extraHoursApproved: 4 }).ok, false);
});
test('mandatory selection rejects non-candidates', () => {
  const r = M.evaluateMandatorySelection({ candidates: [{ code: 'CSEN301' }], selectedCodes: ['PHYS202'], courseMap, allowance: { allowed: 34, canIncrease: true } });
  assert.equal(r.ok, false);
});

// ---- Req 64: removal validation ----
const reason = 'Student still has a makeup exam available.';
test('removal: first makeup is always available for a failed course', () => {
  const s = student({ transcript: [{ code: 'CSEN301', status: 'failed', makeupsUsed: 0 }] });
  assert.equal(M.validateRemovalRequest({ student: s, courseCode: 'CSEN301', reasonType: 'MAKEUP_ELIGIBILITY', reasonText: reason, courseMap }).ok, true);
});
test('removal: second makeup only with one or two failed courses', () => {
  const two = student({ transcript: [{ code: 'CSEN301', status: 'failed', makeupsUsed: 1 }, { code: 'MATH301', status: 'failed', makeupsUsed: 2 }] });
  assert.equal(M.validateRemovalRequest({ student: two, courseCode: 'CSEN301', reasonType: 'MAKEUP_ELIGIBILITY', reasonText: reason, courseMap }).ok, true);
  const three = student({ transcript: ['CSEN301', 'MATH301', 'PHYS202'].map((code) => ({ code, status: 'failed', makeupsUsed: 1 })) });
  assert.equal(M.validateRemovalRequest({ student: three, courseCode: 'CSEN301', reasonType: 'MAKEUP_ELIGIBILITY', reasonText: reason, courseMap }).ok, false);
});
test('removal: deferral needs more than 157 completed hours', () => {
  const t = [{ code: 'CSEN301', status: 'failed', makeupsUsed: 2 }];
  const args = { courseCode: 'CSEN301', reasonType: 'DEFERRAL_OVER_157_HOURS', reasonText: 'Deferral because of completed hours', courseMap };
  assert.equal(M.validateRemovalRequest({ ...args, student: student({ completedHours: 157, transcript: t }) }).ok, false);
  assert.equal(M.validateRemovalRequest({ ...args, student: student({ completedHours: 158, transcript: t }) }).ok, true);
});
test('removal: restricted pair detected through prerequisite chain in same family', () => {
  const s = student({ transcript: [{ code: 'CSEN301', status: 'failed', makeupsUsed: 2 }, { code: 'CSEN202', status: 'failed', makeupsUsed: 2 }] });
  const args = { student: s, courseCode: 'CSEN301', reasonType: 'DEFERRAL_RESTRICTED_PAIR', reasonText: 'Cannot take both in one term', courseMap };
  assert.equal(M.validateRemovalRequest({ ...args, plannedCodes: ['CSEN301', 'CSEN202'] }).ok, true);
  assert.equal(M.validateRemovalRequest({ ...args, plannedCodes: ['CSEN301', 'PHYS202'] }).ok, false);
});
test('removal: reason text and mandatory status are required', () => {
  const s = student({ transcript: [{ code: 'CSEN301', status: 'failed', makeupsUsed: 0 }] });
  assert.equal(M.validateRemovalRequest({ student: s, courseCode: 'CSEN301', reasonType: 'MAKEUP_ELIGIBILITY', reasonText: 'x', courseMap }).ok, false);
  assert.equal(M.validateRemovalRequest({ student: s, courseCode: 'MATH301', reasonType: 'MAKEUP_ELIGIBILITY', reasonText: reason, courseMap }).ok, false);
});

// ---- Req 70: eligible courses ----
const catalogue = [
  { code: 'CSEN301', name: 'DSA', creditHours: 6, type: 'core', major: 'ALL', recommendedSemester: 3, offeringSeason: ['Winter', 'Spring'], prerequisites: ['CSEN102', 'CSEN202'] },
  { code: 'CSEN501', name: 'DB I', creditHours: 6, type: 'core', major: 'ALL', recommendedSemester: 5, offeringSeason: ['Winter'], prerequisites: [] },
  { code: 'CSEN601', name: 'CSA', creditHours: 6, type: 'core', major: 'CS', recommendedSemester: 6, offeringSeason: ['Winter'], prerequisites: ['CSEN301'] },
  { code: 'DMET601', name: 'Web', creditHours: 4, type: 'core', major: 'DMET', recommendedSemester: 6, offeringSeason: ['Winter'], prerequisites: [] },
  { code: 'CSEN901', name: 'AI', creditHours: 4, type: 'core', major: 'CS', recommendedSemester: 9, offeringSeason: ['Winter'], prerequisites: [] },
  { code: 'MATH103', name: 'Maths', creditHours: 8, type: 'core', major: 'ALL', recommendedSemester: 1, offeringSeason: ['Winter'], prerequisites: [] },
];
test('eligible courses: exclude completed, unmet prerequisites, wrong season, unpublished, other major, future semesters', () => {
  const s = student({ major: 'CS', currentSemester: 5, transcript: [{ code: 'MATH103', status: 'passed' }, { code: 'CSEN102', status: 'passed' }, { code: 'CSEN202', status: 'passed' }] });
  const all = catalogue.map((c) => c.code);
  const win = E.getEligibleCourses(s, catalogue, { season: 'WINTER', publishedOfferingCodes: all, mandatoryCodes: [] }).map((c) => c.code);
  assert.deepEqual(win.sort(), ['CSEN301', 'CSEN501']); // 601 needs 301, DMET601 other major, 901 too far ahead, MATH103 done
  const spring = E.getEligibleCourses(s, catalogue, { season: 'SPRING', publishedOfferingCodes: all, mandatoryCodes: [] }).map((c) => c.code);
  assert.deepEqual(spring, ['CSEN301']);
  const unpublished = E.getEligibleCourses(s, catalogue, { season: 'WINTER', publishedOfferingCodes: ['CSEN501'], mandatoryCodes: [] }).map((c) => c.code);
  assert.deepEqual(unpublished, ['CSEN501']);
});
test('eligible courses: mandatory courses are not listed again', () => {
  const s = student({ transcript: [{ code: 'CSEN102', status: 'passed' }, { code: 'CSEN202', status: 'passed' }] });
  const r = E.getEligibleCourses(s, catalogue, { season: 'WINTER', publishedOfferingCodes: ['CSEN301'], mandatoryCodes: ['CSEN 301'] });
  assert.equal(r.length, 0);
});

// ---- Reqs 65-67: query builder ----
test('removal query: empty params yield an empty filter', () => assert.deepEqual(Q.buildRemovalQuery({}), {}));
test('removal query: search escapes regex characters and covers 4 fields', () => {
  const f = Q.buildRemovalQuery({ q: 'a.b(' });
  assert.equal(f.$and[0].$or.length, 4);
  assert.ok(f.$and[0].$or[0].studentId.test('xa.b(y'));
  assert.ok(!f.$and[0].$or[0].studentId.test('xaZb(y'));
});
test('removal query: filters combine advisor, status and date range (inclusive end of day)', () => {
  const f = Q.buildRemovalQuery({ advisor: 'Adv@guc.edu.eg', status: 'Pending', from: '2026-11-01', to: '2026-11-10' });
  assert.equal(f.$and.length, 3);
  assert.deepEqual(f.$and[0], { advisorEmail: 'adv@guc.edu.eg' });
  assert.equal(f.$and[2].createdAt.$lte.getHours(), 23);
});
