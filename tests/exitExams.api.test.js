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
  // CSEN 701 is a Winter course and the next Winter is a plan term, so "not offered" would not be true for it.
  courseCode: 'CSEN 701', reasonType: 'NO_VALID_PLACEMENT', explanation: 'No term left within the credit-hour limit before graduation.', ...body,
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

test('Req 108: "not offered" is refused for a course that one of the next terms offers', async () => {
  const res = await ask(u.advisor, '51-1001', { reasonType: 'NOT_OFFERED' });
  assert.strictEqual(res.status, 400);
  assert.match(res.body.message, /CSEN 701 is offered in Winter \d{4}\/\d{4}, so "not offered" does not apply/);
  assert.ok(res.body.errors.reasonType);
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
  assert.strictEqual(r.reasonLabel, 'No valid placement remains (prerequisites or credit-hour limit)');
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

// ------------------------------------------------------------------------------------------ Req 109
const decide = (user, id, body) => post(user, `/${id}/decision`, body);
const openRequest = async () => (await ExitExamRequest.findOne({ student_id: u.single._id, is_open: true }).lean())._id;

test('Req 109: only the Coordinator lists and decides; the list can be searched and filtered by status', async () => {
  assert.strictEqual((await get(u.advisor, '/')).status, 403);
  assert.strictEqual((await get(u.admin, '/')).status, 403);
  const all = await get(u.coord, '/');
  assert.strictEqual(all.status, 200);
  assert.strictEqual(all.body.total, 1);
  assert.strictEqual(all.body.pending, 1);
  assert.strictEqual(all.body.requests[0].student.studentId, '51-1001');
  for (const q of ['51-1001', 'sara', 'CSEN 701', 'EX-']) assert.strictEqual((await get(u.coord, `/?q=${encodeURIComponent(q)}`)).body.total, 1, q);
  assert.strictEqual((await get(u.coord, '/?q=nobody')).body.total, 0);
  assert.strictEqual((await get(u.coord, '/?q=(')).status, 200, 'search text is escaped');
  assert.strictEqual((await get(u.coord, '/?status=APPROVED')).body.total, 0);
  assert.strictEqual((await get(u.coord, '/?status=pending')).body.total, 1);
  assert.strictEqual((await get(u.coord, '/?status=MAYBE')).status, 400);
  assert.strictEqual((await decide(u.advisor, await openRequest(), { decision: 'APPROVE', note: 'ok' })).status, 403);
});

test('Req 109: a decision needs approve/reject and a response note', async () => {
  const id = await openRequest();
  assert.strictEqual((await decide(u.coord, id, { decision: 'MAYBE', note: 'x' })).status, 400);
  const noNote = await decide(u.coord, id, { decision: 'APPROVE', note: '  ' });
  assert.strictEqual(noNote.status, 400);
  assert.ok(noNote.body.errors.note);
  assert.strictEqual((await decide(u.coord, 'missing-id', { decision: 'APPROVE', note: 'fine' })).status, 404);
  assert.strictEqual((await ExitExamRequest.findById(id).lean()).status, 'PENDING');
});

test('Req 109: rejecting closes the request, notifies the Advisor and student, and a new request becomes possible', async () => {
  const id = await openRequest();
  const res = await decide(u.coord, id, { decision: 'REJECT', note: 'CSEN 701 is offered in Winter 2027; place it there.' });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.request.status, 'REJECTED');
  assert.strictEqual(res.body.request.coordinatorNote, 'CSEN 701 is offered in Winter 2027; place it there.');
  assert.strictEqual(res.body.request.decidedBy.fullName, 'Rania Lotfy');
  assert.deepStrictEqual(res.body.request.history.map((h) => h.status), ['PENDING', 'REJECTED']);
  const stored = await ExitExamRequest.findById(id).lean();
  assert.strictEqual(stored.is_open, false);
  assert.strictEqual(await Notification.countDocuments({ message: /was rejected/ }), 2);

  assert.strictEqual((await decide(u.coord2, id, { decision: 'APPROVE', note: 'changed my mind' })).status, 409, 'cannot be decided twice');
  const view = await get(u.advisor, '/student/51-1001');
  assert.strictEqual(view.body.eligible, true, 'after a rejection the Advisor may ask again');
});

test('Req 109: approving keeps the request open (the plan may use it); two Coordinators deciding at once -> one wins', async () => {
  const created = await ask(u.advisor, '51-1001', { reasonType: 'NO_VALID_PLACEMENT', explanation: 'No term left within the credit-hour limit.' });
  assert.strictEqual(created.status, 201);
  const id = created.body.request.id;
  const results = await Promise.all([
    decide(u.coord, id, { decision: 'APPROVE', note: 'Approved: schedule the exit exam.' }),
    decide(u.coord2, id, { decision: 'REJECT', note: 'Rejected.' }),
  ]);
  assert.deepStrictEqual(results.map((r) => r.status).sort(), [200, 409]);
  const stored = await ExitExamRequest.findById(id).lean();
  assert.strictEqual(stored.history.length, 2);
  if (stored.status === 'APPROVED') {
    assert.strictEqual(stored.is_open, true);
    assert.strictEqual((await ask(u.advisor, '51-1001')).status, 409, 'an approved request still blocks a second one');
  }
});

test('the requesting Advisor can open their request; another Advisor cannot', async () => {
  const r = await ExitExamRequest.findOne({ requested_by: u.advisor._id }).lean();
  assert.strictEqual((await get(u.advisor, `/${r._id}`)).status, 200);
  assert.strictEqual((await get(u.advisor2, `/${r._id}`)).status, 403);
  assert.strictEqual((await get(u.coord, `/${r._id}`)).status, 200);
});

// ------------------------------------------------------------------------------------------ Req 115
test('Req 115: the student sees the status and Coordinator response of requests submitted for them', async () => {
  const res = await get(u.single, '/me');
  assert.strictEqual(res.status, 200);
  assert.ok(res.body.requests.length >= 2, 'the rejected and the later request');
  // (the earlier approve/reject race may have added a second rejected request, so pick this one by its note)
  const rejected = res.body.requests.find((r) => r.status === 'REJECTED' && r.coordinatorNote.startsWith('CSEN 701 is offered'));
  assert.ok(rejected);
  assert.strictEqual(rejected.coordinatorNote, 'CSEN 701 is offered in Winter 2027; place it there.');
  assert.strictEqual(rejected.decidedBy.fullName, 'Rania Lotfy');
  assert.strictEqual(rejected.course.code, 'CSEN 701');

  const none = await get(u.clean, '/me');
  assert.deepStrictEqual(none.body.requests, [], 'another student sees only their own (none)');
  assert.strictEqual((await get(u.normal, '/me')).status, 403);
  assert.strictEqual((await get(u.advisor, '/me')).status, 403);
});
