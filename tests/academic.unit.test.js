// Unit tests for Person 5's pure logic (no database needed).
// Run: node --test tests/academic.unit.test.js
const test = require('node:test');
const assert = require('node:assert');
const { catalogueDocs } = require('../data/curriculum');
const { normalizeCourse } = require('../services/courseCatalog');
const { computeGpa, letterFor } = require('../services/gradeScale');
const A = require('../services/academicService');
const { validatePreferences } = require('../services/preferenceRules');
const { buildProfileFilter, matchesSearch } = require('../controllers/advisingStudentController');
const { generateRecords, termOf } = require('../seed/seedAcademic');

const catalogue = new Map(catalogueDocs().map((d) => [d.course_code, normalizeCourse(d)]));
const rec = (course_code, academic_year, season, status, points, attempt = 'REGULAR') => ({
  course_code, academic_year, season, status, attempt,
  grade_points: points, grade_letter: points == null ? undefined : letterFor(points),
});

test('GPA is weighted by credit hours (GUC scale, lower is better)', () => {
  // (1.0×6 + 3.0×2) / 8 = 12/8 = 1.5
  assert.equal(computeGpa([{ points: 1.0, hours: 6 }, { points: 3.0, hours: 2 }]), 1.5);
  assert.equal(computeGpa([]), null);
  assert.equal(letterFor(3.7), 'D+');
});

test('a course failed then passed in the first makeup counts once, with the makeup grade', () => {
  const records = [
    rec('CSEN 102', '2025/2026', 'WINTER', 'FAILED', 5.0),
    rec('CSEN 102', '2025/2026', 'WINTER', 'COMPLETED', 4.0, 'FIRST_MAKEUP'),
    rec('MATH 103', '2025/2026', 'WINTER', 'COMPLETED', 1.0),
  ];
  const o = A.courseOutcomes(records);
  assert.equal(o.get('CSEN 102').passed, true);
  assert.equal(o.get('CSEN 102').final.attempt, 'FIRST_MAKEUP');
  // (4.0×6 + 1.0×8) / 14 = 32/14 = 2.2857 -> 2.29
  assert.equal(A.cumulativeGpa(o, catalogue), 2.29);
});

test('Req 54: history splits completed / current / remaining and lists elective slots', () => {
  const profile = { _id: 's1', guc_student_id: '58-1234', major: 'CS', current_semester: 2 };
  const records = [
    rec('CSEN 102', '2025/2026', 'WINTER', 'COMPLETED', 1.3),
    rec('MATH 103', '2025/2026', 'WINTER', 'FAILED', 5.0),
    rec('CSEN 202', '2025/2026', 'SPRING', 'IN_PROGRESS', null),
  ];
  const h = A.buildAcademicHistory({ profile, user: { full_name: 'X', guc_email: 'x@student.guc.edu.eg' }, advisor: null, records, catalogue });
  assert.deepEqual(h.completed.map((c) => c.code), ['CSEN 102']);
  assert.deepEqual(h.current.map((c) => c.code), ['CSEN 202']);
  const math = h.remaining.find((c) => c.code === 'MATH 103');
  assert.equal(math.previousResult, 'FAILED');
  assert.equal(math.offeringSeason, 'WINTER');
  const csen301 = h.remaining.find((c) => c.code === 'CSEN 301');
  assert.deepEqual(csen301.prerequisites, [{ code: 'CSEN 102', met: true }, { code: 'CSEN 202', met: false }]);
  assert.equal(h.remaining.filter((c) => c.type === 'ELECTIVE').length, 4);
  assert.ok(!h.remaining.some((c) => c.code === 'DMET 601'), 'DMET-only course must not appear for CS');
  assert.equal(h.summary.completedHours, 6);
  assert.equal(h.summary.currentHours, 6);
});

test('Req 55: transcript has Winter / Spring / Summer / makeup sections and GPAs', () => {
  const records = [
    rec('CSEN 102', '2025/2026', 'WINTER', 'FAILED', 5.0),
    rec('CSEN 102', '2025/2026', 'WINTER', 'FAILED', 5.0, 'FIRST_MAKEUP'),
    rec('CSEN 102', '2025/2026', 'WINTER', 'COMPLETED', 3.7, 'SECOND_MAKEUP'),
    rec('MATH 203', '2025/2026', 'SPRING', 'COMPLETED', 2.0),
    rec('PHYS 101', '2025/2026', 'SUMMER', 'COMPLETED', 3.0),
    rec('MATH 103', '2024/2025', 'WINTER', 'COMPLETED', 1.0),
  ];
  assert.deepEqual(A.listAttendedYears(records), ['2025/2026', '2024/2025']);
  const t = A.buildTranscript({ records, year: '2025/2026', catalogue });
  assert.deepEqual(t.sections.map((s) => s.key), ['WINTER', 'SPRING', 'SUMMER', 'FIRST_MAKEUP', 'SECOND_MAKEUP']);
  assert.equal(t.sections[0].termGpa, 5);
  assert.equal(t.sections[0].hoursEarned, 0);
  // Year GPA uses the final grade of each course: (3.7×6 + 2.0×8 + 3.0×5) / 19 = 53.2/19 = 2.8
  assert.equal(t.yearGpa, 2.8);
  // Cumulative also includes MATH 103 from 2024/2025: (53.2 + 1.0×8) / 27 = 61.2/27 = 2.27
  assert.equal(t.cumulativeGpa, 2.27);
  assert.equal(t.cumulativeHoursEarned, 27);
});

test('Req 61: failed and unattended courses are mandatory unless passed, retaken now, or removed', () => {
  const records = [
    rec('CSEN 102', '2025/2026', 'WINTER', 'FAILED', 5.0),
    { course_code: 'PHYS 101', academic_year: '2025/2026', season: 'WINTER', status: 'UNATTENDED', grade_letter: 'FA' },
    rec('MATH 103', '2025/2026', 'WINTER', 'FAILED', 5.0),
    rec('MATH 103', '2025/2026', 'WINTER', 'COMPLETED', 4.0, 'FIRST_MAKEUP'),
    rec('EDPT 201', '2024/2025', 'WINTER', 'FAILED', 5.0),
    rec('EDPT 201', '2025/2026', 'WINTER', 'IN_PROGRESS', null),
    rec('CHEMt 102', '2025/2026', 'WINTER', 'FAILED', 5.0),
  ];
  const list = A.mandatoryCandidates({ records, catalogue, removedCodes: ['CHEMt 102'] });
  assert.deepEqual(list.map((c) => [c.code, c.reason, c.mandatory]), [
    ['CHEMt 102', 'FAILED', false],
    ['CSEN 102', 'FAILED', true],
    ['PHYS 101', 'UNATTENDED', true],
  ]);
});

test('Req 59: credit-hour allowance, probation is 25% less rounded up', () => {
  assert.deepEqual([3, 5, 7, 8, 9].map((s) => A.creditHourAllowance(s, false).allowed), [34, 30, 28, 24, 24]);
  // 34×0.75 = 25.5 -> 26, 30×0.75 = 22.5 -> 23, 28×0.75 = 21, 24×0.75 = 18
  assert.deepEqual([3, 5, 7, 8].map((s) => A.creditHourAllowance(s, true).allowed), [26, 23, 21, 18]);
  assert.equal(A.creditHourAllowance(5, true).canIncrease, false);
});

test('Req 59: advising reasons are calculated from the record', () => {
  const profile = { major: 'CS', academic_standing: 'Good Academic Standing' };
  const records = [
    rec('CSEN 102', '2025/2026', 'WINTER', 'FAILED', 5.0),
    rec('MATH 103', '2025/2026', 'WINTER', 'FAILED', 5.0),
    rec('PHYS 101', '2025/2026', 'WINTER', 'FAILED', 5.0),
    { course_code: 'EDPT 201', academic_year: '2025/2026', season: 'WINTER', status: 'UNATTENDED' },
  ];
  assert.deepEqual(A.advisingReasons({ profile, records, catalogue }).reasons, ['PROBATION', 'MANY_FAILURES', 'UNATTENDED']);
  // Two fails + one passed in the makeup = only 2 failed in that season
  records[2] = rec('PHYS 101', '2025/2026', 'WINTER', 'COMPLETED', 4.0, 'FIRST_MAKEUP');
  assert.ok(!A.advisingReasons({ profile, records, catalogue }).reasons.includes('MANY_FAILURES'));
  assert.ok(A.advisingReasons({ profile: { major: null }, records: [], catalogue }).reasons.includes('UNDECLARED_MAJOR'));
});

test('Req 59: bachelor-project eligibility', () => {
  const profile = { major: 'CS' };
  const sem16 = A.curriculumFor('CS', catalogue).filter((c) => c.semester <= 6);
  const all = sem16.map((c) => rec(c.code, '2025/2026', 'WINTER', 'COMPLETED', 2.0));
  assert.equal(A.bachelorEligibility({ profile, records: all, catalogue }).eligible, true);

  const twoFailed = all.map((r, i) => (i < 2 && !['AS 102', 'SM 101', 'CPS 402', 'RPW 401'].includes(r.course_code) ? { ...r, status: 'FAILED', grade_points: 5 } : r));
  assert.equal(A.bachelorEligibility({ profile, records: twoFailed, catalogue }).eligible, true);

  const noRpw = all.filter((r) => r.course_code !== 'RPW 401');
  const res = A.bachelorEligibility({ profile, records: noRpw, catalogue });
  assert.equal(res.eligible, false);
  assert.deepEqual(res.englishMissing, ['RPW 401']);

  const neverTaken = all.filter((r) => r.course_code !== 'CSEN 602');
  assert.equal(A.bachelorEligibility({ profile, records: neverTaken, catalogue }).eligible, false);
});

test('Req 57: preference validation', () => {
  const ok = validatePreferences({
    items: [{ type: 'day_off', day: 'thursday' }, { type: 'AVOIDED_TIME', from: '08:15', to: '10:00' }, { type: 'PREFERRED_GROUP', group: 'T12' }],
    note: '  part-time job ',
  });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.value.items.map((i) => i.priority), [1, 2, 3]);
  assert.equal(ok.value.items[0].day, 'THURSDAY');
  assert.equal(ok.value.note, 'part-time job');

  assert.equal(validatePreferences({ items: [] }).ok, true, 'empty preferences are allowed');
  const bad = validatePreferences({ items: [
    { type: 'PREFERRED_DAY', day: 'SUNDAY' }, { type: 'AVOIDED_DAY', day: 'SUNDAY' },
    { type: 'AVOIDED_TIME', from: '12:00', to: '10:00' }, { type: 'PREFERRED_DAY', day: 'FRIDAY' },
  ] });
  assert.equal(bad.ok, false);
  assert.equal(bad.errors.length, 3);
});

test('Req 51-52: filters and search', () => {
  assert.deepEqual(buildProfileFilter({}, 'me-id'), { student_type: 'ADVISING' });
  assert.deepEqual(buildProfileFilter({ advisor: 'me', major: 'CS' }, 'u1').$and.slice(1), [
    { assigned_advisor_id: 'u1' }, { major: 'CS' },
  ]);
  const row = { studentId: '52-1001', fullName: 'Omar Khaled', email: 'omar.khaled@student.guc.edu.eg' };
  assert.ok(matchesSearch(row, '52-10'));
  assert.ok(!matchesSearch(row, '1001'), 'ID search matches from the start');
  assert.ok(matchesSearch(row, 'khaled'));
  assert.ok(matchesSearch(row, 'OMAR.K'));
  assert.ok(!matchesSearch(row, '.*'), 'regex characters are escaped');
});

test('seed: terms go back in time and probation students end with GPA >= 3.70', () => {
  assert.deepEqual(termOf(5, 5), { academic_year: '2026/2027', season: 'WINTER' });
  assert.deepEqual(termOf(4, 5), { academic_year: '2025/2026', season: 'SPRING' });
  assert.deepEqual(termOf(3, 5), { academic_year: '2025/2026', season: 'WINTER' });
  const profile = { _id: 'p', guc_student_id: '54-1006', major: 'CS', current_semester: 7, academic_standing: 'Probation' };
  const records = generateRecords(profile, catalogue, 'PROBATION');
  const { gpa, reasons } = A.advisingReasons({ profile, records, catalogue });
  assert.ok(gpa >= 3.7, `GPA was ${gpa}`);
  assert.ok(reasons.includes('PROBATION'));
  assert.ok(A.mandatoryCandidates({ records, catalogue }).length >= 1);
});
