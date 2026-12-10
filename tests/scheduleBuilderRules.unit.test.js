// Sprint 3, Feature 1: the AI Schedule Builder's rules and search (services/scheduleBuilderRules.js). No database, no AI.
const test = require('node:test');
const assert = require('node:assert');
const b = require('../services/scheduleBuilderRules');

const g = (_id, type, day, start, end, max_capacity = 10, assigned_count = 0) =>
  ({ _id, type, group_number: _id, day, start_time: start, end_time: end, room: 'R', max_capacity, assigned_count });
const course = (code, groups, extra = {}) => ({ code, credit_hours: 4, required: true, groups, keep: {}, own: new Set(), ...extra });
const picked = (result, code) => (result.placed.get(code) || []).map((x) => x._id).sort();

test('sanitizeRules keeps only valid values and lets a day off win', () => {
  const r = b.sanitizeRules({
    days_off: ['thursday', 'FRIDAY', 7], avoid_days: ['THURSDAY', 'SUNDAY'], preferred_days: ['SUNDAY', 'MONDAY'],
    avoid_slots: [1, '5', 9, 1.5], earliest_start: '8:00', latest_end: '15:00', labs_before: '12:00',
    avoid_ranges: ['10:00-11:30', { start: '13:00', end: '12:00' }], compact: 'yes',
    include_courses: ['csen401', 'CSEN 401', 'not a code'], exclude_courses: ['MATH 203'], notes: ['  with a friend '], hack: true,
  });
  assert.deepStrictEqual(r.days_off, ['THURSDAY']);
  assert.deepStrictEqual(r.avoid_days, ['SUNDAY']);
  assert.deepStrictEqual(r.preferred_days, ['MONDAY']);
  assert.deepStrictEqual(r.avoid_slots, [1, 5]);
  assert.strictEqual(r.earliest_start, null);
  assert.strictEqual(r.latest_end, '15:00');
  assert.deepStrictEqual(r.avoid_ranges, [{ start: '10:00', end: '11:30' }]);
  assert.strictEqual(r.compact, false);
  assert.deepStrictEqual(r.include_courses, ['CSEN 401']);
  assert.deepStrictEqual(r.notes, ['with a friend']);
  assert.strictEqual(r.hack, undefined);
  assert.deepStrictEqual(b.sanitizeRules(null), b.sanitizeRules({}));
});

test('preferencesToRules maps the saved Req 57 preferences', () => {
  const r = b.preferencesToRules([
    { preference_type: 'DAY_OFF', value: 'Thursday' }, { preference_type: 'AVOIDED_TIME_RANGE', value: '08:15-09:45' },
    { preference_type: 'NOTE', value: 'anything' },
  ]);
  assert.deepStrictEqual(r.days_off, ['THURSDAY']);
  assert.deepStrictEqual(r.avoid_ranges, [{ start: '08:15', end: '09:45' }]);
  assert.ok(b.hasAnyRule(r));
  assert.ok(!b.hasAnyRule(b.preferencesToRules([])));
});

test('the search respects wishes when it can, and never clashes or uses a full slot', () => {
  const courses = [
    course('CSEN 401', [g('L1', 'LECTURE', 'SUNDAY', '08:15', '09:45'), g('L2', 'LECTURE', 'MONDAY', '10:00', '11:30'),
      g('P1', 'LAB', 'THURSDAY', '10:00', '11:30'), g('P2', 'LAB', 'MONDAY', '13:30', '15:00'), g('P3', 'LAB', 'SUNDAY', '10:00', '11:30', 5, 5)]),
    course('MATH 203', [g('M1', 'LECTURE', 'MONDAY', '10:00', '11:30'), g('M2', 'LECTURE', 'TUESDAY', '10:00', '11:30')]),
  ];
  const rules = b.sanitizeRules({ days_off: ['THURSDAY'], avoid_slots: [1], labs_before: '12:00' });
  const r = b.planSchedule({ courses, rules, hoursLeft: 0 });
  assert.deepStrictEqual(picked(r, 'CSEN 401'), ['L2', 'P2']); // P3 (morning, Sunday) is full; P1 is Thursday
  assert.deepStrictEqual(picked(r, 'MATH 203'), ['M2']); //        M1 clashes with L2
  const report = b.wishReport(rules, courses, r.placed);
  assert.ok(report.find((w) => w.key === 'DAY_OFF:THURSDAY').met);
  assert.ok(report.find((w) => w.key === 'AVOID_SLOT:1').met);
  const labs = report.find((w) => w.key === 'LABS_BEFORE');
  assert.strictEqual(labs.met, false);
  assert.match(labs.reasons[0], /more important wish/); // P1 is on Thursday, P3 is full
});

test('a wish that cannot be met is reported with the reason, the course is still placed', () => {
  const courses = [course('CSEN 202', [g('L1', 'LECTURE', 'SUNDAY', '10:00', '11:30'), g('P1', 'LAB', 'THURSDAY', '08:15', '09:45')])];
  const rules = b.sanitizeRules({ days_off: ['THURSDAY'] });
  const r = b.planSchedule({ courses, rules, hoursLeft: 0 });
  assert.deepStrictEqual(picked(r, 'CSEN 202'), ['L1', 'P1']);
  const w = b.wishReport(rules, courses, r.placed).find((x) => x.key === 'DAY_OFF:THURSDAY');
  assert.strictEqual(w.met, false);
  assert.match(w.reasons[0], /CSEN 202 only has lab slots that break this/);
});

test('optional courses respect the credit limit and are skipped when they clash', () => {
  const required = course('A 101', [g('A', 'LECTURE', 'SUNDAY', '10:00', '11:30')]);
  const clash = course('B 101', [g('B', 'LECTURE', 'SUNDAY', '10:00', '11:30')], { required: false });
  const fits = course('C 101', [g('C', 'LECTURE', 'MONDAY', '10:00', '11:30')], { required: false });
  const tooBig = course('D 101', [g('D', 'LECTURE', 'TUESDAY', '10:00', '11:30')], { required: false, credit_hours: 6 });
  const r = b.planSchedule({ courses: [required, clash, fits, tooBig], rules: b.sanitizeRules({}), hoursLeft: 5 });
  assert.deepStrictEqual([...r.placed.keys()].sort(), ['A 101', 'C 101']);
  assert.match(r.skipped.get('B 101'), /clashes/);
  assert.match(r.skipped.get('D 101'), /credit hours/);
});

test('kept slots stay, and a course whose every slot is full is reported', () => {
  const kept = course('A 101', [g('A1', 'LECTURE', 'THURSDAY', '08:15', '09:45', 1, 1), g('A2', 'LECTURE', 'SUNDAY', '10:00', '11:30')],
    { keep: { LECTURE: 'A1' }, own: new Set(['A1']) });
  const full = course('B 101', [g('B1', 'LECTURE', 'MONDAY', '10:00', '11:30', 3, 3)]);
  const r = b.planSchedule({ courses: [kept, full], rules: b.sanitizeRules({ days_off: ['THURSDAY'] }), hoursLeft: 0 });
  assert.deepStrictEqual(picked(r, 'A 101'), ['A1']);
  assert.match(r.skipped.get('B 101'), /full/);
});

test('compact prefers fewer days on campus', () => {
  const courses = [
    course('A 101', [g('A1', 'LECTURE', 'SUNDAY', '10:00', '11:30'), g('A2', 'LECTURE', 'MONDAY', '10:00', '11:30')]),
    course('B 101', [g('B1', 'LECTURE', 'SUNDAY', '11:45', '13:15'), g('B2', 'LECTURE', 'TUESDAY', '11:45', '13:15')]),
  ];
  const r = b.planSchedule({ courses, rules: b.sanitizeRules({ compact: true, preferred_days: ['MONDAY', 'TUESDAY'] }), hoursLeft: 0 });
  assert.deepStrictEqual(new Set([...r.placed.values()].flat().map((x) => x.day)).size, 1);
});
