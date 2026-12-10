// Sprint 3, Feature 2: the AI Study Coach's weak-spot rules (services/studyCoachRules.js). No database, no AI.
const test = require('node:test');
const assert = require('node:assert');
const r = require('../services/studyCoachRules');

const rec = (course_code, status, grade = null, sitting = 'REGULAR') => ({ course_code, status, grade, sitting, semester_taken: 'WINTER', academic_year: '2025-2026' });

test('areas ignore the lab/theory letter of the code', () => {
  assert.strictEqual(r.areaOf('PHYSt 301'), 'PHYS');
  assert.strictEqual(r.areaOf('CSEN 501'), 'CSEN');
  assert.strictEqual(r.areaLabel('MATH'), 'Mathematics');
});

test('events: failed, unattended, makeup pass and low grades; good results and current courses are ignored', () => {
  const events = r.eventsOf([
    rec('MATH 103', 'FAILED', 'F'), rec('MATH 103', 'COMPLETED', 'C', 'FIRST_MAKEUP'), rec('MATH 203', 'UNATTENDED'),
    rec('PHYS 101', 'COMPLETED', 'D+'), rec('CSEN 102', 'COMPLETED', 'A'), rec('CSEN 202', 'COMPLETED', 'C-'), rec('MATH 301', 'IN_PROGRESS'),
  ]);
  assert.deepStrictEqual(events.map((e) => [e.course_code, e.kind]), [
    ['MATH 103', 'FAILED'], ['MATH 103', 'MAKEUP_PASS'], ['MATH 203', 'UNATTENDED'], ['PHYS 101', 'LOW_GRADE']]);
  assert.strictEqual(events[3].text, 'got D+ in PHYS 101');
});

test('an area is weak from a failure, not from one low grade', () => {
  const areas = r.weakAreas([
    rec('MATH 103', 'FAILED', 'F'), rec('MATH 103', 'COMPLETED', 'C', 'FIRST_MAKEUP'), rec('MATH 203', 'UNATTENDED'),
    rec('ELCT 201', 'FAILED', 'F'), rec('PHYS 101', 'COMPLETED', 'D'), rec('PHYS 202', 'COMPLETED', 'D+'),
  ]);
  assert.deepStrictEqual(areas.map((a) => [a.area, a.score, a.level]), [['MATH', 7, 'HIGH'], ['ELCT', 3, 'MEDIUM']]);
  const twoLows = r.weakAreas([rec('PHYS 101', 'COMPLETED', 'D'), rec('PHYS 202', 'COMPLETED', 'D+'), rec('PHYS 301', 'COMPLETED', 'D')]);
  assert.deepStrictEqual(twoLows.map((a) => a.area), ['PHYS'], 'three low grades in one area add up');
});

test('risky courses: same weak area, or a failed prerequisite in another area', () => {
  const records = [rec('ELCT 201', 'FAILED', 'F'), rec('MATH 103', 'COMPLETED', 'D', 'FIRST_MAKEUP')];
  const areas = r.weakAreas(records);
  const catalogue = new Map([
    ['ELCT 301', { course_code: 'ELCT 301', course_name: 'Electronics', prerequisites: [] }],
    ['COMM 401', { course_code: 'COMM 401', course_name: 'Signals', prerequisites: ['MATH 103'] }],
    ['CSEN 501', { course_code: 'CSEN 501', course_name: 'Databases', prerequisites: [] }],
  ]);
  const risky = r.riskyCourses({ currentCodes: ['CSEN 501', 'ELCT 301', 'COMM 401'], areas, catalogue, records });
  assert.deepStrictEqual(risky.map((x) => [x.course_code, x.level, x.via_prerequisite]), [['COMM 401', 'HIGH', true], ['ELCT 301', 'MEDIUM', false]]);
  assert.strictEqual(risky[1].warning, 'You failed ELCT 201, and you\'re taking ELCT 301 now.');
  assert.match(risky[0].warning, /passed MATH 103 only at a makeup exam/);
});

test('the built-in plan and a cleaned AI plan have the same shape; an unusable AI plan is rejected', () => {
  const risk = { course_code: 'ELCT 301', area: 'ELCT', area_label: 'Electronics', evidence: [{ course_code: 'ELCT 201' }] };
  const built = r.builtInPlan(risk);
  assert.ok(built.weekly_routine.length >= 3 && built.review_topics[0] === 'What went wrong in ELCT 201');
  const clean = r.sanitizePlan({ summary: ' Go! ', likely_reasons: ['a'], weekly_routine: [{ task: 'one' }, 'two', { task: '' }], review_topics: ['x'], resources: [], extra: 1 });
  assert.deepStrictEqual(clean, { summary: 'Go!', likely_reasons: ['a'], weekly_routine: [{ task: 'one' }, { task: 'two' }], review_topics: ['x'], resources: [] });
  assert.strictEqual(r.sanitizePlan({ weekly_routine: [{ task: 'only one' }], review_topics: ['x'] }), null);
  assert.strictEqual(r.sanitizePlan('nope'), null);
});

test('study weeks start on Saturday, and adherence counts the weeks since the plan was made', () => {
  assert.strictEqual(r.weekKey(new Date('2026-12-05T10:00:00Z')), '2026-12-05'); // Saturday
  assert.strictEqual(r.weekKey(new Date('2026-12-10T10:00:00Z')), '2026-12-05'); // Thursday
  assert.strictEqual(r.weekKey(new Date('2026-12-11T10:00:00Z')), '2026-12-05'); // Friday
  const plan = { created_at: '2026-11-22T09:00:00Z', plan: { weekly_routine: [{}, {}, {}, {}] },
    progress: [{ week: '2026-11-21', done: [0, 1, 2, 3] }, { week: '2026-11-28', done: [0] }, { week: '2026-12-05', done: [1, 2, 2] }] };
  const a = r.adherence(plan, new Date('2026-12-09T12:00:00Z'));
  assert.deepStrictEqual(a.history.map((h) => [h.week, h.done]), [['2026-12-05', 2], ['2026-11-28', 1], ['2026-11-21', 4]]);
  assert.strictEqual(a.percent, 58);
  assert.strictEqual(a.on_track, true);
});
