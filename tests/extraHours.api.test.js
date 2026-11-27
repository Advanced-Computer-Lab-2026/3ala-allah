// Person 8 (Sprint 2): end-to-end API tests for Req 83-88, 90-93, 95, 96 (extra-hours requests and payment flow).
const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { createApp } = require('../app');
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const AcademicTerm = require('../models/AcademicTerm');
const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const AcademicRecord = require('../models/AcademicRecord');
const AdvisingSchedule = require('../models/AdvisingSchedule');
const GraduationPlan = require('../models/GraduationPlan');
const Notification = require('../models/Notification');
const Wallet = require('../models/Wallet');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const FinancialRecord = require('../models/ExtraHoursFinancialRecord');
const { recordWorkflowAction } = require('../services/workflowStatus');
const { creditWallet } = require('../services/walletService');
const { createSessions } = require('./helpers/session');

const secret = 'extra-hours-test-secret-32-chars-min';
const app = createApp({ secret, sendResetEmail: async () => {} });
const { signIn, auth } = createSessions(secret);
const API = '/api/extra-hours';
const get = (u, path, query) => request(app).get(API + path).query(query ?? {}).set(u ? auth(u) : {});
const post = (u, path, body) => request(app).post(API + path).set(auth(u)).send(body ?? {});

let mongo;
const u = {};
let spring;
const day = (n) => new Date(Date.now() + n * 864e5);

async function makeUser(key, name, role, profile) {
  const user = await User.create({ full_name: name, guc_email: `${key}@guc.edu.eg`, password_hash: 'x', role });
  if (profile) await StudentProfile.create({ _id: user._id, major: 'CS', current_semester: 5, academic_standing: 'Good Academic Standing', assigned_advisor_id: u.adv?._id, ...profile });
  await signIn(user);
  u[key] = user;
}
const course = (code, hours, extra = {}) => ({ course_code: code, course_name: `${code} name`, credit_hours: hours, course_type: 'ELECTIVE', offering_season: 'BOTH', prerequisites: [], ...extra });

test.before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Promise.all([ExtraHoursRequest.init(), FinancialRecord.init(), Wallet.init()]);

  await AcademicTerm.create([
    { academic_year: '2026/2027', season: 'WINTER', name: 'Winter 2026/2027', term_start: day(-60), term_end: day(30), teaching_start: day(-50), teaching_end: day(20), advising_deadline: day(-20), swap_deadline: day(-40) },
    { academic_year: '2026/2027', season: 'SPRING', name: 'Spring 2026/2027', term_start: day(40), term_end: day(160), teaching_start: day(50), teaching_end: day(150), advising_deadline: day(60), swap_deadline: day(55) },
  ]);
  spring = await AcademicTerm.findOne({ season: 'SPRING' }).lean();

  const courses = await Course.create([
    course('EXT 101', 2), course('EXT 102', 3), course('EXT 103', 2, { prerequisites: ['EXT 101'] }), course('EXT 104', 4), course('EXT 105', 1),
    course('EXT 106', 2), course('EXT 107', 3),
    course('EXT 109', 2, { curriculum: [{ major: 'DMET', semester: 5 }], majors: ['DMET'] }), // DMET only; the students are CS
  ]);
  // EXT 103 is NOT published; the others are (Req 27: only published offerings can be scheduled).
  for (const c of courses.filter((x) => x.course_code !== 'EXT 103')) {
    await CourseOffering.create({ term_id: spring._id, academic_year: '2026/2027', season: 'SPRING', course_id: c._id, course_code: c.course_code, course_name: c.course_name, is_published: true });
  }

  await makeUser('coord', 'Rania Coordinator', 'COORDINATOR');
  await makeUser('coord2', 'Karim Coordinator', 'COORDINATOR');
  await makeUser('admin', 'Ahmed Admin', 'ADMIN');
  await makeUser('adv', 'Dr. Amr', 'ADVISOR');
  await makeUser('adv2', 'Dr. Salma', 'ADVISOR');
  await makeUser('dina', 'Dina Adel', 'STUDENT', { guc_student_id: '53-1001', student_type: 'ADVISING' });
  await makeUser('omar', 'Omar Nabil', 'STUDENT', { guc_student_id: '54-2002', student_type: 'ADVISING' });
  await makeUser('prob', 'Hana Probation', 'STUDENT', { guc_student_id: '55-3003', student_type: 'ADVISING', academic_standing: 'Probation' });
  await makeUser('grad', 'Gamal Graduating', 'STUDENT', { guc_student_id: '56-4004', student_type: 'ADVISING' });
  await makeUser('full', 'Fady Full', 'STUDENT', { guc_student_id: '57-5005', student_type: 'ADVISING', current_semester: 3 }); // allowance 34
  await makeUser('nora', 'Nora Normal', 'STUDENT', { guc_student_id: '58-6006', student_type: 'NORMAL' });

  // Dina: has passed EXT 101 and failed EXT 102 once (so EXT 102 is a REPEATED course for her).
  await AcademicRecord.create([
    { student_id: u.dina._id, course_code: 'EXT 101', grade: 'B', status: 'COMPLETED', semester_taken: 'WINTER', academic_year: '2025-2026' },
    { student_id: u.dina._id, course_code: 'EXT 102', grade: 'F', status: 'FAILED', semester_taken: 'WINTER', academic_year: '2025-2026' },
    { student_id: u.dina._id, course_code: 'EXT 106', status: 'IN_PROGRESS', semester_taken: 'WINTER', academic_year: '2026-2027' },
  ]);
  await GraduationPlan.create({ student_id: u.grad._id, advisor_id: u.adv._id, status: 'ACCEPTED', is_locked: true, terms: [] });
  for (const key of ['dina', 'omar', 'grad']) await recordWorkflowAction(u[key]._id, 'DRAFT_CREATED', u.adv._id);
});
test.after(async () => { await mongoose.disconnect(); await mongo.stop(); });

const status = async (key) => (await StudentProfile.findById(u[key]._id).lean()).workflow_status;
const notes = async (user) => (await Notification.find({ user_id: user._id }).lean()).map((n) => n.message);
let dinaReq; // Dina's first request, used through the flow
let gradReq;
let omarReq;

test('access: roles are enforced on every route', async () => {
  await get(null, '/mine').expect(401);
  await get(u.dina, '/mine').expect(403);
  await get(u.coord, '/mine').expect(403);
  await get(u.adv, '/').expect(403);
  await get(u.dina, '/').expect(403);
  await get(u.admin, '/').expect(403);
  await get(u.adv, '/me').expect(403);
  await get(u.nora, '/me').expect(403); //  Normal Students have no extra hours
  await post(u.dina, '/student/53-1001', { courseCodes: ['EXT 102'] }).expect(403);
  await post(u.coord, '/student/53-1001', { courseCodes: ['EXT 102'] }).expect(403);
  await get(u.adv, '/student/58-6006').expect(404); // a Normal Student cannot be requested for
  await post(u.adv, '/abc/decision', { decision: 'APPROVE' }).expect(403);
});

test('Req 83: the form data lists eligible courses, prices and the student\'s allowance', async () => {
  const { body } = await get(u.adv, '/student/53-1001').expect(200);
  assert.equal(body.term.name, 'Spring 2026/2027'); // the term whose advising season is open
  assert.equal(body.eligibility.standardAllowance, 30);
  assert.equal(body.eligibility.remainingExtraHours, 3);
  assert.equal(body.can_request, true);
  const codes = body.courses.map((c) => c.course_code);
  assert.ok(codes.includes('EXT 102') && codes.includes('EXT 104'));
  assert.ok(!codes.includes('EXT 103'), 'not published in the term');
  assert.ok(!codes.includes('EXT 106'), 'the student is taking it now');
  assert.ok(!codes.includes('EXT 101'), 'already passed: not offered as "repeated"');
  assert.ok(!codes.includes('EXT 109'), 'not part of the CS study plan');
  assert.equal(body.courses.find((c) => c.course_code === 'EXT 102').repeated, true);
  assert.equal(body.courses.find((c) => c.course_code === 'EXT 102').price_per_hour_egp, '1000.00');
  assert.equal(body.courses.find((c) => c.course_code === 'EXT 104').price_per_hour_egp, '800.00');
});

test('Req 83: quote prices a selection without saving anything', async () => {
  const { body } = await post(u.adv, '/student/53-1001/quote', { courseCodes: ['EXT 102', 'EXT 105'] }).expect(200);
  assert.equal(body.total_hours, 4);
  assert.equal(body.total_amount_egp, '3800.00'); // 3 x 1,000 (repeated) + 1 x 800
  assert.equal(body.eligibility.passed, false); //   4 > 3 hours above the allowance
  assert.equal(await ExtraHoursRequest.countDocuments({}), 0);
});

test('Req 83: rules reject probation, over-limit, unknown, unpublished and unmet-prerequisite requests', async () => {
  let r = await post(u.adv, '/student/55-3003', { courseCodes: ['EXT 105'] }).expect(409);
  assert.match(r.body.message, /Probation students cannot receive extra hours/);
  r = await post(u.adv, '/student/53-1001', { courseCodes: ['EXT 102', 'EXT 105'] }).expect(409); // 4 h, not graduating
  assert.match(r.body.message, /at most 3 hours/);
  r = await post(u.adv, '/student/53-1001', { courseCodes: ['NOPE 999'] }).expect(409);
  assert.match(r.body.message, /not in the course catalogue/);
  r = await post(u.adv, '/student/53-1001', { courseCodes: ['EXT 103'] }).expect(409);
  assert.match(r.body.message, /not offered in Spring/);
  r = await post(u.adv, '/student/54-2002', { courseCodes: ['EXT 103'] }).expect(409); // also unpublished; omar never took EXT 101
  r = await post(u.adv, '/student/53-1001', { courseCodes: ['EXT 106'] }).expect(409);
  assert.match(r.body.message, /taking right now/);
  r = await post(u.adv, '/student/53-1001', { courseCodes: ['EXT 101'] }).expect(409);
  assert.match(r.body.message, /EXT 101 has already been passed/);
  r = await post(u.adv, '/student/53-1001', { courseCodes: ['EXT 109'] }).expect(409);
  assert.match(r.body.message, /EXT 109 is not part of the CS study plan/);
  r = await post(u.adv, '/student/57-5005', { courseCodes: ['EXT 105'] }).expect(409); // allowance already 34
  assert.match(r.body.message, /34/);
  await post(u.adv, '/student/53-1001', { courseCodes: [] }).expect(400);
  await post(u.adv, '/student/53-1001', { courseCodes: 'EXT 102' }).expect(400);
  assert.equal(await ExtraHoursRequest.countDocuments({}), 0);
});

test('Req 83: a valid request is created, priced on the server, and everybody concerned is told', async () => {
  const { body } = await post(u.adv, '/student/53-1001', { courseCodes: ['EXT 102'], reason: 'Needs it to graduate', totalAmount: 1 }).expect(201);
  dinaReq = body.request;
  assert.equal(dinaReq.status, 'PENDING_APPROVAL');
  assert.equal(dinaReq.total_hours, 3);
  assert.equal(dinaReq.total_amount_egp, '3000.00'); // client-sent totals are ignored
  assert.equal(dinaReq.courses[0].repeated, true);
  assert.equal(dinaReq.courses[0].price_per_hour_egp, '1000.00');
  assert.equal(dinaReq.advisor.name, 'Dr. Amr');
  assert.ok(dinaReq.eligibility.passed);
  assert.equal(dinaReq.history[0].status, 'PENDING_APPROVAL');
  assert.equal(dinaReq.extra_hours_active, false);
  assert.equal(await status('dina'), 'Pending Approval');
  assert.deepEqual((await StudentProfile.findById(u.dina._id).lean()).pending_request_types, ['EXTRA_HOURS']);
  assert.ok((await notes(u.coord)).some((m) => m.includes(dinaReq.request_number)));
  assert.ok((await notes(u.coord2)).some((m) => m.includes(dinaReq.request_number)));
  assert.ok((await notes(u.dina)).some((m) => m.includes('requested')));
  // not active, not in the schedule
  assert.equal((await ExtraHoursRequest.findById(dinaReq.id).lean()).courses[0].schedule_addition, null);
});

test('Req 83: only one open request per student per term, and the course cannot be requested twice', async () => {
  const r = await post(u.adv2, '/student/53-1001', { courseCodes: ['EXT 104'] }).expect(409);
  assert.match(r.body.message, /still pending/i);
  const form = await get(u.adv, '/student/53-1001').expect(200);
  assert.equal(form.body.can_request, false);
  assert.equal(form.body.open_request.id, dinaReq.id);
});

test('Req 83: a student with an accepted graduation plan may go up to 34 hours', async () => {
  let r = await post(u.adv, '/student/56-4004', { courseCodes: ['EXT 104', 'EXT 105'] }).expect(409); // 30 + 5 = 35 > 34
  assert.match(r.body.message, /34/);
  r = await post(u.adv, '/student/56-4004', { courseCodes: ['EXT 104'] }).expect(201); //             30 + 4 = 34: beyond 3, allowed
  assert.equal(r.body.request.total_hours, 4);
  assert.equal(r.body.request.total_amount_egp, '3200.00'); // new course: 4 x 800
  assert.equal(r.body.request.eligibility.graduatingWithinYear, true);
  gradReq = r.body.request;
});

test('Req 84-86: the Coordinator lists, searches by student ID and filters', async () => {
  const all = await get(u.coord, '/').expect(200);
  assert.equal(all.body.total, 2);
  assert.equal(all.body.pending, 2);
  const row = all.body.requests.find((x) => x.id === dinaReq.id);
  assert.equal(row.student.student_id, '53-1001');
  assert.equal(row.student.name, 'Dina Adel');
  assert.equal(row.advisor.name, 'Dr. Amr');
  assert.equal(row.total_hours, 3);
  assert.equal(row.decision.label, 'Pending');
  assert.equal(row.courses[0].course_code, 'EXT 102');

  assert.deepEqual((await get(u.coord, '/', { q: '53-1001' })).body.requests.map((x) => x.id), [dinaReq.id]);
  assert.deepEqual((await get(u.coord, '/', { q: '53-10' })).body.requests.map((x) => x.id), [dinaReq.id]); // prefix
  assert.equal((await get(u.coord, '/', { q: '99-9999' })).body.total, 0);
  assert.equal((await get(u.coord, '/', { q: '.*' })).body.total, 0); //                                       regex characters are literal
  assert.equal((await get(u.coord, '/', { advisor: u.adv._id })).body.total, 2);
  assert.equal((await get(u.coord, '/', { advisor: u.adv2._id })).body.total, 0);
  assert.equal((await get(u.coord, '/', { decision: 'PENDING' })).body.total, 2);
  assert.equal((await get(u.coord, '/', { decision: 'APPROVED' })).body.total, 0);
  assert.equal((await get(u.coord, '/', { settlementStatus: 'PAID' })).body.total, 0);
  assert.equal((await get(u.coord, '/', { settlementOption: 'PAY_NOW', q: '53-1001' })).body.total, 0); // filters combine
  await get(u.coord, '/', { decision: 'MAYBE' }).expect(400);
  await get(u.coord, '/', { settlementOption: 'CASH' }).expect(400);
  await get(u.coord, '/', { settlementStatus: 'LOST' }).expect(400);
  const opts = (await get(u.coord, '/options').expect(200)).body;
  assert.deepEqual(opts.advisors.map((a) => a.label), ['Dr. Amr']);
  assert.equal(opts.decisions.length, 4);
});

test('Req 84: details show the cost, the checks and today\'s eligibility for a pending request', async () => {
  const { body } = await get(u.coord, `/${dinaReq.id}`).expect(200);
  assert.equal(body.request.eligibility.checks.length, 4);
  assert.equal(body.request.eligibility_now.passed, true);
  assert.equal(body.request.actions.can_decide, true);
  assert.equal(body.request.actions.can_withdraw, false);
  await get(u.coord, '/nonexistent-id').expect(404);
  const mine = await get(u.adv, `/${dinaReq.id}`).expect(200); // the Advisor sees it too
  assert.equal(mine.body.request.actions.can_withdraw, true);
  assert.equal((await get(u.adv2, `/${dinaReq.id}`).expect(200)).body.request.actions.can_withdraw, false); // but not their request
});

test('Req 96: only the requesting Advisor can withdraw, and only before a decision', async () => {
  await post(u.adv2, `/${gradReq.id}/withdraw`).expect(403);
  await post(u.coord, `/${gradReq.id}/withdraw`).expect(403);
  const { body } = await post(u.adv, `/${gradReq.id}/withdraw`, { reason: 'Student changed their mind' }).expect(200);
  assert.equal(body.request.status, 'WITHDRAWN');
  assert.equal(body.request.decision.label, 'Withdrawn');
  assert.equal(body.request.history.at(-1).note, 'Student changed their mind');
  assert.equal(await status('grad'), 'Draft'); //                                    the status is put back
  assert.deepEqual((await StudentProfile.findById(u.grad._id).lean()).pending_request_types, []);
  assert.equal((await ExtraHoursRequest.findById(gradReq.id).lean()).is_open, false);
  let r = await post(u.adv, `/${gradReq.id}/withdraw`).expect(409);
  assert.match(r.body.message, /already been withdrawn/);
  await post(u.coord, `/${gradReq.id}/decision`, { decision: 'APPROVE' }).expect(409); // a withdrawn request cannot be decided
  // after a withdrawal the student can be requested for again
  r = await post(u.adv, '/student/56-4004', { courseCodes: ['EXT 104'] }).expect(201);
  gradReq = r.body.request;
});

test('Req 87: rejecting needs a note, and the Advisor and student are told', async () => {
  await post(u.coord, `/${gradReq.id}/decision`, { decision: 'REJECT' }).expect(400);
  await post(u.coord, `/${gradReq.id}/decision`, { decision: 'REJECT', note: ' ' }).expect(400);
  await post(u.coord, `/${gradReq.id}/decision`, { decision: 'MAYBE', note: 'x' }).expect(400);
  const { body } = await post(u.coord, `/${gradReq.id}/decision`, { decision: 'REJECT', note: 'Not enough justification' }).expect(200);
  assert.equal(body.request.status, 'REJECTED');
  assert.equal(body.request.decision.note, 'Not enough justification');
  assert.equal(body.request.decision.by.name, 'Rania Coordinator');
  assert.equal(body.request.history.at(-1).by, 'Rania Coordinator');
  assert.equal(await status('grad'), 'Draft');
  assert.ok((await notes(u.adv)).some((m) => m.includes('rejected') && m.includes('Not enough justification')));
  assert.ok((await notes(u.grad)).some((m) => m.includes('rejected')));
  await post(u.coord2, `/${gradReq.id}/decision`, { decision: 'APPROVE' }).expect(409); // already decided
  await post(u.adv, `/${gradReq.id}/withdraw`).expect(409); //                            a rejected request cannot be withdrawn
  assert.equal((await get(u.coord, '/', { decision: 'REJECTED' })).body.total, 1);
});

test('Req 87: approval re-checks eligibility, makes the request payable and does NOT activate the hours', async () => {
  const { body } = await post(u.coord, `/${dinaReq.id}/decision`, { decision: 'APPROVE', note: 'Approved' }).expect(200);
  assert.equal(body.request.status, 'AWAITING_PAYMENT_CHOICE');
  assert.equal(body.request.decision.label, 'Approved');
  assert.equal(body.request.extra_hours_active, false);
  assert.equal(body.request.actions.can_decide, false);
  assert.equal(await status('dina'), 'Awaiting Payment Choice');
  assert.ok((await notes(u.dina)).some((m) => m.includes('was approved')));
  const raced = await Promise.all([post(u.coord, `/${dinaReq.id}/decision`, { decision: 'APPROVE' }), post(u.coord2, `/${dinaReq.id}/decision`, { decision: 'REJECT', note: 'late' })]);
  assert.deepEqual(raced.map((x) => x.status), [409, 409]);
  assert.equal((await get(u.coord, '/', { decision: 'APPROVED', settlementStatus: 'AWAITING_PAYMENT_CHOICE' })).body.total, 1);
});

test('Req 88: the student sees the approved request with price per hour, subtotals and total', async () => {
  const list = (await get(u.dina, '/me').expect(200)).body.requests;
  assert.deepEqual(list.map((x) => x.id), [dinaReq.id]);
  assert.equal((await get(u.omar, '/me').expect(200)).body.requests.length, 0); // nobody else's
  await get(u.omar, `/me/${dinaReq.id}`).expect(404);
  const { body } = await get(u.dina, `/me/${dinaReq.id}`).expect(200);
  const c = body.request.courses[0];
  assert.deepEqual([c.credit_hours, c.price_per_hour_egp, c.subtotal_egp], [3, '1000.00', '3000.00']);
  assert.equal(body.request.total_amount_egp, '3000.00');
  assert.equal(body.request.wallet.balance_egp, '0.00');
  assert.equal(body.request.wallet.sufficient, false);
  assert.equal(body.request.actions.can_pay, true);
});

test('Req 90: choosing is not confirming; the request stays Awaiting Payment Choice', async () => {
  await post(u.dina, `/me/${dinaReq.id}/choice`, { option: 'CASH' }).expect(400);
  await post(u.omar, `/me/${dinaReq.id}/choice`, { option: 'PAY_NOW' }).expect(404);
  let { body } = await post(u.dina, `/me/${dinaReq.id}/choice`, { option: 'PAY_NOW' }).expect(200);
  assert.equal(body.request.status, 'AWAITING_PAYMENT_CHOICE');
  assert.equal(body.request.settlement.chosen, 'PAY_NOW');
  assert.equal(body.request.settlement.option, null); // nothing confirmed
  ({ body } = await post(u.dina, `/me/${dinaReq.id}/choice`, { option: 'NEXT_INSTALLMENT' }).expect(200)); // can change its mind
  assert.equal(body.request.settlement.chosen, 'NEXT_INSTALLMENT');
  assert.equal(body.request.extra_hours_active, false);
});

test('Req 91: a wallet that cannot cover the amount changes nothing (no split payments)', async () => {
  await creditWallet(u.dina._id, 100000, { description: 'top up' }); // EGP 1,000 < EGP 3,000
  const r = await post(u.dina, `/me/${dinaReq.id}/pay/wallet`).expect(409);
  assert.match(r.body.message, /lower than the amount due/);
  assert.equal((await Wallet.findOne({ student_id: u.dina._id }).lean()).balance, 100000);
  const row = await ExtraHoursRequest.findById(dinaReq.id).lean();
  assert.equal(row.status, 'AWAITING_PAYMENT_CHOICE');
  assert.equal(row.payment_lock, null); // released
  assert.equal(await FinancialRecord.countDocuments({}), 0);
});

test('Req 93 + 91: a declined gateway payment charges nothing, then a retry succeeds', async () => {
  let { body } = await post(u.dina, `/me/${dinaReq.id}/pay/gateway`).expect(200);
  const s1 = body.session;
  assert.match(s1.reference, /^gw_sbx_[0-9a-f]{12}$/);
  assert.equal(s1.amount_egp, '3000.00');
  assert.equal((await post(u.dina, `/me/${dinaReq.id}/pay/gateway`).expect(200)).body.session.session_id, s1.session_id); // double click: same session
  await post(u.dina, `/me/${dinaReq.id}/pay/retry`).expect(409); // nothing to retry yet
  await post(u.omar, `/me/${dinaReq.id}/gateway/${s1.session_id}/complete`, { outcome: 'SUCCESS' }).expect(404);
  await post(u.dina, `/me/${dinaReq.id}/gateway/${s1.session_id}/complete`, { outcome: 'MAYBE' }).expect(400);

  ({ body } = await post(u.dina, `/me/${dinaReq.id}/gateway/${s1.session_id}/complete`, { outcome: 'DECLINED' }).expect(200));
  assert.equal(body.request.status, 'FAILED');
  assert.equal(body.request.extra_hours_active, false);
  assert.equal(body.request.actions.can_retry, true);
  assert.equal(body.request.settlement.option, 'PAY_NOW');
  await post(u.dina, `/me/${dinaReq.id}/gateway/${s1.session_id}/complete`, { outcome: 'SUCCESS' }).expect(409); // a session completes once
  let rec = await FinancialRecord.find({ request_id: dinaReq.id }).lean();
  assert.deepEqual(rec.map((x) => x.status), ['FAILED']);
  assert.equal(rec[0].transaction_reference, s1.reference);
  assert.equal(await status('dina'), 'Awaiting Payment Choice'); // still waiting for the student

  const s2 = (await post(u.dina, `/me/${dinaReq.id}/pay/retry`).expect(200)).body.session; // Req 93
  assert.notEqual(s2.session_id, s1.session_id);
  ({ body } = await post(u.dina, `/me/${dinaReq.id}/gateway/${s2.session_id}/complete`, { outcome: 'CANCELLED' }).expect(200));
  assert.equal(body.request.status, 'CANCELLED');
  assert.equal(body.request.actions.can_retry, true); // a cancelled attempt can be retried too
  const s3 = (await post(u.dina, `/me/${dinaReq.id}/pay/retry`).expect(200)).body.session;
  ({ body } = await post(u.dina, `/me/${dinaReq.id}/gateway/${s3.session_id}/complete`, { outcome: 'SUCCESS' }).expect(200));
  assert.equal(body.request.status, 'PAID');
  assert.equal(body.request.extra_hours_active, true);
  assert.equal(body.request.settlement.method, 'GATEWAY');
  assert.equal(body.request.courses[0].schedule_addition, 'PENDING');
  rec = await FinancialRecord.find({ request_id: dinaReq.id }).sort({ record_date: 1 }).lean();
  assert.deepEqual(rec.map((x) => x.status).sort(), ['CANCELLED', 'FAILED', 'PAID']); // every attempt is its own record
  assert.equal((await Wallet.findOne({ student_id: u.dina._id }).lean()).balance, 100000); // the wallet was never touched
  // Dina's schedule was still a draft when the extra hours were requested, so paying puts it back to Draft rather than
  // making it processable (it must still go through Ready for Student Review). See the Req 92 test for a reviewed one.
  assert.equal(await status('dina'), 'Draft');
  assert.equal(body.request.history.map((h) => h.status).join(), 'PENDING_APPROVAL,AWAITING_PAYMENT_CHOICE,FAILED,CANCELLED,PAID');
  await post(u.dina, `/me/${dinaReq.id}/defer`, { confirm: true }).expect(409); // settled once: no second option
  await post(u.dina, `/me/${dinaReq.id}/pay/wallet`).expect(409);
  await post(u.dina, `/me/${dinaReq.id}/pay/gateway`).expect(409);
});

test('Req 91: the paid courses join the term schedule', async () => {
  const offering = await CourseOffering.findOne({ term_id: spring._id, course_code: 'EXT 102' }).lean();
  assert.equal((await ExtraHoursRequest.findById(dinaReq.id).lean()).courses[0].offering_id, offering._id);
});

test('Req 87: approval is refused when the rules no longer hold on today\'s facts', async () => {
  omarReq = (await post(u.adv, '/student/54-2002', { courseCodes: ['EXT 107'] }).expect(201)).body.request; // 3 h new = EGP 2,400
  assert.equal(omarReq.total_amount_egp, '2400.00');
  const sneaky = await ExtraHoursRequest.create({ student_id: u.omar._id, term_id: spring._id, courses: [], total_hours: 1, total_amount: 0, status: 'PAID', extra_hours_active: true });
  const r = await post(u.coord, `/${omarReq.id}/decision`, { decision: 'APPROVE' }).expect(409);
  assert.match(r.body.message, /Cannot approve/);
  assert.equal((await ExtraHoursRequest.findById(omarReq.id).lean()).status, 'PENDING_APPROVAL');
  await ExtraHoursRequest.deleteOne({ _id: sneaky._id });
  await post(u.coord, `/${omarReq.id}/decision`, { decision: 'APPROVE', note: 'ok' }).expect(200);
});

test('Req 91 wallet: pays once, a double click cannot charge twice, the courses join the schedule', async () => {
  await AdvisingSchedule.create({ student_id: u.omar._id, term_id: spring._id, entries: [{ offering_id: 'x', course_code: 'KEEP 1', slot_ids: [] }] });
  await creditWallet(u.omar._id, 500000, { description: 'top up' });
  const two = await Promise.all([post(u.omar, `/me/${omarReq.id}/pay/wallet`), post(u.omar, `/me/${omarReq.id}/pay/wallet`)]);
  assert.deepEqual(two.map((x) => x.status).sort(), [200, 409]);
  const wallet = await Wallet.findOne({ student_id: u.omar._id }).lean();
  assert.equal(wallet.balance, 500000 - 240000);
  assert.equal(wallet.transactions.filter((x) => x.type === 'DEBIT').length, 1);
  const rows = await FinancialRecord.find({ request_id: omarReq.id }).lean();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'PAID');
  assert.equal(rows[0].payment_method, 'WALLET');
  assert.equal(rows[0].transaction_reference, wallet.transactions.find((x) => x.type === 'DEBIT')._id);
  const row = await ExtraHoursRequest.findById(omarReq.id).lean();
  assert.equal(row.status, 'PAID');
  assert.equal(row.extra_hours_active, true);
  assert.equal(row.is_open, false);
  assert.equal(row.payment_lock, null);
  assert.deepEqual((await AdvisingSchedule.findOne({ student_id: u.omar._id }).lean()).entries.map((e) => e.course_code), ['KEEP 1', 'EXT 107']);
  assert.ok((await notes(u.omar)).some((m) => m.includes('succeeded')));
  assert.equal((await get(u.omar, `/me/${omarReq.id}`)).body.request.wallet.balance_egp, '2600.00');
});

test('Req 102 hand-off: Person 9\'s refund of this paid request credits the wallet and revokes the hours', async () => {
  const record = await FinancialRecord.findOne({ request_id: omarReq.id }).lean();
  const res = await request(app).post(`/api/extra-hours-finance/records/${record._id}/reverse`).set(auth(u.coord)).send({ reason: 'Cancelled by request' }).expect(200);
  assert.equal(res.body.status, 'REFUNDED');
  assert.equal((await Wallet.findOne({ student_id: u.omar._id }).lean()).balance, 500000);
  const row = await ExtraHoursRequest.findById(omarReq.id).lean();
  assert.equal(row.status, 'REFUNDED');
  assert.equal(row.extra_hours_active, false);
  assert.deepEqual((await AdvisingSchedule.findOne({ student_id: u.omar._id }).lean()).entries.map((e) => e.course_code), ['KEEP 1']);
  await post(u.omar, `/me/${omarReq.id}/pay/wallet`).expect(409); // a refunded request is closed
  assert.equal((await get(u.omar, `/me/${omarReq.id}`)).body.request.history.at(-1).status, 'REFUNDED');
});

test('Req 92: confirming "next installment" creates the deferred charge, activates the hours and touches no money', async () => {
  // Gamal's completed schedule is already with him (Ready for Student Review), so settling moves it on to Deferred.
  await recordWorkflowAction(u.grad._id, 'SENT_FOR_STUDENT_REVIEW', u.adv._id);
  gradReq = (await post(u.adv, '/student/56-4004', { courseCodes: ['EXT 104'] }).expect(201)).body.request;
  await post(u.coord, `/${gradReq.id}/decision`, { decision: 'APPROVE' }).expect(200);
  await post(u.grad, `/me/${gradReq.id}/defer`, {}).expect(400); //              needs an explicit confirmation
  await post(u.grad, `/me/${gradReq.id}/defer`, { confirm: 'yes' }).expect(400);
  assert.equal((await ExtraHoursRequest.findById(gradReq.id).lean()).status, 'AWAITING_PAYMENT_CHOICE');
  const { body } = await post(u.grad, `/me/${gradReq.id}/defer`, { confirm: true }).expect(200);
  assert.equal(body.request.status, 'DEFERRED');
  assert.equal(body.request.extra_hours_active, true);
  assert.equal(body.request.settlement.option, 'NEXT_INSTALLMENT');
  assert.equal(body.request.settlement.installment.label, 'Spring 2026/2027 installment');
  const rec = await FinancialRecord.find({ request_id: gradReq.id }).lean();
  assert.equal(rec.length, 1);
  assert.equal(rec[0].status, 'DEFERRED');
  assert.equal(rec[0].amount, 320000);
  assert.match(rec[0].deferred_charge_reference, /^DC-/);
  assert.equal(await Wallet.countDocuments({ student_id: u.grad._id }), 0); // never charged
  assert.equal(await status('grad'), 'Deferred to Next Installment');
  await post(u.grad, `/me/${gradReq.id}/defer`, { confirm: true }).expect(409);
  await post(u.grad, `/me/${gradReq.id}/pay/wallet`).expect(409); //          the deferred amount is never also charged
  await post(u.grad, `/me/${gradReq.id}/pay/gateway`).expect(409);
  assert.equal((await get(u.coord, '/', { settlementOption: 'NEXT_INSTALLMENT', settlementStatus: 'DEFERRED' })).body.total, 1);
});

test('Req 95: students, Advisors and the Coordinator all see the full decision and status history', async () => {
  const forStudent = (await get(u.grad, `/me/${gradReq.id}`)).body.request;
  const forAdvisor = (await get(u.adv, `/${gradReq.id}`)).body.request;
  const forCoordinator = (await get(u.coord, `/${gradReq.id}`)).body.request;
  const labels = (r) => r.history.map((h) => h.status_label);
  assert.deepEqual(labels(forStudent), ['Pending Coordinator Approval', 'Awaiting Payment Choice', 'Deferred to Next Installment']);
  assert.deepEqual(labels(forAdvisor), labels(forStudent));
  assert.deepEqual(labels(forCoordinator), labels(forStudent));
  assert.equal(forStudent.history[1].by, 'Rania Coordinator');
  assert.match(forStudent.next_step, /Deferred/);
  assert.equal((await get(u.adv, '/mine')).body.requests.length, 5);
  assert.equal((await get(u.adv2, '/mine')).body.requests.length, 0);
});

test('Req 87: the Advisor and the student see the Coordinator\'s note on a rejected request', async () => {
  const rejected = (await get(u.coord, '/', { decision: 'REJECTED' })).body.requests[0];
  const seen = (await get(u.grad, `/me/${rejected.id}`)).body.request;
  assert.equal(seen.decision.note, 'Not enough justification');
  assert.equal(seen.actions.can_pay, false);
  await post(u.grad, `/me/${rejected.id}/pay/wallet`).expect(409);
  await post(u.grad, `/me/${rejected.id}/choice`, { option: 'PAY_NOW' }).expect(409);
});
