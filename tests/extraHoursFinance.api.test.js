// End-to-end API tests for Person 9: Req 94, 97-102, 127 (extra-hours financial records).
const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { createApp } = require('../app');
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const Wallet = require('../models/Wallet');
const Notification = require('../models/Notification');
const AdvisingSchedule = require('../models/AdvisingSchedule');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const FinancialRecord = require('../models/ExtraHoursFinancialRecord');
const finance = require('../services/extraHoursFinance');
const { creditWallet, debitWallet } = require('../services/walletService');
const { createSessions } = require('./helpers/session');

const secret = 'finance-test-secret-32-characters-minimum';
const app = createApp({ secret, sendResetEmail: async () => {} });
const { signIn, auth } = createSessions(secret);
const BASE = '/api/extra-hours-finance';
const get = (user, path, query) => request(app).get(BASE + path).query(query ?? {}).set(user ? auth(user) : {});
const reverse = (user, id, reason) => request(app).post(`${BASE}/records/${id}/reverse`).set(auth(user)).send({ reason });

let mongo;
const u = {}; // users
const rec = {}; // financial records
const req = {}; // extra-hours requests
const TERM = 'term-winter-2026';

async function makeUser(key, name, role, profile) {
  const user = await User.create({ full_name: name, guc_email: `${key}@guc.edu.eg`, password_hash: 'x', role });
  if (profile) await StudentProfile.create({ _id: user._id, major: 'CS', current_semester: 7, ...profile });
  await signIn(user);
  u[key] = user;
}

const course = (code, hours, repeated, addition) => ({
  course_code: code, course_name: `${code} course`, credit_hours: hours, repeated,
  price_per_hour: repeated ? 100000 : 80000, subtotal: hours * (repeated ? 100000 : 80000),
  offering_id: `off-${code}`, schedule_addition: addition,
});
async function makeRequest(key, student, number, courses, status) {
  req[key] = await ExtraHoursRequest.create({
    request_number: number, student_id: student._id, advisor_id: u.advisor._id, term_id: TERM, courses,
    total_hours: courses.reduce((s, c) => s + c.credit_hours, 0), total_amount: courses.reduce((s, c) => s + c.subtotal, 0),
    status, extra_hours_active: ['PAID', 'DEFERRED'].includes(status),
  });
}

test.before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await makeUser('coord', 'Rania', 'COORDINATOR');
  await makeUser('admin', 'Ahmed', 'ADMIN');
  await makeUser('advisor', 'Amr', 'ADVISOR');
  await makeUser('dina', 'Dina Adel', 'STUDENT', { guc_student_id: '53-1001', student_type: 'ADVISING' });
  await makeUser('omar', 'Omar Nabil', 'STUDENT', { guc_student_id: '54-2002', student_type: 'ADVISING' });
  await makeUser('nora', 'Nora', 'STUDENT', { guc_student_id: '55-3003', student_type: 'NORMAL' });

  // Dina: EH-1 paid by wallet after a failed gateway attempt; CSEN701 not processed yet, CSEN702 already processed.
  await makeRequest('paid', u.dina, 'EH-2026-0001', [course('CSEN701', 3, true, 'PENDING'), course('CSEN702', 2, false, 'APPLIED')], 'PAID');
  await AdvisingSchedule.create({ student_id: u.dina._id, term_id: TERM, entries: [
    { offering_id: 'off-CSEN701', course_code: 'CSEN701', slot_ids: [] },
    { offering_id: 'off-CSEN702', course_code: 'CSEN702', slot_ids: [] },
    { offering_id: 'off-MATH501', course_code: 'MATH501', slot_ids: [] },
  ] });
  rec.failed = await finance.recordPayment({ requestId: req.paid._id, method: 'GATEWAY', transactionReference: 'gw_fail_01',
    status: 'FAILED', failureReason: 'Card declined', by: u.dina._id, at: new Date('2026-10-20T10:00:00Z') });
  await creditWallet(u.dina._id, 600000, { description: 'Top up' });
  const w = await debitWallet(u.dina._id, 460000, { related_type: 'EXTRA_HOURS_PAYMENT', related_id: req.paid._id });
  rec.paid = await finance.recordPayment({ requestId: req.paid._id, method: 'WALLET',
    transactionReference: w.transactions.at(-1)._id, by: u.dina._id, at: new Date('2026-10-21T09:00:00Z') });

  // Dina: EH-2 deferred to the next installment.
  await makeRequest('deferred', u.dina, 'EH-2026-0002', [course('DMET901', 3, false, 'PENDING')], 'DEFERRED');
  rec.deferred = await finance.recordDeferredCharge({ requestId: req.deferred._id,
    installment: { label: 'Spring 2027 installment', due_date: new Date('2027-02-01') }, by: u.dina._id, at: new Date('2026-11-02T12:00:00Z') });

  // Omar: EH-3 paid through the gateway.
  await makeRequest('gateway', u.omar, 'EH-2026-0003', [course('=HYPERLINK', 2, false, null)], 'PAID');
  rec.gateway = await finance.recordPayment({ requestId: req.gateway._id, method: 'GATEWAY', transactionReference: 'gw_ok_7781',
    by: u.omar._id, at: new Date('2026-11-05T15:30:00Z') });
});

test.after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

test('access: students see only their own history, staff lists are Coordinator / Administrator only', async () => {
  await get(null, '/me').expect(401);
  await get(u.nora, '/me').expect(403); //   normal student
  await get(u.advisor, '/me').expect(403);
  await get(u.dina, '/records').expect(403);
  await get(u.advisor, '/records').expect(403);
  await get(u.coord, '/records').expect(200);
  await get(u.admin, '/records').expect(200);
  await get(u.advisor, `/records/${rec.paid._id}`).expect(403);
  await request(app).post(`${BASE}/records/${rec.paid._id}/reverse`).set(auth(u.dina)).send({ reason: 'mine' }).expect(403);
});

test('Req 97: an Advising Student sees their payment and deferred-charge history with settlement option and status', async () => {
  const { body } = await get(u.dina, '/me').expect(200);
  assert.deepEqual(body.records.map((r) => r.status_label), ['Deferred to Next Installment', 'Paid', 'Failed']); // newest first
  const [deferred, paid, failed] = body.records;
  assert.equal(deferred.settlement_option_label, 'Next installment');
  assert.equal(paid.settlement_option_label, 'Pay now');
  assert.equal(paid.payment_method_label, 'Wallet');
  assert.equal(paid.amount_egp, '4600.00'); // 3 h x 1,000 + 2 h x 800
  assert.equal(failed.failure_reason, 'Card declined');
  assert.equal(paid.request.request_number, 'EH-2026-0001');
  assert.equal(paid.request.courses.length, 2);
  const omar = await get(u.omar, '/me').expect(200);
  assert.deepEqual(omar.body.records.map((r) => r.request_number), ['EH-2026-0003']); // nobody else's records
});

test('Req 94: a paid receipt shows the payment method and transaction reference', async () => {
  const { body } = await get(u.omar, `/me/${rec.gateway._id}/receipt`).expect(200);
  assert.equal(body.kind, 'PAYMENT_RECEIPT');
  assert.equal(body.title, 'Payment receipt');
  assert.equal(body.payment_method, 'Payment gateway');
  assert.equal(body.transaction_reference, 'gw_ok_7781');
  assert.equal(body.amount_paid_egp, '1600.00');
});

test('Req 94: a deferred-payment confirmation shows installment, amount due and date, and is not labelled a receipt', async () => {
  const { body } = await get(u.dina, `/me/${rec.deferred._id}/receipt`).expect(200);
  assert.equal(body.kind, 'DEFERRED_PAYMENT_CONFIRMATION');
  assert.doesNotMatch(body.title, /receipt/i);
  assert.equal(body.installment.label, 'Spring 2027 installment');
  assert.equal(body.amount_due_egp, '2400.00');
  assert.equal(new Date(body.confirmed_at).toISOString(), '2026-11-02T12:00:00.000Z');
  assert.match(body.deferred_charge_reference, /^DC-20261102-[0-9A-F]{6}$/);
  assert.equal(body.transaction_reference, undefined);
});

test('Req 94: receipts download as PDF; failed attempts and other students\' records have none', async () => {
  const pdf = await get(u.dina, `/me/${rec.paid._id}/receipt`, { format: 'pdf' }).buffer(true)
    .parse((res, cb) => { const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); })
    .expect(200);
  assert.equal(pdf.headers['content-type'], 'application/pdf');
  assert.match(pdf.headers['content-disposition'], /attachment; filename="receipt-EH-2026-0001\.pdf"/);
  assert.equal(pdf.body.subarray(0, 4).toString(), '%PDF');
  const conf = await get(u.dina, `/me/${rec.deferred._id}/receipt`, { format: 'pdf' }).expect(200);
  assert.match(conf.headers['content-disposition'], /deferred-payment-confirmation-EH-2026-0002\.pdf/);
  await get(u.dina, `/me/${rec.failed._id}/receipt`).expect(409);
  await get(u.omar, `/me/${rec.paid._id}/receipt`).expect(404);
});

test('Req 98: staff see every record with student, request, amount, option, reference, date and status', async () => {
  const { body } = await get(u.coord, '/records').expect(200);
  assert.equal(body.total, 4);
  const r = body.records.find((x) => x.id === rec.gateway._id);
  assert.deepEqual(r.student, { id: u.omar._id, student_id: '54-2002', name: 'Omar Nabil' });
  assert.equal(r.request_number, 'EH-2026-0003');
  assert.equal(r.amount_egp, '1600.00');
  assert.equal(r.settlement_option_label, 'Pay now');
  assert.equal(r.reference, 'gw_ok_7781');
  assert.equal(new Date(r.date).toISOString(), '2026-11-05T15:30:00.000Z');
  assert.equal(r.status_label, 'Paid');
  const d = body.records.find((x) => x.id === rec.deferred._id);
  assert.equal(d.reference, rec.deferred.deferred_charge_reference);
});

test('Req 99: search by student ID, request ID, transaction reference or deferred-charge reference', async () => {
  const ids = async (q) => (await get(u.coord, '/records', { q }).expect(200)).body.records.map((r) => r.id).sort();
  assert.deepEqual(await ids('54-2002'), [rec.gateway._id]);
  assert.deepEqual(await ids('53-10'), [rec.deferred._id, rec.failed._id, rec.paid._id].sort()); // partial student ID
  assert.deepEqual(await ids('eh-2026-0002'), [rec.deferred._id]); //                             request number, any case
  assert.deepEqual(await ids(req.gateway._id), [rec.gateway._id]); //                             request id
  assert.deepEqual(await ids('gw_ok'), [rec.gateway._id]); //                                      transaction reference
  assert.deepEqual(await ids(rec.paid.transaction_reference), [rec.paid._id]); //                  wallet transaction id
  assert.deepEqual(await ids(rec.deferred.deferred_charge_reference.toLowerCase()), [rec.deferred._id]);
  assert.deepEqual(await ids('.*'), []); // regex characters are searched literally
  await get(u.coord, '/records', { q: 'x'.repeat(101) }).expect(400);
});

test('Req 100: filter by date, settlement option and status (combinable); bad values are rejected', async () => {
  const ids = async (query) => (await get(u.coord, '/records', query).expect(200)).body.records.map((r) => r.id).sort();
  assert.deepEqual(await ids({ settlementOption: 'NEXT_INSTALLMENT' }), [rec.deferred._id]);
  assert.deepEqual(await ids({ status: 'PAID' }), [rec.gateway._id, rec.paid._id].sort());
  assert.deepEqual(await ids({ status: 'FAILED' }), [rec.failed._id]);
  assert.deepEqual(await ids({ from: '2026-11-01' }), [rec.deferred._id, rec.gateway._id].sort());
  assert.deepEqual(await ids({ from: '2026-10-21', to: '2026-10-21' }), [rec.paid._id]); // "to" includes the whole day
  assert.deepEqual(await ids({ status: 'PAID', settlementOption: 'PAY_NOW', from: '2026-11-01', q: '54' }), [rec.gateway._id]);
  await get(u.coord, '/records', { status: 'NOPE' }).expect(400);
  await get(u.coord, '/records', { settlementOption: 'LATER' }).expect(400);
  await get(u.coord, '/records', { from: '07/11/2026' }).expect(400);
  await get(u.coord, '/records', { from: '2026-11-05', to: '2026-11-01' }).expect(400);
  const opts = await get(u.coord, '/records/options').expect(200);
  assert.ok(opts.body.statuses.some((s) => s.value === 'CHARGE_CANCELLED'));
});

test('Req 101: opening a record shows the request, its courses, other attempts and whether it can be reversed', async () => {
  const { body } = await get(u.coord, `/records/${rec.paid._id}`).expect(200);
  assert.equal(body.request.request_number, 'EH-2026-0001');
  assert.equal(body.request.advisor, 'Amr');
  assert.deepEqual(body.request.courses.map((c) => [c.course_code, c.price_per_hour_egp, c.subtotal_egp]),
    [['CSEN701', '1000.00', '3000.00'], ['CSEN702', '800.00', '1600.00']]);
  assert.deepEqual(body.other_records.map((r) => r.id), [rec.failed._id]);
  assert.equal(body.history[0].by, 'Dina Adel');
  assert.deepEqual(body.eligibility, { allowed: true, action: 'REFUND', label: 'Refund to wallet' });
  const failed = await get(u.coord, `/records/${rec.failed._id}`).expect(200);
  assert.equal(failed.body.eligibility.allowed, false);
  await get(u.coord, '/records/does-not-exist').expect(404);
});

test('Req 102: a reason is required, and failed attempts cannot be reversed', async () => {
  await reverse(u.coord, rec.paid._id, '').expect(400);
  await reverse(u.coord, rec.paid._id).expect(400);
  await reverse(u.coord, rec.failed._id, 'Request cancelled').expect(409);
  assert.equal((await FinancialRecord.findById(rec.paid._id).lean()).status, 'PAID');
});

test('Req 102: refunding a paid charge credits the wallet ONCE, even on a double click, and revokes the hours', async () => {
  const before = (await Wallet.findOne({ student_id: u.dina._id }).lean()).balance;
  // Two Coordinators press "Refund" at the same moment: exactly one succeeds.
  const results = await Promise.all([
    reverse(u.coord, rec.paid._id, 'Request cancelled by the student'),
    reverse(u.admin, rec.paid._id, 'Request cancelled by the student'),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const ok = results.find((r) => r.status === 200).body;
  assert.equal(ok.status_label, 'Refunded');
  assert.equal(ok.reversal.type, 'REFUND');
  assert.equal(ok.reversal.reason, 'Request cancelled by the student');
  assert.equal(ok.reversal.revoked_hours, 5);
  assert.deepEqual(ok.reversal.revoked_courses, ['CSEN701']);
  assert.deepEqual(ok.reversal.kept_courses, ['CSEN702']); // already processed: kept, staff reopen the schedule
  assert.equal(ok.eligibility.allowed, false);

  const wallet = await Wallet.findOne({ student_id: u.dina._id }).lean();
  assert.equal(wallet.balance, before + 460000);
  const credits = wallet.transactions.filter((t) => t.related_id === rec.paid._id);
  assert.equal(credits.length, 1);
  assert.equal(credits[0].type, 'CREDIT');
  assert.equal(ok.reversal.wallet_transaction_id, credits[0]._id);

  const r = await ExtraHoursRequest.findById(req.paid._id).lean();
  assert.equal(r.status, 'REFUNDED');
  assert.equal(r.extra_hours_active, false);
  assert.deepEqual(r.courses.map((c) => c.schedule_addition), ['REVOKED', 'APPLIED']);
  const schedule = await AdvisingSchedule.findOne({ student_id: u.dina._id }).lean();
  assert.deepEqual(schedule.entries.map((e) => e.course_code), ['CSEN702', 'MATH501']);
  assert.ok(await Notification.findOne({ user_id: u.dina._id, message: /refunded to your wallet/ }));

  await reverse(u.coord, rec.paid._id, 'again').expect(409); // cannot be refunded twice
  assert.equal((await Wallet.findOne({ student_id: u.dina._id }).lean()).balance, before + 460000);

  // The history and the receipt keep the reversal.
  const details = await get(u.coord, `/records/${rec.paid._id}`).expect(200);
  assert.deepEqual(details.body.history.map((h) => h.status), ['PAID', 'REFUNDED']);
  const receipt = await get(u.dina, `/me/${rec.paid._id}/receipt`).expect(200);
  assert.equal(receipt.body.status_label, 'Refunded');
  assert.equal(receipt.body.reversal.amount_egp, '4600.00');
});

test('Req 102: cancelling an unpaid deferred charge removes it from the installment without crediting the wallet', async () => {
  const before = (await Wallet.findOne({ student_id: u.dina._id }).lean()).balance;
  const { body } = await reverse(u.admin, rec.deferred._id, 'Advising decision changed').expect(200);
  assert.equal(body.status_label, 'Deferred Charge Cancelled');
  assert.equal(body.reversal.type, 'CHARGE_CANCELLATION');
  assert.equal(body.reversal.wallet_transaction_id, null);
  assert.equal((await Wallet.findOne({ student_id: u.dina._id }).lean()).balance, before);
  const r = await ExtraHoursRequest.findById(req.deferred._id).lean();
  assert.equal(r.status, 'CANCELLED');
  assert.equal(r.extra_hours_active, false);
  const conf = await get(u.dina, `/me/${rec.deferred._id}/receipt`).expect(200);
  assert.equal(conf.body.amount_due_egp, '0.00');
  assert.equal(conf.body.original_amount_egp, '2400.00');
  await reverse(u.coord, rec.deferred._id, 'again').expect(409);
});

test('Req 127: export the filtered records as CSV (formulas neutralised)', async () => {
  const all = await get(u.coord, '/records/export').expect(200);
  assert.match(all.headers['content-type'], /text\/csv/);
  assert.match(all.headers['content-disposition'], /attachment; filename="extra-hours-financial-records-\d{4}-\d{2}-\d{2}\.csv"/);
  const lines = all.text.replace(/^﻿/, '').trim().split('\r\n');
  assert.equal(lines[0].split(',')[0], 'Record ID');
  assert.equal(lines.length, 1 + 4);

  const refunded = await get(u.coord, '/records/export', { status: 'REFUNDED' }).expect(200);
  const rows = refunded.text.replace(/^﻿/, '').trim().split('\r\n');
  assert.equal(rows.length, 2);
  assert.match(rows[1], /EH-2026-0001,53-1001,Dina Adel,4600\.00,Pay now,Wallet/);
  assert.match(rows[1], /Refunded to wallet/);

  await get(u.coord, '/records/export', { status: 'BAD' }).expect(400);
  await get(u.dina, '/records/export').expect(403);

  // A student name typed as a formula is exported as text.
  await User.updateOne({ _id: u.omar._id }, { full_name: '=cmd()' });
  await FinancialRecord.updateOne({ _id: rec.gateway._id }, { student_name: '=cmd()' });
  const csv = (await get(u.coord, '/records/export', { q: '54-2002' }).expect(200)).text;
  assert.match(csv, /,'=cmd\(\),/);
});

test('recordPayment / recordDeferredCharge reject bad input from the payment flow', async () => {
  await assert.rejects(finance.recordPayment({ requestId: req.gateway._id, method: 'CASH', transactionReference: 'x' }), { status: 400 });
  await assert.rejects(finance.recordPayment({ requestId: req.gateway._id, method: 'WALLET' }), { status: 400 }); // paid needs a reference
  await assert.rejects(finance.recordPayment({ requestId: 'nope', method: 'WALLET', transactionReference: 'y' }), { status: 404 });
  await assert.rejects(finance.recordDeferredCharge({ requestId: req.gateway._id }), { status: 400 });
  await assert.rejects(finance.recordPayment({ requestId: req.gateway._id, method: 'GATEWAY', transactionReference: 'gw_ok_7781' }),
    { code: 11000 }); // the same gateway reference cannot be recorded twice
});

// ---- Req 102 "cancelled request" + Req 120: the Advisor asks, the Coordinator is notified and acts ----
test('Req 102/120: the student\'s Advisor asks for a paid request to be cancelled; Coordinators are notified and refund it', async () => {
  await makeUser('otherAdv', 'Other Advisor', 'ADVISOR');
  await makeRequest('toCancel', u.omar, 'EH-2026-0009', [course('CSEN903', 2, false, 'PENDING')], 'PAID');
  const paid = await finance.recordPayment({ requestId: req.toCancel._id, method: 'GATEWAY', transactionReference: 'gw_cancel_01', by: u.omar._id });
  const path = `${BASE}/requests/${req.toCancel._id}/reversal-request`;
  const ask = (user, reason) => request(app).post(path).set(auth(user)).send({ reason });

  // who may ask
  await request(app).get(path).set(auth(u.coord)).expect(403); //    Coordinators act on it, they do not ask
  await ask(u.otherAdv, 'Not my student').expect(403); //            only the student's (requesting or assigned) Advisor
  await ask(u.omar, 'student').expect(403);
  const before = await request(app).get(path).set(auth(u.advisor)).expect(200);
  assert.equal(before.body.can_request, true);
  assert.equal(before.body.action, 'REFUND');
  await ask(u.advisor, '').expect(400); //                            a reason is required

  const res = await ask(u.advisor, 'Student withdrew from the course').expect(201);
  assert.equal(res.body.can_request, false);
  assert.equal(res.body.pending.reason, 'Student withdrew from the course');
  await ask(u.advisor, 'again').expect(409); //                        only once

  // Req 120: every Coordinator gets one notification that needs action
  const notes = await Notification.find({ user_id: u.coord._id, message: /asked to cancel extra-hours request EH-2026-0009/ }).lean();
  assert.equal(notes.length, 1);
  assert.match(notes[0].message, /refund the payment of EGP 1600\.00/);

  // the record is flagged and can be filtered; the dashboard lists it as waiting for the Coordinator
  const flagged = await get(u.coord, '/records', { reversalRequested: 'true' }).expect(200);
  assert.deepEqual(flagged.body.records.map((r) => r.id), [paid._id]);
  assert.equal(flagged.body.records[0].reversal_requested, true);
  const details = await get(u.coord, `/records/${paid._id}`).expect(200);
  assert.equal(details.body.reversal_requested_by, 'Amr');
  const dash = await request(app).get('/api/dashboard/pending-work').set(auth(u.coord)).expect(200);
  const reversalGroup = dash.body.groups.requestType.find((g) => g.key === 'FINANCIAL_REVERSAL');
  assert.equal(reversalGroup?.count, 1, 'the dashboard counts the reversal request');
  const omarRow = dash.body.students.find((s) => s.studentId === '54-2002');
  assert.ok(omarRow.requests.some((r) => r.type === 'FINANCIAL_REVERSAL' && r.id === paid._id && r.reference === 'EH-2026-0009'));

  // the Coordinator refunds it: the request is no longer waiting, and the Advisor sees it done
  await reverse(u.coord, paid._id, 'Student withdrew from the course').expect(200);
  assert.equal((await get(u.coord, '/records', { reversalRequested: 'true' }).expect(200)).body.total, 0);
  const after = await request(app).get(path).set(auth(u.advisor)).expect(200);
  assert.equal(after.body.can_request, false);
  assert.equal(after.body.completed.type, 'REFUND');
  await ask(u.advisor, 'once more').expect(409); //                     nothing left to cancel
});

test('Req 102/120: a failed or unsettled request cannot be cancelled this way; an assigned Advisor may ask for a deferred one', async () => {
  await makeRequest('unpaid', u.omar, 'EH-2026-0010', [course('CSEN904', 2, false, null)], 'FAILED');
  await finance.recordPayment({ requestId: req.unpaid._id, method: 'GATEWAY', transactionReference: 'gw_fail_02', status: 'FAILED', failureReason: 'Declined' });
  await request(app).post(`${BASE}/requests/${req.unpaid._id}/reversal-request`).set(auth(u.advisor)).send({ reason: 'Nothing was paid' }).expect(409);

  await StudentProfile.updateOne({ _id: u.omar._id }, { assigned_advisor_id: u.otherAdv._id });
  await makeRequest('deferred2', u.omar, 'EH-2026-0011', [course('CSEN905', 2, false, 'PENDING')], 'DEFERRED');
  await finance.recordDeferredCharge({ requestId: req.deferred2._id, installment: { label: 'Spring 2027 installment' } });
  const res = await request(app).post(`${BASE}/requests/${req.deferred2._id}/reversal-request`).set(auth(u.otherAdv))
    .send({ reason: 'Course dropped from the plan' }).expect(201);
  assert.equal(res.body.action, 'CHARGE_CANCELLATION');
  const note = await Notification.findOne({ user_id: u.coord._id, message: /EH-2026-0011/ }).lean();
  assert.match(note.message, /cancel the deferred charge of EGP 1600\.00/);
});
