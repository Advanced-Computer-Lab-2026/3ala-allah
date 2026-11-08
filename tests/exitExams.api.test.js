// End-to-end API tests for Person 7's exit-exam requests (Req 108).
const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { createApp } = require('../app');
const ExitExamRequest = require('../models/ExitExamRequest');
const Notification = require('../models/Notification');
const { createSessions } = require('./helpers/session');
const { seedGraduationWorld } = require('./helpers/graduationFixtures');

const secret = 'exit-exam-test-secret-32-characters-min';
const app = createApp({ secret, sendResetEmail: async () => {} });
const { signIn, auth } = createSessions(secret);
const BASE = '/api/exit-exams';
const u = {};
let mongo;

const get = (user, path) => request(app).get(BASE + path).set(user ? auth(user) : {});
const post = (user, path, body) => request(app).post(BASE + path).set(auth(user)).send(body);
const ask = (user, student, body = {}) => post(user, `/student/${student}`, {
  courseCode: 'CSEN 701', reasonType: 'NOT_OFFERED', explanation: 'CSEN 701 is only offered in Winter and the student graduates in Summer.', ...body,
});

test.before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await ExitExamRequest.init();
  await seedGraduationWorld({ signIn, u });
});
test.after(async () => { await mongoose.disconnect(); await mongo.stop(); });

test('Req 108: a login and the Advisor or Coordinator role are required', async () => {
  assert.strictEqual((await get(null, '/student/51-1001')).status, 401);
  assert.strictEqual((await get(u.single, '/student/51-1001')).status, 403);
  assert.strictEqual((await get(u.admin, '/student/51-1001')).status, 403);
  assert.strictEqual((await ask(u.coord, '51-1001')).status, 403, 'only an Advisor may request');
  assert.strictEqual((await get(u.advisor, '/student/51-1004')).status, 404, 'normal students are not advising students');
});

test('Req 108: eligibility shows the single failed course and the reasons to choose from', async () => {
  const res = await get(u.advisor, '/student/51-1001');
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.eligible, true);
  assert.strictEqual(res.body.failedCourse.courseCode, 'CSEN 701');
  assert.deepStrictEqual(res.body.reasonTypes.map((r) => r.value), ['NOT_OFFERED', 'NO_VALID_PLACEMENT', 'OTHER']);
  assert.deepStrictEqual(res.body.requests, []);
});

test('Req 108: students with zero or two failed courses are not eligible and cannot be requested for', async () => {
  const double = await get(u.advisor, '/student/51-1002');
  assert.strictEqual(double.body.eligible, false);
  assert.match(double.body.reason, /exactly one/);
  assert.strictEqual((await ask(u.advisor, '51-1002')).status, 409);

  const clean = await get(u.advisor, '/student/51-1003');
  assert.strictEqual(clean.body.eligible, false);
  assert.match(clean.body.reason, /no remaining failed course/);
  assert.strictEqual((await ask(u.advisor, '51-1003')).status, 409);
});

test('Req 108: the request must name the failed course, a reason and an explanation', async () => {
  let res = await ask(u.advisor, '51-1001', { courseCode: 'CSEN 702' });
  assert.strictEqual(res.status, 400);
  assert.match(res.body.message, /not this student's remaining failed course/);
  res = await ask(u.advisor, '51-1001', { reasonType: 'BECAUSE' });
  assert.strictEqual(res.status, 400);
  assert.ok(res.body.errors.reasonType);
  res = await ask(u.advisor, '51-1001', { reasonType: 'OTHER', explanation: 'short' });
  assert.strictEqual(res.status, 400);
  assert.ok(res.body.errors.explanation);
  res = await ask(u.advisor, '51-1001', { reasonType: 'OTHER', explanation: undefined });
  assert.strictEqual(res.status, 400);
  assert.ok(res.body.errors.explanation);
  assert.strictEqual(await ExitExamRequest.countDocuments(), 0);
});

test('Req 108: with a listed reason the explanation is optional', async () => {
  const res = await ask(u.advisor, '51-1001', { reasonType: 'NO_VALID_PLACEMENT', explanation: undefined });
  assert.strictEqual(res.status, 201);
  assert.strictEqual(res.body.request.reasonType, 'NO_VALID_PLACEMENT');
  assert.strictEqual(res.body.request.explanation, '');
  // The next tests start without a request or its notifications.
  await ExitExamRequest.deleteMany({});
  await Notification.deleteMany({});
});

test('Req 108: a valid request is saved as Pending, the Coordinators and the student are notified', async () => {
  const res = await ask(u.advisor, '51-1001');
  assert.strictEqual(res.status, 201);
  const r = res.body.request;
  assert.match(r.requestNumber, /^EX-\d{4}-[0-9A-F]{6}$/);
  assert.strictEqual(r.status, 'PENDING');
  assert.strictEqual(r.course.code, 'CSEN 701');
  assert.strictEqual(r.course.creditHours, 4);
  assert.strictEqual(r.reasonLabel, 'Not offered in the next Winter, Spring or Summer term');
  assert.strictEqual(r.requestedBy.fullName, 'Amr Hassan');

  const stored = await ExitExamRequest.findById(r.id).lean();
  assert.strictEqual(stored.student_id, u.single._id);
  assert.strictEqual(stored.is_open, true);

  for (const coord of [u.coord, u.coord2]) {
    assert.strictEqual(await Notification.countDocuments({ user_id: coord._id, message: /needs your decision/ }), 1);
  }
  assert.strictEqual(await Notification.countDocuments({ user_id: u.single._id, message: /exit exam for CSEN 701/ }), 1);
});

test('Req 108: one open request per student, even from another Advisor or at the same moment', async () => {
  const again = await ask(u.advisor2, '51-1001');
  assert.strictEqual(again.status, 409);
  const view = await get(u.advisor2, '/student/51-1001');
  assert.strictEqual(view.body.eligible, false);
  assert.match(view.body.reason, /already pending/);
  assert.strictEqual(view.body.requests.length, 1);

  // Two submissions racing for the same student: the unique index lets only one through.
  await ExitExamRequest.deleteMany({});
  const results = await Promise.all([ask(u.advisor, '51-1001'), ask(u.advisor2, '51-1001')]);
  assert.deepStrictEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.strictEqual(await ExitExamRequest.countDocuments({ student_id: u.single._id, is_open: true }), 1);
});

test('the Advisor sees the requests they submitted, with the student; the Coordinator can view a student\'s requests', async () => {
  const mine = await get(u.advisor, '/mine');
  const theirs = await get(u.advisor2, '/mine');
  assert.strictEqual(mine.body.requests.length + theirs.body.requests.length, 1);
  const list = mine.body.requests.length ? mine.body.requests : theirs.body.requests;
  assert.strictEqual(list[0].student.studentId, '51-1001');
  assert.strictEqual(list[0].student.fullName, 'Sara Single');
  assert.strictEqual((await get(u.coord, '/mine')).status, 403);
  const coordView = await get(u.coord, '/student/51-1001');
  assert.strictEqual(coordView.status, 200);
  assert.strictEqual(coordView.body.requests.length, 1);
});
