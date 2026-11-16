// End-to-end API tests for Req 43 (the Advisor / Coordinator list of advising-student slot-change requests)
// Req 44 (searching it by student ID, student name or course code) and Req 45 (filtering it by status,
// Advisor, course and submission date) and Req 46 (opening one request from the results).
const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { createApp } = require('../app');
const User = require('../models/User');
const AcademicTerm = require('../models/AcademicTerm');
const StudentProfile = require('../models/StudentProfile');
const SlotChangeRequest = require('../models/SlotChangeRequest');
const { createSessions } = require('./helpers/session');

const secret = 'slot-change-test-secret-32-characters-min';
const app = createApp({ secret, sendResetEmail: async () => {} });
const { signIn, auth } = createSessions(secret);
const BASE = '/api/slot-change-requests';
const u = {};
let mongo;

const get = (user, path = '') => request(app).get(BASE + path).set(user ? auth(user) : {});
const numbers = (res) => res.body.requests.map((r) => r.requestNumber);

async function make(key, name, role, profile) {
  const user = await User.create({ full_name: name, guc_email: `${key}@${role === 'STUDENT' ? 'student.' : ''}guc.edu.eg`, password_hash: 'x', role });
  if (profile) await StudentProfile.create({ _id: user._id, major: 'CS', current_semester: 3, academic_standing: 'Good Academic Standing', ...profile });
  await signIn(user);
  u[key] = user;
}

const DAY = 24 * 60 * 60 * 1000;
const slot = (group_number, day) => ({ group_number, day, start_time: '08:15', end_time: '09:45', room: 'C6.01' });
const row = (n, student, status, daysAgo, extra = {}) => ({
  _id: `req-${n}`, request_number: `SC-2026-${n}`, student_id: student._id, offering_id: 'off-1', course_code: 'CSEN 301', course_name: 'Data Structures',
  component_type: 'TUTORIAL', current_slot_id: 'slot-1', current_slot: slot('T1', 'SUNDAY'), preference_note: '', status,
  created_at: new Date(Date.now() - daysAgo * DAY), updated_at: new Date(), ...extra,
});

test.before(async () => {
  mongo = await MongoMemoryServer.create();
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
  // Raw inserts so each request keeps its own submission date.
  await SlotChangeRequest.collection.insertMany([
    row('A1', u.ali, 'APPROVED', 1, { term_id: 'term-1', replacement_slot_id: 'slot-2', replacement_slot: slot('T2', 'MONDAY'), response_note: 'Moved to T2.', decided_by: u.advisorA._id, decided_at: new Date() }),
    row('A2', u.ali, 'PENDING', 5, { preference_note: 'Sunday or Monday please.' }),
    row('A3', u.ali, 'PENDING', 2),
    row('H1', u.hana, 'WITHDRAWN', 3),
    row('H2', u.hana, 'REJECTED', 4),
    row('O1', u.omar, 'PENDING', 6, { course_code: 'MATH 301', course_name: 'Mathematics III' }),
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
  assert.strictEqual(res.body.requests.find((r) => r.requestNumber === 'SC-2026-O1').advisor, null, 'a student without an Advisor is still listed');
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
  assert.strictEqual(r.requestNumber, 'SC-2026-A1');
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
  assert.strictEqual(pending.term, null);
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

test('Req 43: a reassigned student\'s requests move to the new Advisor', async () => {
  await StudentProfile.updateOne({ _id: u.hana._id }, { assigned_advisor_id: u.advisorC._id });
  assert.deepStrictEqual(numbers(await get(u.advisorB)), []);
  assert.deepStrictEqual(numbers(await get(u.advisorC)), ['SC-2026-H1', 'SC-2026-H2']);
});
