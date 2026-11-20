// End-to-end API tests for Req 43 (the Advisor / Coordinator list of advising-student slot-change requests)
// Req 44 (searching it by student ID, student name or course code) and Req 45 (filtering it by status,
// Advisor, course and submission date) Req 46 (opening one request from the results)
// Req 47 (comparing the current slot with the alternatives, their remaining seats and timetable clashes)
// and Req 48 (approving with a replacement slot, or rejecting, atomically). A replica set is used because
// approvals run in a transaction.
const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

const { createApp } = require('../app');
const User = require('../models/User');
const AcademicTerm = require('../models/AcademicTerm');
const AdvisingSchedule = require('../models/AdvisingSchedule');
const CourseOffering = require('../models/CourseOffering');
const Notification = require('../models/Notification');
const StudentProfile = require('../models/StudentProfile');
const ScheduleRequest = require('../models/ScheduleRequest');
const { createSessions } = require('./helpers/session');

const secret = 'slot-change-test-secret-32-characters-min';
const app = createApp({ secret, sendResetEmail: async () => {} });
const { signIn, auth } = createSessions(secret);
const BASE = '/api/slot-change-requests';
const u = {};
let mongo;

const get = (user, path = '') => request(app).get(BASE + path).set(user ? auth(user) : {});
// Short names for the listed requests: id req-A1 is written SC-2026-A1 in the expectations below.
const numbers = (res) => res.body.requests.map((r) => r.id.replace('req-', 'SC-2026-'));

async function make(key, name, role, profile) {
  const user = await User.create({ full_name: name, guc_email: `${key}@${role === 'STUDENT' ? 'student.' : ''}guc.edu.eg`, password_hash: 'x', role });
  if (profile) await StudentProfile.create({ _id: user._id, major: 'CS', current_semester: 3, academic_standing: 'Good Academic Standing', ...profile });
  await signIn(user);
  u[key] = user;
}

const DAY = 24 * 60 * 60 * 1000;
// The rows are what a student's submission stores (Req 40): a ScheduleRequest of kind SLOT_CHANGE whose
// current_slot is the schedule page's slot view.
const slot = (group_number, day, slot_id = 'slot-1', course = ['CSEN 301', 'Data Structures']) =>
  ({ slot_id, offering_id: 'off-1', course_code: course[0], course_name: course[1], type: 'TUTORIAL', type_label: 'Tutorial', group_number, day, start_time: '08:15', end_time: '09:45', room: 'C6.01' });
const STORED = { PENDING: 'Pending', APPROVED: 'Approved', REJECTED: 'Rejected', WITHDRAWN: 'Withdrawn' };
const row = (n, student, status, daysAgo, extra = {}) => ({
  _id: `req-${n}`, kind: 'SLOT_CHANGE', student_id: student._id, term_id: 'term-1', offering_id: 'off-1', course_code: 'CSEN 301',
  component_type: 'TUTORIAL', current_slot: slot('T1', 'SUNDAY'), preference: '', status: STORED[status],
  created_at: new Date(Date.now() - daysAgo * DAY), updated_at: new Date(), ...extra,
});

test.before(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri());
  await make('coord', 'Rania Lotfy', 'COORDINATOR');
  await make('admin', 'Ahmed Saeed', 'ADMIN');
  await make('advisorA', 'Amr Hassan', 'ADVISOR');
  await make('advisorB', 'Salma Fathy', 'ADVISOR');
  await make('advisorC', 'Karim Nabil', 'ADVISOR');
  await make('ali', 'Ali Tarek', 'STUDENT', { guc_student_id: '53-1004', student_type: 'ADVISING', assigned_advisor_id: u.advisorA._id });
  await make('hana', 'Hana Mostafa', 'STUDENT', { guc_student_id: '53-1003', student_type: 'ADVISING', assigned_advisor_id: u.advisorB._id });
  await make('omar', 'Omar Khaled', 'STUDENT', { guc_student_id: '52-1001', student_type: 'ADVISING', assigned_advisor_id: null });
  await make('normal', 'Laila Mahmoud', 'STUDENT', { guc_student_id: '56-2001', student_type: 'NORMAL' });
  await AcademicTerm.collection.insertOne({ _id: 'term-1', name: 'Winter 2026/2027', academic_year: '2026/2027', season: 'WINTER' });
  // Req 47: CSEN 301 has one lecture and five tutorial groups; MATH 301 has a lecture on Tuesday 10:00.
  const group = (_id, type, group_number, day, start_time, end_time, max_capacity, assigned_count, room = 'C6.01') =>
    ({ _id, type, group_number, day, start_time, end_time, room, max_capacity, assigned_count });
  await CourseOffering.collection.insertMany([
    { _id: 'off-1', term_id: 'term-1', course_code: 'CSEN 301', course_name: 'Data Structures', groups: [
      group('lec-1', 'LECTURE', '1', 'SATURDAY', '08:15', '09:45', 120, 60, 'H1'),
      group('slot-4', 'TUTORIAL', 'T4', 'WEDNESDAY', '10:00', '11:30', 30, 25),
      group('slot-1', 'TUTORIAL', 'T1', 'SUNDAY', '08:15', '09:45', 30, 10),
      group('slot-2', 'TUTORIAL', 'T2', 'MONDAY', '08:15', '09:45', 30, 30),
      group('slot-3', 'TUTORIAL', 'T3', 'TUESDAY', '10:30', '12:00', 30, 29),
      group('slot-5', 'TUTORIAL', 'T5', 'SUNDAY', '08:15', '09:45', 30, 0, 'C6.02'),
      group('slot-6', 'TUTORIAL', 'T6', 'SATURDAY', '09:00', '10:30', 30, 30),
    ] },
    { _id: 'off-2', term_id: 'term-1', course_code: 'MATH 301', course_name: 'Mathematics III', groups: [
      group('m-1', 'LECTURE', '1', 'TUESDAY', '10:00', '11:30', 120, 40, 'H2'),
    ] },
  ]);
  await AdvisingSchedule.collection.insertOne({ _id: 'sched-ali', student_id: u.ali._id, term_id: 'term-1', created_at: new Date(), entries: [
    { _id: 'e1', offering_id: 'off-1', course_code: 'CSEN 301', course_name: 'Data Structures', slot_ids: ['lec-1', 'slot-1'] },
    { _id: 'e2', offering_id: 'off-2', course_code: 'MATH 301', course_name: 'Mathematics III', slot_ids: ['m-1'] },
  ] });
  // Raw inserts so each request keeps its own submission date.
  await ScheduleRequest.collection.insertMany([
    row('A1', u.ali, 'APPROVED', 1, { replacement_slot: slot('T2', 'MONDAY', 'slot-2'), response: 'Moved to T2.', decided_by: u.advisorA._id, decided_at: new Date() }),
    row('A2', u.ali, 'PENDING', 5, { preference: 'Sunday or Monday please.' }),
    row('A3', u.ali, 'PENDING', 2),
    row('H1', u.hana, 'WITHDRAWN', 3),
    row('H2', u.hana, 'REJECTED', 4),
    row('O1', u.omar, 'PENDING', 6, { course_code: 'MATH 301', current_slot: slot('T1', 'SUNDAY', 'slot-1', ['MATH 301', 'Mathematics III']) }),
    row('N1', u.normal, 'PENDING', 0), // not an advising student: never listed
  ]);
});
test.after(async () => { await mongoose.disconnect(); await mongo.stop(); });

test('Req 43: a login and the Advisor or Coordinator role are required', async () => {
  assert.strictEqual((await get(null)).status, 401);
  assert.strictEqual((await get(u.ali)).status, 403);
  assert.strictEqual((await get(u.admin)).status, 403);
});

test('Req 43: an Advisor sees only the requests of their assigned advising students', async () => {
  const a = await get(u.advisorA);
  assert.strictEqual(a.status, 200);
  assert.strictEqual(a.body.scope, 'ASSIGNED_STUDENTS');
  assert.deepStrictEqual(numbers(a), ['SC-2026-A3', 'SC-2026-A2', 'SC-2026-A1'], 'pending first, then the newest');
  assert.deepStrictEqual(a.body.counts, { PENDING: 2, APPROVED: 1, REJECTED: 0, WITHDRAWN: 0 });

  assert.deepStrictEqual(numbers(await get(u.advisorB)), ['SC-2026-H1', 'SC-2026-H2']);

  const none = await get(u.advisorC);
  assert.strictEqual(none.status, 200);
  assert.deepStrictEqual(none.body.requests, []);
  assert.strictEqual(none.body.total, 0);
});

test('Req 43: a Coordinator sees every advising student\'s requests, and no normal student\'s', async () => {
  const res = await get(u.coord);
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.scope, 'ALL_ADVISING_STUDENTS');
  assert.deepStrictEqual(numbers(res), ['SC-2026-A3', 'SC-2026-A2', 'SC-2026-O1', 'SC-2026-A1', 'SC-2026-H1', 'SC-2026-H2']);
  assert.deepStrictEqual(res.body.counts, { PENDING: 3, APPROVED: 1, REJECTED: 1, WITHDRAWN: 1 });
  assert.strictEqual(res.body.requests.find((r) => r.id === 'req-O1').advisor, null, 'a student without an Advisor is still listed');
});

test('Req 43: each row carries the student, Advisor, course, component, current slot, note and status', async () => {
  const [, a2, , a1] = (await get(u.coord)).body.requests;
  assert.deepStrictEqual(a2.student, { id: u.ali._id, studentId: '53-1004', fullName: 'Ali Tarek', major: 'CS', currentSemester: 3 });
  assert.deepStrictEqual(a2.advisor, { id: u.advisorA._id, fullName: 'Amr Hassan', email: 'advisora@guc.edu.eg' });
  assert.deepStrictEqual(a2.course, { code: 'CSEN 301', name: 'Data Structures' });
  assert.strictEqual(a2.componentType, 'TUTORIAL');
  assert.deepStrictEqual(a2.currentSlot, { groupNumber: 'T1', day: 'SUNDAY', startTime: '08:15', endTime: '09:45', room: 'C6.01' });
  assert.strictEqual(a2.preferenceNote, 'Sunday or Monday please.');
  assert.strictEqual(a2.statusLabel, 'Pending');
  assert.strictEqual(a2.replacementSlot, null);
  assert.strictEqual(a1.statusLabel, 'Approved');
  assert.strictEqual(a1.replacementSlot.groupNumber, 'T2');
  assert.strictEqual(a1.responseNote, 'Moved to T2.');
});

test('Req 43: the list is paged', async () => {
  const res = await get(u.coord, '?limit=4&page=2');
  assert.deepStrictEqual(numbers(res), ['SC-2026-H1', 'SC-2026-H2']);
  assert.strictEqual(res.body.total, 6);
  assert.strictEqual(res.body.totalPages, 2);
});

const search = (user, q) => get(user, `?q=${encodeURIComponent(q)}`);

test('Req 44: search by student ID, with or without the dash', async () => {
  const res = await search(u.coord, '53-1003');
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(numbers(res), ['SC-2026-H1', 'SC-2026-H2']);
  assert.strictEqual(res.body.total, 2);
  assert.deepStrictEqual(res.body.counts, { PENDING: 0, APPROVED: 0, REJECTED: 1, WITHDRAWN: 1 }, 'the counts describe the matches');
  assert.deepStrictEqual(numbers(await search(u.coord, '531003')), ['SC-2026-H1', 'SC-2026-H2']);
  assert.deepStrictEqual(numbers(await search(u.coord, '52-')), ['SC-2026-O1'], 'part of an ID is enough');
});

test('Req 44: search by student name, in any letter case', async () => {
  assert.deepStrictEqual(numbers(await search(u.coord, 'ali tarek')), ['SC-2026-A3', 'SC-2026-A2', 'SC-2026-A1']);
  assert.deepStrictEqual(numbers(await search(u.coord, 'MOSTAFA')), ['SC-2026-H1', 'SC-2026-H2']);
  assert.deepStrictEqual(numbers(await search(u.coord, '  Omar  ')), ['SC-2026-O1']);
});

test('Req 44: search by course code, with or without the space', async () => {
  assert.deepStrictEqual(numbers(await search(u.coord, 'MATH 301')), ['SC-2026-O1']);
  assert.deepStrictEqual(numbers(await search(u.coord, 'math301')), ['SC-2026-O1']);
  assert.strictEqual((await search(u.coord, 'csen')).body.total, 5);
});

test('Req 44: a search never shows an Advisor another Advisor\'s students, and nothing else is searched', async () => {
  assert.deepStrictEqual(numbers(await search(u.advisorA, 'Hana')), []);
  assert.deepStrictEqual(numbers(await search(u.advisorA, 'CSEN 301')), ['SC-2026-A3', 'SC-2026-A2', 'SC-2026-A1']);
  assert.deepStrictEqual(numbers(await search(u.coord, 'Laila')), [], 'normal students stay out');
  assert.deepStrictEqual(numbers(await search(u.coord, 'Amr Hassan')), [], 'the Advisor name is not a search field');
  const none = await search(u.coord, 'nobody.*');
  assert.strictEqual(none.status, 200);
  assert.strictEqual(none.body.total, 0);
  assert.strictEqual((await search(u.coord, '   ')).body.total, 6, 'an empty search is the full list');
});

test('Req 44: search results are paged', async () => {
  const res = await get(u.coord, '?q=csen&limit=2&page=3');
  assert.deepStrictEqual(numbers(res), ['SC-2026-H2']);
  assert.strictEqual(res.body.totalPages, 3);
});

const day = (daysAgo) => {
  const d = new Date(Date.now() - daysAgo * DAY);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

test('Req 45: filter by request status; the counts still show every status', async () => {
  const res = await get(u.coord, '?status=PENDING');
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(numbers(res), ['SC-2026-A3', 'SC-2026-A2', 'SC-2026-O1']);
  assert.strictEqual(res.body.total, 3);
  assert.deepStrictEqual(res.body.counts, { PENDING: 3, APPROVED: 1, REJECTED: 1, WITHDRAWN: 1 });
  assert.deepStrictEqual(numbers(await get(u.coord, '?status=withdrawn')), ['SC-2026-H1']);
  assert.deepStrictEqual(numbers(await get(u.advisorA, '?status=REJECTED')), []);
  assert.strictEqual((await get(u.coord, '?status=DONE')).status, 400);
});

test('Req 45: filter by Advisor, including students without one', async () => {
  assert.deepStrictEqual(numbers(await get(u.coord, `?advisorId=${u.advisorB._id}`)), ['SC-2026-H1', 'SC-2026-H2']);
  assert.deepStrictEqual(numbers(await get(u.coord, '?advisorId=NONE')), ['SC-2026-O1']);
  assert.deepStrictEqual(numbers(await get(u.coord, `?advisorId=${u.advisorC._id}`)), []);
  assert.deepStrictEqual(numbers(await get(u.advisorA, `?advisorId=${u.advisorB._id}`)), [], 'an Advisor cannot filter their way into another Advisor\'s students');
});

test('Req 45: filter by course', async () => {
  assert.deepStrictEqual(numbers(await get(u.coord, '?course=MATH%20301')), ['SC-2026-O1']);
  assert.strictEqual((await get(u.coord, '?course=CSEN%20301')).body.total, 5);
  assert.deepStrictEqual(numbers(await get(u.coord, '?course=CSEN')), [], 'the course filter is an exact course code');
});

test('Req 45: filter by submission date, both days included', async () => {
  assert.deepStrictEqual(numbers(await get(u.coord, `?from=${day(3)}`)), ['SC-2026-A3', 'SC-2026-A1', 'SC-2026-H1']);
  assert.deepStrictEqual(numbers(await get(u.coord, `?to=${day(5)}`)), ['SC-2026-A2', 'SC-2026-O1']);
  assert.deepStrictEqual(numbers(await get(u.coord, `?from=${day(4)}&to=${day(3)}`)), ['SC-2026-H1', 'SC-2026-H2']);
  assert.deepStrictEqual(numbers(await get(u.coord, `?from=${day(4)}&to=${day(4)}`)), ['SC-2026-H2'], 'a single day');
  assert.strictEqual((await get(u.coord, '?from=yesterday')).status, 400);
  assert.strictEqual((await get(u.coord, '?to=2026-13-45')).status, 400);
  assert.strictEqual((await get(u.coord, `?from=${day(1)}&to=${day(4)}`)).status, 400, 'from after to');
});

test('Req 45: filters combine with each other and with the search', async () => {
  const res = await get(u.coord, `?status=PENDING&advisorId=${u.advisorA._id}&course=CSEN%20301&from=${day(3)}&q=ali`);
  assert.deepStrictEqual(numbers(res), ['SC-2026-A3']);
  assert.deepStrictEqual(res.body.counts, { PENDING: 1, APPROVED: 1, REJECTED: 0, WITHDRAWN: 0 });
  assert.deepStrictEqual(numbers(await get(u.coord, '?status=PENDING&q=hana')), []);
});

test('Req 45: the response lists the Advisors and courses to filter by', async () => {
  const coord = (await get(u.coord, '?status=REJECTED')).body.filterOptions;
  assert.deepStrictEqual(coord.statuses.map((o) => o.value), ['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN']);
  assert.deepStrictEqual(coord.advisors.map((o) => o.label), ['Amr Hassan', 'Salma Fathy', 'Not assigned'], 'not narrowed by the current filter');
  assert.deepStrictEqual(coord.courses, [{ value: 'CSEN 301', label: 'CSEN 301 · Data Structures' }, { value: 'MATH 301', label: 'MATH 301 · Mathematics III' }]);
  const advisor = (await get(u.advisorA)).body.filterOptions;
  assert.deepStrictEqual(advisor.advisors.map((o) => o.label), ['Amr Hassan']);
  assert.deepStrictEqual(advisor.courses.map((o) => o.value), ['CSEN 301']);
});

test('Req 46: a request picked from search or filter results opens with its full details', async () => {
  const [picked] = (await get(u.coord, '?status=APPROVED&q=ali')).body.requests;
  const res = await get(u.coord, `/${picked.id}`);
  assert.strictEqual(res.status, 200);
  const r = res.body.request;
  assert.strictEqual(r.requestNumber, 'SC-REQ-A1', 'a short reference made from the id');
  assert.strictEqual(r.statusLabel, 'Approved');
  assert.deepStrictEqual(r.student, { id: u.ali._id, studentId: '53-1004', fullName: 'Ali Tarek', major: 'CS', currentSemester: 3,
    email: 'ali@student.guc.edu.eg', academicStanding: 'Good Academic Standing', workflowStatus: null });
  assert.strictEqual(r.advisor.fullName, 'Amr Hassan');
  assert.deepStrictEqual(r.course, { code: 'CSEN 301', name: 'Data Structures' });
  assert.strictEqual(r.componentLabel, 'Tutorial');
  assert.deepStrictEqual(r.term, { id: 'term-1', name: 'Winter 2026/2027' });
  assert.strictEqual(r.currentSlot.groupNumber, 'T1');
  assert.strictEqual(r.replacementSlot.groupNumber, 'T2');
  assert.strictEqual(r.responseNote, 'Moved to T2.');
  assert.deepStrictEqual(r.decidedBy, { id: u.advisorA._id, fullName: 'Amr Hassan', role: 'ADVISOR' });
  assert.ok(r.decidedAt);

  const pending = (await get(u.advisorA, '/req-A2')).body.request;
  assert.strictEqual(pending.preferenceNote, 'Sunday or Monday please.');
  assert.strictEqual(pending.decidedBy, null);
  assert.strictEqual(pending.replacementSlot, null);
  assert.strictEqual(pending.term.name, 'Winter 2026/2027');
});

test('Req 46: only requests the viewer may list can be opened', async () => {
  assert.strictEqual((await get(null, '/req-A1')).status, 401);
  assert.strictEqual((await get(u.ali, '/req-A1')).status, 403);
  assert.strictEqual((await get(u.admin, '/req-A1')).status, 403);
  assert.strictEqual((await get(u.advisorA, '/req-A1')).status, 200);
  assert.strictEqual((await get(u.advisorB, '/req-A1')).status, 403, 'another Advisor\'s student');
  assert.strictEqual((await get(u.advisorA, '/req-O1')).status, 403, 'a student without an Advisor');
  assert.strictEqual((await get(u.coord, '/req-O1')).status, 200);
  assert.strictEqual((await get(u.coord, '/req-N1')).status, 404, 'a normal student\'s row is not an advising request');
  assert.strictEqual((await get(u.coord, '/no-such-request')).status, 404);
});

test('Req 47: the current slot is compared with every other slot of the same component', async () => {
  const res = await get(u.advisorA, '/req-A2/alternatives');
  assert.strictEqual(res.status, 200);
  const c = res.body;
  assert.deepStrictEqual(c.course, { code: 'CSEN 301', name: 'Data Structures' });
  assert.strictEqual(c.componentLabel, 'Tutorial');
  assert.strictEqual(c.hasSchedule, true);
  assert.strictEqual(c.currentSlot.slotId, 'slot-1');
  assert.strictEqual(c.currentSlot.groupNumber, 'T1');
  assert.strictEqual(c.currentSlot.remainingSeats, 20);
  assert.deepStrictEqual(c.currentSlot.clashes, []);
  assert.deepStrictEqual(c.alternatives.map((a) => a.groupNumber), ['T6', 'T5', 'T2', 'T3', 'T4'], 'in timetable order, without the current slot or the lecture');
});

test('Req 47: each alternative shows its remaining seats and the lessons it clashes with', async () => {
  const { alternatives, availableCount } = (await get(u.coord, '/req-A2/alternatives')).body;
  const by = Object.fromEntries(alternatives.map((a) => [a.groupNumber, a]));

  assert.deepStrictEqual([by.T4.maxCapacity, by.T4.assignedCount, by.T4.remainingSeats, by.T4.isFull], [30, 25, 5, false]);
  assert.deepStrictEqual(by.T4.clashes, []);
  assert.strictEqual(by.T4.available, true);

  assert.deepStrictEqual([by.T2.remainingSeats, by.T2.isFull, by.T2.available], [0, true, false], 'full');
  assert.deepStrictEqual(by.T2.clashes, []);

  assert.strictEqual(by.T3.remainingSeats, 1);
  assert.deepStrictEqual(by.T3.clashes, [{ courseCode: 'MATH 301', courseName: 'Mathematics III', componentType: 'LECTURE', componentLabel: 'Lecture',
    groupNumber: '1', day: 'TUESDAY', startTime: '10:00', endTime: '11:30', room: 'H2' }], 'a partial overlap with another course');
  assert.strictEqual(by.T3.available, false);

  assert.deepStrictEqual(by.T5.clashes, [], 'the slot being given up is not a clash');
  assert.strictEqual(by.T5.available, true);

  assert.deepStrictEqual(by.T6.clashes.map((x) => `${x.courseCode} ${x.componentLabel}`), ['CSEN 301 Lecture'], 'the same course\'s lecture counts');
  assert.deepStrictEqual([by.T6.isFull, by.T6.available], [true, false]);
  assert.strictEqual(availableCount, 2);
});

test('Req 47: seats are read live, and a student without a stored schedule still gets the seats', async () => {
  await CourseOffering.updateOne({ _id: 'off-1', 'groups._id': 'slot-4' }, { $set: { 'groups.$.assigned_count': 30 } });
  const full = (await get(u.coord, '/req-A2/alternatives')).body.alternatives.find((a) => a.groupNumber === 'T4');
  assert.deepStrictEqual([full.remainingSeats, full.available], [0, false]);
  await CourseOffering.updateOne({ _id: 'off-1', 'groups._id': 'slot-4' }, { $set: { 'groups.$.assigned_count': 25 } });

  const hana = (await get(u.coord, '/req-H2/alternatives')).body;
  assert.strictEqual(hana.hasSchedule, false);
  assert.strictEqual(hana.currentSlot.slotId, 'slot-1', 'falls back to the slot named in the request');
  assert.strictEqual(hana.alternatives.length, 5);
  assert.ok(hana.alternatives.every((a) => a.clashes.length === 0));
});

test('Req 47: the comparison follows the same access rules as the request', async () => {
  assert.strictEqual((await get(null, '/req-A2/alternatives')).status, 401);
  assert.strictEqual((await get(u.ali, '/req-A2/alternatives')).status, 403);
  assert.strictEqual((await get(u.advisorB, '/req-A2/alternatives')).status, 403);
  assert.strictEqual((await get(u.coord, '/no-such-request/alternatives')).status, 404);
  assert.strictEqual((await get(u.coord, '/req-O1/alternatives')).status, 200);
  await ScheduleRequest.collection.updateOne({ _id: 'req-O1' }, { $set: { offering_id: 'gone' } });
  assert.strictEqual((await get(u.coord, '/req-O1/alternatives')).status, 404, 'the offering was deleted');
  await ScheduleRequest.collection.updateOne({ _id: 'req-O1' }, { $set: { offering_id: 'off-1' } });
});

test('Req 43: a reassigned student\'s requests move to the new Advisor', async () => {
  await StudentProfile.updateOne({ _id: u.hana._id }, { assigned_advisor_id: u.advisorC._id });
  assert.deepStrictEqual(numbers(await get(u.advisorB)), []);
  assert.deepStrictEqual(numbers(await get(u.advisorC)), ['SC-2026-H1', 'SC-2026-H2']);
});

// ---------------------------------------------------------------------------------------------- Req 48
const decide = (user, id, body) => request(app).post(`${BASE}/${id}/decision`).set(user ? auth(user) : {}).send(body);
const seatsOf = async (offeringId) => Object.fromEntries((await CourseOffering.findById(offeringId).lean()).groups.map((g) => [g._id, g.assigned_count]));
const slotsOf = async (scheduleId, offeringId) => (await AdvisingSchedule.findById(scheduleId).lean()).entries.find((e) => e.offering_id === offeringId).slot_ids;
const underReview = (user, status = 'Ready for Student Review') =>
  StudentProfile.updateOne({ _id: user._id }, { workflow_status: status, pending_request_types: ['SLOT_CHANGE'] });

test('Req 48: the decision is validated and follows the request\'s access rules', async () => {
  assert.strictEqual((await decide(null, 'req-A2', { decision: 'REJECT' })).status, 401);
  assert.strictEqual((await decide(u.ali, 'req-A2', { decision: 'REJECT' })).status, 403);
  assert.strictEqual((await decide(u.admin, 'req-A2', { decision: 'REJECT' })).status, 403);
  assert.strictEqual((await decide(u.advisorB, 'req-A2', { decision: 'REJECT' })).status, 403, 'another Advisor\'s student');
  assert.strictEqual((await decide(u.coord, 'no-such-request', { decision: 'REJECT' })).status, 404);
  assert.strictEqual((await decide(u.advisorA, 'req-A2', { decision: 'MAYBE' })).status, 400);
  assert.strictEqual((await decide(u.advisorA, 'req-A2', { decision: 'APPROVE' })).status, 400, 'approval needs the replacement slot');
  assert.strictEqual((await decide(u.advisorA, 'req-A2', { decision: 'REJECT', note: 'x'.repeat(1001) })).status, 400);
  assert.strictEqual((await decide(u.coord, 'req-H1', { decision: 'REJECT' })).status, 409, 'a withdrawn request cannot be decided');
  assert.strictEqual((await ScheduleRequest.findById('req-A2').lean()).status, 'Pending');
});

test('Req 48: approval is refused, and nothing changes, when the replacement fails revalidation', async () => {
  const before = { seats: await seatsOf('off-1'), slots: await slotsOf('sched-ali', 'off-1') };
  const approve = (replacementSlotId, user = u.advisorA, id = 'req-A2') => decide(user, id, { decision: 'APPROVE', replacementSlotId });

  const early = await approve('slot-4');
  assert.strictEqual(early.status, 409, 'the schedule is not with the student for review');
  assert.match(early.body.message, /no longer with the student/);
  await underReview(u.ali, 'Change Request Pending');

  assert.strictEqual((await approve('lec-1')).status, 400, 'a lecture is not an alternative tutorial');
  assert.strictEqual((await approve('slot-1')).status, 400, 'the current slot is not a replacement');
  assert.strictEqual((await approve('m-1')).status, 400, 'a slot of another course');
  const full = await approve('slot-2');
  assert.strictEqual(full.status, 409);
  assert.match(full.body.message, /no seats left/);
  const clash = await approve('slot-3');
  assert.strictEqual(clash.status, 409);
  assert.match(clash.body.message, /clashes with the student's MATH 301 lecture/);
  await underReview(u.omar);
  assert.strictEqual((await approve('slot-4', u.coord, 'req-O1')).status, 409, 'the student has no stored schedule');

  assert.deepStrictEqual({ seats: await seatsOf('off-1'), slots: await slotsOf('sched-ali', 'off-1') }, before);
  assert.strictEqual((await ScheduleRequest.findById('req-A2').lean()).status, 'Pending');
});

test('Req 48: reject with a response note; the schedule and seats stay as they are', async () => {
  const before = await seatsOf('off-1');
  const res = await decide(u.advisorA, 'req-A3', { decision: 'REJECT', note: '  The other groups clash with your lecture.  ' });
  assert.strictEqual(res.status, 200);
  const r = res.body.request;
  assert.strictEqual(r.status, 'REJECTED');
  assert.strictEqual(r.responseNote, 'The other groups clash with your lecture.');
  assert.strictEqual(r.replacementSlot, null);
  assert.deepStrictEqual(r.decidedBy, { id: u.advisorA._id, fullName: 'Amr Hassan', role: 'ADVISOR' });
  assert.strictEqual(res.body.pendingForStudent, 1);
  assert.deepStrictEqual(await seatsOf('off-1'), before);
  assert.deepStrictEqual(await slotsOf('sched-ali', 'off-1'), ['lec-1', 'slot-1']);

  const profile = await StudentProfile.findById(u.ali._id).lean();
  assert.strictEqual(profile.workflow_status, 'Change Request Pending', 'another request is still pending');
  assert.deepStrictEqual(profile.pending_request_types, ['SLOT_CHANGE']);
  assert.match((await Notification.findOne({ user_id: u.ali._id }).sort({ created_at: -1 }).lean()).message, /SC-REQ-A3 .* was rejected\. Note: The other groups clash/);
  assert.strictEqual((await decide(u.advisorA, 'req-A3', { decision: 'REJECT' })).status, 409, 'already rejected');
});

test('Req 48: approve moves the student to the chosen slot and updates both capacities together', async () => {
  const res = await decide(u.coord, 'req-A2', { decision: 'APPROVE', replacementSlotId: 'slot-4' });
  assert.strictEqual(res.status, 200);
  const r = res.body.request;
  assert.strictEqual(r.status, 'APPROVED');
  assert.strictEqual(r.responseNote, null, 'the note is optional');
  assert.deepStrictEqual(r.replacementSlot, { groupNumber: 'T4', day: 'WEDNESDAY', startTime: '10:00', endTime: '11:30', room: 'C6.01' });
  assert.strictEqual(r.currentSlot.groupNumber, 'T1', 'the request still records the slot it was about');
  assert.strictEqual(r.decidedBy.role, 'COORDINATOR');
  assert.strictEqual(res.body.pendingForStudent, 0);

  assert.deepStrictEqual(await slotsOf('sched-ali', 'off-1'), ['lec-1', 'slot-4']);
  const seats = await seatsOf('off-1');
  assert.deepStrictEqual([seats['slot-1'], seats['slot-4']], [9, 26]);
  assert.deepStrictEqual([seats['lec-1'], seats['slot-2'], seats['slot-3']], [60, 30, 29], 'no other slot changes');

  const profile = await StudentProfile.findById(u.ali._id).lean();
  assert.strictEqual(profile.workflow_status, 'Ready for Student Review', 'back with the student, not moved forward');
  assert.deepStrictEqual(profile.pending_request_types, []);
  assert.match((await Notification.findOne({ user_id: u.ali._id }).sort({ created_at: -1 }).lean()).message, /SC-REQ-A2 was approved: your CSEN 301 tutorial is now group T4 \(Wednesday 10:00-11:30\)/);

  assert.strictEqual((await decide(u.coord, 'req-A2', { decision: 'APPROVE', replacementSlotId: 'slot-5' })).status, 409, 'already approved');
  assert.strictEqual((await get(u.coord, '/req-A2/alternatives')).body.currentSlot.slotId, 'slot-4');
});

test('Req 48: two approvals for the last seat cannot both succeed', async () => {
  const group = (_id, group_number, max_capacity, assigned_count) =>
    ({ _id, type: 'LAB', group_number, day: 'THURSDAY', start_time: _id === 'lab-b' ? '10:00' : '08:15', end_time: _id === 'lab-b' ? '11:30' : '09:45', room: 'C3.L1', max_capacity, assigned_count });
  await CourseOffering.collection.insertOne({ _id: 'off-3', term_id: 'term-1', course_code: 'CSEN 401', course_name: 'Computer Programming Lab',
    groups: [group('lab-a', 'P1', 25, 2), group('lab-b', 'P2', 25, 24)] });
  for (const [key, name, id] of [['r1', 'Race One', '54-3001'], ['r2', 'Race Two', '54-3002']]) {
    await make(key, name, 'STUDENT', { guc_student_id: id, student_type: 'ADVISING', assigned_advisor_id: u.advisorA._id, workflow_status: 'Ready for Student Review' });
    await AdvisingSchedule.collection.insertOne({ _id: `sched-${key}`, student_id: u[key]._id, term_id: 'term-1', created_at: new Date(),
      entries: [{ _id: `e-${key}`, offering_id: 'off-3', course_code: 'CSEN 401', course_name: 'Computer Programming Lab', slot_ids: ['lab-a'] }] });
    await ScheduleRequest.collection.insertOne(row(key.toUpperCase(), u[key], 'PENDING', 0, { offering_id: 'off-3', course_code: 'CSEN 401', component_type: 'LAB',
      current_slot: slot('P1', 'THURSDAY', 'lab-a', ['CSEN 401', 'Computer Programming Lab']) }));
  }

  const results = await Promise.all([
    decide(u.advisorA, 'req-R1', { decision: 'APPROVE', replacementSlotId: 'lab-b' }),
    decide(u.coord, 'req-R2', { decision: 'APPROVE', replacementSlotId: 'lab-b' }),
  ]);
  assert.deepStrictEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.match(results.find((r) => r.status === 409).body.message, /no seats left/);

  assert.deepStrictEqual(await seatsOf('off-3'), { 'lab-a': 1, 'lab-b': 25 }, 'exactly one seat moved');
  const moved = [await slotsOf('sched-r1', 'off-3'), await slotsOf('sched-r2', 'off-3')].map((s) => s[0]).sort();
  assert.deepStrictEqual(moved, ['lab-a', 'lab-b']);
  const statuses = (await ScheduleRequest.find({ _id: { $in: ['req-R1', 'req-R2'] } }).lean()).map((r) => r.status).sort();
  assert.deepStrictEqual(statuses, ['Approved', 'Pending'], 'the loser stays pending for another choice');
});
