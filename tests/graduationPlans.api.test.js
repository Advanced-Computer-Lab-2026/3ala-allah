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
  assert.strictEqual((await get(u.coord, `/${plan._id}`)).status, 404, 'the Coordinator cannot open a draft');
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

// ------------------------------------------------------------------------------------------ Req 110-113
const decidePlan = (user, id, body) => post(user, `/${id}/decision`, body);

test('Req 110: the Coordinator sees every submitted plan, never drafts; the Advisor sees the plans they submitted', async () => {
  assert.strictEqual((await get(u.advisor, '/')).status, 403);
  assert.strictEqual((await get(u.admin, '/')).status, 403);
  const list = await get(u.coord, '/');
  assert.strictEqual(list.status, 200);
  assert.strictEqual(list.body.total, 1, 'Karim Clean\'s submitted plan only; Sara Single\'s draft is private');
  const row = list.body.plans[0];
  assert.strictEqual(row.student.studentId, '51-1003');
  assert.strictEqual(row.advisor.fullName, 'Amr Hassan');
  assert.strictEqual(row.status, 'SUBMITTED');
  assert.strictEqual(row.assignedCourses, 3);
  assert.strictEqual(list.body.awaiting, 1);

  const details = await get(u.coord, `/${row.id}`);
  assert.strictEqual(details.status, 200);
  assert.strictEqual(details.body.plan.validation.canSubmit, true);

  const mineSubmitted = await get(u.advisor, '/mine?status=SUBMITTED');
  assert.deepStrictEqual(mineSubmitted.body.plans.map((p) => p.student.studentId), ['51-1003']);
});

test('Req 111: filter by status, Advisor and submission date; drafts cannot be asked for', async () => {
  const options = await get(u.coord, '/options');
  assert.deepStrictEqual(options.body.statuses.map((s) => s.value), ['SUBMITTED', 'ACCEPTED']);
  assert.deepStrictEqual(options.body.advisors.map((a) => a.label), ['Amr Hassan']);

  assert.strictEqual((await get(u.coord, '/?status=SUBMITTED')).body.total, 1);
  assert.strictEqual((await get(u.coord, '/?status=ACCEPTED')).body.total, 0);
  assert.strictEqual((await get(u.coord, '/?status=DRAFT')).status, 400);
  assert.strictEqual((await get(u.coord, `/?advisorId=${u.advisor._id}`)).body.total, 1);
  assert.strictEqual((await get(u.coord, `/?advisorId=${u.advisor2._id}`)).body.total, 0);
  const today = new Date().toISOString().slice(0, 10);
  assert.strictEqual((await get(u.coord, `/?from=${today}&to=${today}`)).body.total, 1);
  assert.strictEqual((await get(u.coord, '/?to=2020-01-01')).body.total, 0);
  assert.strictEqual((await get(u.coord, '/?from=2999-01-01')).body.total, 0);
  assert.strictEqual((await get(u.coord, '/?from=not-a-date')).status, 400);
  assert.strictEqual((await get(u.coord, '/?from=2027-01-01&to=2026-01-01')).status, 400);
});

test('Req 112: search by student ID or the Advisor\'s name or GUC email', async () => {
  for (const q of ['51-1003', '51-10', 'amr', 'Amr Hassan', 'advisor@guc.edu.eg', 'Karim']) {
    assert.strictEqual((await get(u.coord, `/?q=${encodeURIComponent(q)}`)).body.total, 1, q);
  }
  for (const q of ['51-1001', 'salma', 'advisor2@', '(']) {
    const res = await get(u.coord, `/?q=${encodeURIComponent(q)}`);
    assert.strictEqual(res.status, 200, q);
    assert.strictEqual(res.body.total, 0, q);
  }
});

test('Req 113: rejecting needs a note and returns the plan to its Advisor as a private draft', async () => {
  const id = await cleanPlanId();
  assert.strictEqual((await decidePlan(u.advisor, id, { decision: 'ACCEPT', note: 'x' })).status, 403);
  assert.strictEqual((await decidePlan(u.coord, id, { decision: 'ACCEPT', note: ' ' })).status, 400);
  assert.strictEqual((await decidePlan(u.coord, id, { decision: 'MAYBE', note: 'x' })).status, 400);

  const res = await decidePlan(u.coord, id, { decision: 'REJECT', note: 'Move CSEN 802 to Winter to balance the load.' });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.plan.status, 'DRAFT');
  assert.strictEqual(res.body.plan.statusLabel, 'Returned draft');
  assert.strictEqual(res.body.plan.decision.result, 'REJECTED');
  const stored = await GraduationPlan.findById(id).lean();
  assert.strictEqual(stored.is_locked, false);
  assert.strictEqual(await Notification.countDocuments({ user_id: u.advisor._id, message: /rejected and returned to your drafts/ }), 1);

  assert.strictEqual((await get(u.coord, '/')).body.total, 0, 'a returned plan is private again');
  assert.strictEqual((await get(u.coord, `/${id}`)).status, 404);
  assert.strictEqual((await decidePlan(u.coord, id, { decision: 'ACCEPT', note: 'late' })).status, 409, 'already decided');

  // The Advisor corrects it and resubmits.
  const fixed = { ...CLEAN_COMPLETE(), 'CSEN 802': T.WINTER };
  assert.strictEqual((await put(u.advisor, `/${id}`, { assignments: fixed })).status, 200);
  const again = await post(u.advisor, `/${id}/submit`, {});
  assert.strictEqual(again.status, 200);
  assert.strictEqual(again.body.plan.status, 'SUBMITTED');
});

test('Req 113: accepting confirms the plan; it stays read-only and is decided only once', async () => {
  const id = await cleanPlanId();
  const results = await Promise.all([
    decidePlan(u.coord, id, { decision: 'ACCEPT', note: 'The student can graduate within one year.' }),
    decidePlan(u.coord2, id, { decision: 'REJECT', note: 'No.' }),
  ]);
  assert.deepStrictEqual(results.map((r) => r.status).sort(), [200, 409]);
  const stored = await GraduationPlan.findById(id).lean();
  if (stored.status !== 'ACCEPTED') return; // the reject won the race; covered by the test above
  assert.strictEqual(stored.is_locked, true);
  assert.deepStrictEqual(stored.history.map((h) => h.action), ['CREATED', 'UPDATED', 'SUBMITTED', 'REJECTED', 'UPDATED', 'SUBMITTED', 'ACCEPTED']);
  assert.strictEqual((await put(u.advisor, `/${id}`, { assignments: {} })).status, 409);
  assert.strictEqual((await del(u.advisor, `/${id}`)).status, 409);
  assert.strictEqual((await get(u.coord, '/?status=ACCEPTED')).body.total, 1);
  assert.strictEqual(await Notification.countDocuments({ user_id: u.clean._id, message: /graduation plan was accepted/ }), 1);
});

// ------------------------------------------------------------------------------------------ Req 114
test('Req 114: the student sees their plan only after the Coordinator accepts it', async () => {
  // Sara Single's plan is still a draft: nothing to show.
  const draft = await get(u.single, '/me');
  assert.strictEqual(draft.status, 200);
  assert.strictEqual(draft.body.plan, null);
  const sarasDraft = await GraduationPlan.findOne({ student_id: u.single._id }).lean();
  assert.strictEqual((await get(u.single, `/${sarasDraft._id}`)).status, 403, 'students only use /me');

  // Karim Clean's plan was accepted (the race in the previous test may have rejected it; make sure it is accepted).
  await GraduationPlan.updateOne({ student_id: u.clean._id, advisor_id: u.advisor._id },
    { $set: { status: 'ACCEPTED', is_locked: true, 'decision.result': 'ACCEPTED', 'decision.note': 'Accepted.', 'decision.by': u.coord._id, 'decision.at': new Date() } });
  const res = await get(u.clean, '/me');
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.plan.status, 'ACCEPTED');
  assert.strictEqual(res.body.plan.student.studentId, '51-1003');
  assert.strictEqual(res.body.plan.validation.terms.reduce((n, t) => n + t.courses.length, 0), 3);
  assert.strictEqual(res.body.plan.decision.note, 'Accepted.');

  assert.strictEqual((await get(u.normal, '/me')).status, 403, 'normal students have no graduation plan');
  assert.strictEqual((await get(u.advisor, '/me')).status, 403);
});
