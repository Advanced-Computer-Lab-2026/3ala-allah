// Sprint 3, Feature 5: the pure rules of a one-time conflict request.
const test = require('node:test');
const assert = require('node:assert');
const {
  parseDay, weekdayOf, sameWeekDate, checkSessionDate, alternativeGroups, readEvidence, MAX_EVIDENCE_BYTES,
} = require('../services/conflictRules');

const term = { teaching_start: '2027-02-06T00:00:00Z', teaching_end: '2027-05-27T00:00:00Z' };
const lab = { slot_id: 'mine', type: 'LAB', group_number: 'P1', day: 'MONDAY', start_time: '10:00', end_time: '11:30' };

test('dates are strict YYYY-MM-DD calendar dates', () => {
  assert.ok(parseDay('2027-03-15'));
  for (const bad of ['2027-02-30', '15/03/2027', '2027-3-15', '', null, 20270315]) assert.equal(parseDay(bad), null);
});

test('weekdays follow the calendar (2027-03-13 is a Saturday)', () => {
  assert.equal(weekdayOf('2027-03-13'), 'SATURDAY');
  assert.equal(weekdayOf('2027-03-15'), 'MONDAY');
  assert.equal(weekdayOf('2027-03-19'), 'FRIDAY');
});

test('the same teaching week runs Saturday to Thursday', () => {
  // Monday 15 March 2027 is in the week of Saturday 13 March.
  assert.equal(sameWeekDate('2027-03-15', 'SATURDAY'), '2027-03-13');
  assert.equal(sameWeekDate('2027-03-15', 'THURSDAY'), '2027-03-18');
  assert.equal(sameWeekDate('2027-03-13', 'SATURDAY'), '2027-03-13');
});

test('the session date must be on the class day, in the teaching period and not in the past', () => {
  const today = '2027-03-01';
  assert.equal(checkSessionDate('2027-03-15', lab, term, today), null);
  assert.match(checkSessionDate('2027-03-16', lab, term, today), /Mondays/);
  assert.match(checkSessionDate('2027-02-22', lab, term, today), /already passed/);
  assert.match(checkSessionDate('2027-06-07', lab, term, today), /teaching period/);
  assert.match(checkSessionDate('not a date', lab, term, today), /valid date/);
});

test('alternatives: same course and class type, not my group, no clash with my other classes, same week', () => {
  const offering = { groups: [
    { _id: 'mine', type: 'LAB', group_number: 'P1', day: 'MONDAY', start_time: '10:00', end_time: '11:30', room: 'L1', max_capacity: 20, assigned_count: 20 },
    { _id: 'p2', type: 'LAB', group_number: 'P2', day: 'TUESDAY', start_time: '08:15', end_time: '09:45', room: 'L2', max_capacity: 20, assigned_count: 5 },
    { _id: 'p3', type: 'LAB', group_number: 'P3', day: 'WEDNESDAY', start_time: '13:45', end_time: '15:15', room: 'L3', max_capacity: 20, assigned_count: 20 },
    { _id: 'p4', type: 'LAB', group_number: 'P4', day: 'SATURDAY', start_time: '08:15', end_time: '09:45', room: 'L4', max_capacity: 20, assigned_count: 0 },
    { _id: 't1', type: 'TUTORIAL', group_number: 'T1', day: 'SUNDAY', start_time: '08:15', end_time: '09:45', room: 'T', max_capacity: 20, assigned_count: 0 },
    // Same day and time as the missed lab: the same conflict would stop the student going.
    { _id: 'p5', type: 'LAB', group_number: 'P5', day: 'MONDAY', start_time: '10:00', end_time: '11:30', room: 'L5', max_capacity: 20, assigned_count: 0 },
  ] };
  const mySlots = [lab, { slot_id: 'other', day: 'WEDNESDAY', start_time: '14:00', end_time: '15:30' }]; // clashes with P3
  const list = alternativeGroups({ offering, slot: lab, date: '2027-03-15', mySlots, today: '2027-03-14' });
  // P2 fits (Tuesday 16 March). P3 clashes, P4 was on Saturday 13 March (already past), T1 is another class type,
  // P5 is at the same time as the missed lab.
  assert.deepEqual(list.map((a) => [a.group_number, a.date, a.seats_left]), [['P2', '2027-03-16', 15]]);
});

test('proof files: only real PDF, PNG or JPG files up to 2 MB', () => {
  const pdf = Buffer.from('%PDF-1.4 test');
  const ok = readEvidence({ file_name: 'quiz "2".pdf', mime_type: 'application/pdf', data_base64: pdf.toString('base64') });
  assert.equal(ok.file.size_bytes, pdf.length);
  assert.equal(ok.file.file_name, 'quiz _2_.pdf');

  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  assert.ok(readEvidence({ file_name: 'a.png', mime_type: 'image/png', data_base64: png.toString('base64') }).file);

  assert.match(readEvidence(null).error, /Attach proof/);
  assert.match(readEvidence({ mime_type: 'text/plain', data_base64: 'aGk=' }).error, /PDF, PNG or JPG/);
  assert.match(readEvidence({ mime_type: 'image/png', data_base64: pdf.toString('base64') }).error, /does not look like/);
  const big = Buffer.alloc(MAX_EVIDENCE_BYTES + 1, 0); big.write('%PDF');
  assert.match(readEvidence({ mime_type: 'application/pdf', data_base64: big.toString('base64') }).error, /2 MB/);
});
