// End-to-end API tests for Person 7's graduation plans (Req 103, 106).
// The plan terms are "the next Winter, Spring and Summer" after today, so the tests pick terms by season.
const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { createApp } = require('../app');
const GraduationPlan = require('../models/GraduationPlan');
const ExitExamRequest = require('../models/ExitExamRequest');
const rules = require('../services/graduationRules');
const { createSessions } = require('./helpers/session');
const { seedGraduationWorld } = require('./helpers/graduationFixtures');

const secret = 'graduation-plan-test-secret-32-chars-min';
const app = createApp({ secret, sendResetEmail: async () => {} });
const { signIn, auth } = createSessions(secret);
const BASE = '/api/graduation-plans';
const u = {};
let mongo;

const TERMS = rules.nextPlanTerms(rules.termFromDate(new Date()));
const T = Object.fromEntries(TERMS.map((t) => [t.season, t.key])); // T.WINTER, T.SPRING, T.SUMMER

const get = (user, path) => request(app).get(BASE + path).set(user ? auth(user) : {});
const post = (user, path, body) => request(app).post(BASE + path).set(auth(user)).send(body);
// Karim Clean (51-1003, probation): remaining CSEN 801 (Spring), 802 (Winter/Spring), 901 (Summer); CSEN 702 in progress.
const CLEAN_COMPLETE = () => ({ 'CSEN 801': T.SPRING, 'CSEN 802': T.SPRING, 'CSEN 901': T.SUMMER });

test.before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Promise.all([GraduationPlan.init(), ExitExamRequest.init()]);
  await seedGraduationWorld({ signIn, u });
});
test.after(async () => { await mongoose.disconnect(); await mongo.stop(); });

test('Req 103: only Advisors build plans, only for advising students', async () => {
  assert.strictEqual((await get(null, '/student/51-1003')).status, 401);
  for (const who of [u.coord, u.admin, u.clean]) assert.strictEqual((await get(who, '/student/51-1003')).status, 403);
  assert.strictEqual((await get(u.advisor, '/student/51-1004')).status, 404, 'a normal student');
  assert.strictEqual((await post(u.coord, '/student/51-1003', { assignments: {} })).status, 403);
});

test('Req 103: the planning page lists the remaining courses, the next three terms and each term\'s limit', async () => {
  const res = await get(u.advisor, '/student/51-1003');
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(res.body.remaining.map((c) => c.courseCode), ['CSEN 801', 'CSEN 802', 'CSEN 901']);
  assert.deepStrictEqual(res.body.validation.terms.map((t) => t.key), TERMS.map((t) => t.key));
  // Probation, semester 9 -> 24 * 0.75 = 18 in every term.
  assert.deepStrictEqual(res.body.validation.terms.map((t) => t.limit), [18, 18, 18]);
  assert.strictEqual(res.body.plan, null);
  assert.strictEqual(res.body.student.studentId, '51-1003');

  const single = await get(u.advisor, '/student/51-1001');
  assert.ok(single.body.remaining.find((c) => c.courseCode === 'CSEN 701').reason === 'FAILED');
  assert.deepStrictEqual(single.body.validation.terms.map((t) => t.limit), TERMS.map((t) => (t.season === 'SUMMER' ? 24 : 24)));
});

test('Req 103: preview checks seasons, prerequisite order and limits without saving anything', async () => {
  const ok = await post(u.advisor, '/student/51-1003/preview', { assignments: CLEAN_COMPLETE() });
  assert.strictEqual(ok.status, 200);
  assert.deepStrictEqual(ok.body.validation.issues, []);
  assert.strictEqual(ok.body.validation.canSubmit, true);

  const bad = await post(u.advisor, '/student/51-1003/preview', { assignments: { 'CSEN 801': T.WINTER, 'CSEN 901': T.SPRING } });
  const types = bad.body.validation.issues.map((i) => `${i.type}:${i.courseCode}`);
  assert.ok(types.includes('SEASON:CSEN 801'));
  assert.ok(types.includes('SEASON:CSEN 901'));
  assert.ok(types.includes('UNASSIGNED:CSEN 802'));

  // Sara Single: CSEN 801 needs CSEN 702 (Winter) in an earlier term.
  const prereq = await post(u.advisor, '/student/51-1001/preview', { assignments: { 'CSEN 801': T.SPRING } });
  assert.match(prereq.body.validation.issues.find((i) => i.type === 'PREREQUISITE').message, /needs CSEN 702/);

  assert.strictEqual((await post(u.advisor, '/student/51-1003/preview', { assignments: { 'MATH 101': T.WINTER } })).status, 400, 'a passed course');
  assert.strictEqual((await post(u.advisor, '/student/51-1003/preview', { assignments: { 'CSEN 801': 'WINTER 1999/2000' } })).status, 400, 'not a plan term');
  assert.strictEqual(await GraduationPlan.countDocuments(), 0);
});

test('Req 103 + 106: an unfinished plan is saved as a private draft', async () => {
  const res = await post(u.advisor, '/student/51-1003', { assignments: { 'CSEN 801': T.SPRING } });
  assert.strictEqual(res.status, 201);
  const plan = res.body.plan;
  assert.strictEqual(plan.status, 'DRAFT');
  assert.strictEqual(plan.statusLabel, 'Draft');
  assert.deepStrictEqual(plan.assignments, { 'CSEN 801': T.SPRING });
  assert.deepStrictEqual(plan.validation.unassigned, ['CSEN 802', 'CSEN 901']);
  assert.strictEqual(plan.advisor.fullName, 'Amr Hassan');

  const stored = await GraduationPlan.findById(plan.id).lean();
  assert.strictEqual(stored.is_locked, false);
  assert.deepStrictEqual(stored.terms.map((t) => t.key), TERMS.map((t) => t.key));
  assert.deepStrictEqual(stored.history.map((h) => h.action), ['CREATED']);

  // The planning page now opens the Advisor's draft.
  const again = await get(u.advisor, '/student/51-1003');
  assert.strictEqual(again.body.plan.id, plan.id);
  // A second plan by the same Advisor for the same student is refused.
  assert.strictEqual((await post(u.advisor, '/student/51-1003', { assignments: {} })).status, 409);
});

test('Req 106: a draft is visible only to the Advisor who created it', async () => {
  const plan = await GraduationPlan.findOne({ advisor_id: u.advisor._id }).lean();
  assert.strictEqual((await get(u.advisor, `/${plan._id}`)).status, 200);
  assert.strictEqual((await get(u.advisor2, `/${plan._id}`)).status, 404, 'another Advisor');
  assert.strictEqual((await get(u.coord, `/${plan._id}`)).status, 403, 'the Coordinator');
  assert.strictEqual((await get(u.clean, `/${plan._id}`)).status, 403, 'the student');

  const otherView = await get(u.advisor2, '/student/51-1003');
  assert.strictEqual(otherView.body.plan, null, 'another Advisor does not see the draft on the planning page');
  assert.strictEqual(otherView.body.otherPlan, null, 'drafts are not even mentioned');

  const mine = await get(u.advisor, '/mine');
  assert.strictEqual(mine.body.plans.length, 1);
  assert.strictEqual(mine.body.plans[0].student.studentId, '51-1003');
  assert.strictEqual(mine.body.plans[0].assignedCourses, 1);
  assert.deepStrictEqual((await get(u.advisor2, '/mine')).body.plans, []);
  assert.strictEqual((await get(u.advisor, '/mine?status=SUBMITTED')).body.plans.length, 0);
  assert.strictEqual((await get(u.advisor, '/mine?status=NOPE')).status, 400);
});

test('Req 103: an approved exit exam lets the plan leave the failed course unassigned', async () => {
  const exam = await ExitExamRequest.create({ request_number: 'EX-TEST-1', student_id: u.single._id, course_code: 'CSEN 701',
    reason_type: 'NOT_OFFERED', explanation: 'Not offered before graduation.', requested_by: u.advisor._id, status: 'APPROVED' });
  const res = await get(u.advisor, '/student/51-1001');
  assert.strictEqual(res.body.exitExam.status, 'APPROVED');
  assert.ok(!res.body.validation.unassigned.includes('CSEN 701'));
  await ExitExamRequest.deleteOne({ _id: exam._id });
});

// ------------------------------------------------------------------------------------------ Req 104, 105, 107
const Notification = require('../models/Notification');
const put = (user, path, body) => request(app).put(BASE + path).set(auth(user)).send(body);
const del = (user, path) => request(app).delete(BASE + path).set(auth(user));
const cleanPlanId = async () => (await GraduationPlan.findOne({ student_id: u.clean._id, advisor_id: u.advisor._id }).lean())._id;

test('Req 104: the creating Advisor updates their draft; nobody else can', async () => {
  const id = await cleanPlanId();
  const res = await put(u.advisor, `/${id}`, { assignments: { 'CSEN 801': T.SPRING, 'CSEN 802': T.SPRING } });
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(res.body.plan.assignments, { 'CSEN 801': T.SPRING, 'CSEN 802': T.SPRING });
  assert.deepStrictEqual(res.body.plan.history.map((h) => h.action), ['CREATED', 'UPDATED']);
  assert.strictEqual((await put(u.advisor2, `/${id}`, { assignments: {} })).status, 404);
  assert.strictEqual((await put(u.coord, `/${id}`, { assignments: {} })).status, 403);
  assert.strictEqual((await put(u.advisor, `/${id}`, { assignments: { 'MATH 101': T.SPRING } })).status, 400);
  assert.strictEqual((await put(u.advisor, '/no-such-plan', { assignments: {} })).status, 404);
});

test('Req 107: an unfinished or invalid plan cannot be submitted', async () => {
  const id = await cleanPlanId();
  const unfinished = await post(u.advisor, `/${id}/submit`, {});
  assert.strictEqual(unfinished.status, 422);
  assert.match(unfinished.body.message, /CSEN 901 is not assigned/);
  assert.deepStrictEqual(unfinished.body.validation.unassigned, ['CSEN 901']);

  const wrongSeason = await post(u.advisor, `/${id}/submit`, { assignments: { ...CLEAN_COMPLETE(), 'CSEN 901': T.WINTER } });
  assert.strictEqual(wrongSeason.status, 422);
  assert.strictEqual((await GraduationPlan.findById(id).lean()).status, 'DRAFT');
});

test('Req 107: a finished plan is submitted, becomes read-only and the Coordinators are notified', async () => {
  const id = await cleanPlanId();
  const res = await post(u.advisor, `/${id}/submit`, { assignments: CLEAN_COMPLETE() });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.plan.status, 'SUBMITTED');
  assert.ok(res.body.plan.submittedAt);
  assert.deepStrictEqual(res.body.plan.assignments, CLEAN_COMPLETE(), 'the latest changes were saved with the submission');
  const stored = await GraduationPlan.findById(id).lean();
  assert.strictEqual(stored.is_locked, true);
  assert.strictEqual(await Notification.countDocuments({ message: /graduation plan for Karim Clean \(51-1003\) was submitted/ }), 2);

  // Req 104 / 105: a submitted plan cannot be updated, deleted or submitted again.
  const upd = await put(u.advisor, `/${id}`, { assignments: {} });
  assert.strictEqual(upd.status, 409);
  assert.match(upd.body.message, /cannot be updated/);
  const rm = await del(u.advisor, `/${id}`);
  assert.strictEqual(rm.status, 409);
  assert.match(rm.body.message, /cannot be deleted/);
  assert.strictEqual((await post(u.advisor, `/${id}/submit`, {})).status, 409);
});

test('Req 107: only one plan per student can be submitted at a time', async () => {
  const draft = await post(u.advisor2, '/student/51-1003', { assignments: CLEAN_COMPLETE() });
  assert.strictEqual(draft.status, 201);
  const ctx = await get(u.advisor2, '/student/51-1003');
  assert.strictEqual(ctx.body.otherPlan.status, 'SUBMITTED');
  assert.strictEqual(ctx.body.otherPlan.advisorName, 'Amr Hassan');
  const res = await post(u.advisor2, `/${draft.body.plan.id}/submit`, {});
  assert.strictEqual(res.status, 409);
  assert.match(res.body.message, /already submitted or accepted/);
});

test('Req 105: the creating Advisor deletes their draft', async () => {
  const draft = await GraduationPlan.findOne({ advisor_id: u.advisor2._id, student_id: u.clean._id }).lean();
  assert.strictEqual((await del(u.advisor, `/${draft._id}`)).status, 404, 'another Advisor\'s draft');
  const res = await del(u.advisor2, `/${draft._id}`);
  assert.strictEqual(res.status, 200);
  assert.strictEqual(await GraduationPlan.countDocuments({ _id: draft._id }), 0);
  assert.strictEqual((await del(u.advisor2, `/${draft._id}`)).status, 404);
});

test('Req 107: with an approved exit exam the failed course may stay unassigned; a pending one blocks submission', async () => {
  // Sara Single (51-1001) has exactly one failed course, CSEN 701.
  const exam = await ExitExamRequest.create({ request_number: 'EX-TEST-2', student_id: u.single._id, course_code: 'CSEN 701',
    reason_type: 'NOT_OFFERED', explanation: 'Not offered before graduation.', requested_by: u.advisor._id, status: 'PENDING' });
  const draft = await post(u.advisor, '/student/51-1001', { assignments: {} });
  const id = draft.body.plan.id;
  const pending = await post(u.advisor, `/${id}/submit`, {});
  assert.strictEqual(pending.status, 422);
  assert.ok(pending.body.validation.unassigned.includes('CSEN 701'));
  assert.match(pending.body.validation.issues.find((i) => i.courseCode === 'CSEN 701').message, /still pending/);

  await ExitExamRequest.updateOne({ _id: exam._id }, { status: 'APPROVED' });
  const approved = await post(u.advisor, `/student/51-1001/preview`, { assignments: {} });
  assert.ok(!approved.body.validation.unassigned.includes('CSEN 701'), 'the approved exam replaces CSEN 701');
  assert.strictEqual(approved.body.validation.exitExamCourse, 'CSEN 701');
});
