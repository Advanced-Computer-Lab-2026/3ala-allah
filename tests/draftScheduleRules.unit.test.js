// Person 4 (Sprint 2): unit tests for the draft schedule rules (services/draftScheduleRules.js). No database.
const test = require('node:test');
const assert = require('node:assert');
const r = require('../services/draftScheduleRules');

const course = (code, extra = {}) => ({ course_code: code, course_name: code, credit_hours: 4, course_type: 'CORE',
  curriculum: [{ major: 'CS', semester: 3 }], prerequisites: [], ...extra });
const offering = (code, groups = [], extra = {}) => ({ _id: `o-${code}`, course_code: code, is_published: true, groups, ...extra });
const group = (id, type, day, start, end, extra = {}) => ({ _id: id, type, group_number: '1', day, start_time: start, end_time: end,
  room: 'C1', max_capacity: 30, assigned_count: 1, ...extra });
const base = { student: { major: 'CS', semester: 5 }, passed: new Set(['PRE 1']), inProgress: new Set(['NOW 1']),
  inDraft: new Set(['IN 1']), mandatory: new Set(['MAN 1']), remainingHours: 10 };

test('Req 73: allowance follows Req 59; probation is 25% less (rounded up) and gets no extra hours', () => {
  assert.deepStrictEqual(r.creditAllowance({ semester: 5, standing: 'Good Academic Standing' }), { allowed: 30, probation: false });
  assert.deepStrictEqual(r.creditAllowance({ semester: 5, standing: 'Probation' }), { allowed: 23, probation: true });
  assert.deepStrictEqual(r.creditAllowance({ semester: 7, standing: 'Good', advisingReasons: ['PROBATION'] }), { allowed: 21, probation: true });
  assert.deepStrictEqual(r.creditSummary({ selected: 26, allowed: 30, extra: 3 }),
    { selected: 26, allowed: 30, extra: 3, limit: 33, remaining: 7, over_limit: false, probation: false });
  const prob = r.creditSummary({ selected: 25, allowed: 23, extra: 3, probation: true });
  assert.strictEqual(prob.extra, 0);
  assert.strictEqual(prob.remaining, -2);
  assert.strictEqual(prob.over_limit, true);
});

test('Req 71: only an eligible, non-mandatory course that fits the hours can be added', () => {
  const ok = (c, o = offering(c.course_code), extra = {}) => r.ineligibleReason({ ...base, course: c, offering: o, ...extra });
  assert.strictEqual(ok(course('NEW 1')), null);
  assert.match(ok(course('IN 1')), /Already in the draft/);
  assert.match(ok(course('NEW 1'), null), /Not offered/);
  assert.match(ok(course('NEW 1'), offering('NEW 1', [], { is_published: false })), /not published/);
  assert.match(ok(course('MAN 1')), /mandatory/);
  assert.match(ok(course('PRE 1')), /Already passed/);
  assert.match(ok(course('NOW 1')), /taking it right now/);
  assert.match(ok(course('DMET 1', { curriculum: [{ major: 'DMET', semester: 3 }] })), /Not part of the CS study plan/);
  assert.match(ok(course('LATE 1', { curriculum: [{ major: 'CS', semester: 7 }] })), /semester 7 course/);
  assert.match(ok(course('NEXT 1', { prerequisites: ['PRE 1', 'PRE 2'] })), /Needs PRE 2/);
  assert.match(ok(course('BIG 1', { credit_hours: 12 })), /only 10 are left/);
  assert.match(ok(course('NEW 1'), undefined, { remainingHours: 0 }), /extra hours are needed/);
  assert.strictEqual(ok(course('BIG 1', { credit_hours: 12 }), undefined, { remainingHours: null }), null); // listing ignores hours
});

test('Req 79: required slot types come from the offering', () => {
  const o = offering('X', [group('l', 'LECTURE', 'SATURDAY', '08:15', '09:45'), group('t', 'TUTORIAL', 'SUNDAY', '08:15', '09:45')]);
  assert.deepStrictEqual(r.requiredSlotTypes(o), ['LECTURE', 'TUTORIAL']);
  assert.deepStrictEqual(r.requiredSlotTypes(null), []);
});

test('Req 79: every kind of validation issue is found', () => {
  const a = offering('A 1', [group('a-l', 'LECTURE', 'SATURDAY', '08:15', '09:45'), group('a-t', 'TUTORIAL', 'SUNDAY', '08:15', '09:45'),
    group('a-t2', 'TUTORIAL', 'SUNDAY', '10:00', '11:30')]);
  const b = offering('B 1', [group('b-l', 'LECTURE', 'SATURDAY', '09:00', '10:30', { assigned_count: 31 }), group('b-p', 'LAB', 'MONDAY', '08:15', '09:45')],
    { is_published: false });
  const issues = r.validationIssues({
    entries: [
      { offering_id: a._id, course_code: 'A 1', slot_ids: ['a-l', 'a-t', 'a-t2'] }, // two tutorials
      { offering_id: b._id, course_code: 'B 1', slot_ids: ['b-l', 'gone'] }, //       unpublished, no lab, a deleted slot, over capacity
      { offering_id: 'o-missing', course_code: 'C 1', slot_ids: [] }, //              offering deleted
    ],
    offeringsById: new Map([[a._id, a], [b._id, b]]),
    catalogue: new Map([['B 1', course('B 1', { prerequisites: ['P 9'] })]]),
    passed: new Set(),
    missingMandatory: ['M 1'],
    credits: r.creditSummary({ selected: 40, allowed: 30 }),
    preferences: [{ preference_type: 'DAY_OFF', value: 'Saturday' }, { preference_type: 'AVOIDED_DAY', value: 'Thursday' }],
  });
  const codes = issues.map((i) => i.code);
  for (const code of ['MISSING_MANDATORY', 'EXTRA_SLOT', 'UNPUBLISHED_OFFERING', 'PREREQUISITE', 'MISSING_SLOT', 'CAPACITY', 'TIMETABLE_CLASH', 'CREDIT_HOURS', 'PREFERENCE']) {
    assert.ok(codes.includes(code), `expected ${code} in ${codes.join(', ')}`);
  }
  assert.strictEqual(issues.filter((i) => i.code === 'UNPUBLISHED_OFFERING').length, 2); // B 1 unpublished + C 1 deleted
  assert.ok(issues.find((i) => i.code === 'MISSING_SLOT' && /lab/.test(i.message)));
  assert.ok(issues.find((i) => i.code === 'MISSING_SLOT' && /deleted/.test(i.message)));
  // Preferences are warnings, everything else blocks. Thursday has no class, so only Saturday is reported.
  assert.deepStrictEqual(issues.filter((i) => !i.blocking).map((i) => i.code), ['PREFERENCE']);
  assert.strictEqual(issues.filter((i) => i.code === 'PREFERENCE').length, 1);
  assert.ok(issues.every((i) => i.label));
});

test('Req 79: a complete schedule has no issues; an empty one has one', () => {
  const a = offering('A 1', [group('a-l', 'LECTURE', 'SATURDAY', '08:15', '09:45'), group('a-t', 'TUTORIAL', 'SUNDAY', '08:15', '09:45')]);
  const ok = r.validationIssues({ entries: [{ offering_id: a._id, course_code: 'A 1', slot_ids: ['a-l', 'a-t'] }],
    offeringsById: new Map([[a._id, a]]), credits: r.creditSummary({ selected: 4, allowed: 30 }) });
  assert.deepStrictEqual(ok, []);
  assert.deepStrictEqual(r.validationIssues({ credits: r.creditSummary({ selected: 0, allowed: 30 }) }).map((i) => i.code), ['EMPTY_SCHEDULE']);
});

test('Req 61/79: a mandatory course with no offering this term is a warning, not a silent "Valid"', () => {
  const a = offering('A 1', [group('a-l', 'LECTURE', 'SATURDAY', '08:15', '09:45')]);
  const issues = r.validationIssues({ entries: [{ offering_id: a._id, course_code: 'A 1', slot_ids: ['a-l'] }],
    offeringsById: new Map([[a._id, a]]), credits: r.creditSummary({ selected: 4, allowed: 30 }),
    unofferedMandatory: ['ELCT 201'], termName: 'Winter 2026/2027' });
  assert.deepStrictEqual(issues.map((i) => [i.code, i.blocking, i.course_code]), [['MANDATORY_NOT_OFFERED', false, 'ELCT 201']]);
  assert.match(issues[0].message, /ELCT 201 is a mandatory course but has no published offering in Winter 2026\/2027/);
  assert.strictEqual(issues[0].label, 'Mandatory course not offered');
  assert.strictEqual(r.readyBlocker('Draft', issues), null); // the schedule can still go to the student
});

test('Req 80: Ready for Student Review needs a draft with no blocking issue', () => {
  assert.strictEqual(r.readyBlocker('Draft', []), null);
  assert.strictEqual(r.readyBlocker('Reopened', [{ blocking: false }]), null);
  assert.match(r.readyBlocker('Draft', [{ blocking: true }, { blocking: true }]), /2 blocking validation issues/);
  assert.match(r.readyBlocker('Ready for Student Review', []), /not a draft/);
  assert.match(r.readyBlocker('Processed', []), /not a draft/);
});
