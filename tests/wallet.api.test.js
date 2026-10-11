// End-to-end tests for Req 89 (wallet balance and history), through the real app.
const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { createApp } = require('../app');
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const Wallet = require('../models/Wallet');
const { creditWallet, debitWallet } = require('../services/walletService');
const { createSessions } = require('./helpers/session');

const secret = 'wallet-test-secret-32-characters-minimum';
const app = createApp({ secret, sendResetEmail: async () => {} });
const { signIn, auth } = createSessions(secret);
const get = (url, user) => request(app).get(url).set(auth(user));

let mongo, sara, nour, omar, advisor;

test.before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  const base = { password_hash: 'x' };
  [sara, nour, omar, advisor] = await Promise.all([
    User.create({ ...base, full_name: 'Sara Nabil', guc_email: 'sara.nabil@student.guc.edu.eg', role: 'STUDENT' }),
    User.create({ ...base, full_name: 'Nour Adel', guc_email: 'nour.adel@student.guc.edu.eg', role: 'STUDENT' }),
    User.create({ ...base, full_name: 'Omar Khaled', guc_email: 'omar.khaled@student.guc.edu.eg', role: 'STUDENT' }),
    User.create({ ...base, full_name: 'Amr Hassan', guc_email: 'amr.hassan@guc.edu.eg', role: 'ADVISOR' }),
  ]);
  await StudentProfile.create({ _id: sara._id, guc_student_id: '52-1003', student_type: 'ADVISING', major: 'CS', current_semester: 5 });
  await StudentProfile.create({ _id: nour._id, guc_student_id: '52-1004', student_type: 'ADVISING', major: 'CS', current_semester: 6 });
  await StudentProfile.create({ _id: omar._id, guc_student_id: '56-1001', student_type: 'NORMAL', major: 'CS', current_semester: 3 });
  await Promise.all([sara, nour, omar, advisor].map(signIn));
});

test.after(async () => { await mongoose.disconnect(); await mongo.stop(); });

test('login and the right role are required; normal students and staff are refused', async () => {
  await request(app).get('/api/wallet').expect(401);
  await get('/api/wallet', omar).expect(403); // normal student
  await get('/api/wallet', advisor).expect(403); // staff
});

test('an advising student with no wallet yet sees a zero balance and an empty history', async () => {
  const { body } = await get('/api/wallet', nour).expect(200);
  assert.equal(body.balance, 0);
  assert.equal(body.balance_egp, '0.00');
  assert.deepEqual(body.transactions, []);
});

test('Req 89: history lists refund credits and payment debits with amount, date, reference and resulting balance', async () => {
  await creditWallet(sara._id, 150000, { kind: 'REFUND', related_ref: 'extra-hours-request-7', description: 'Declined request' });
  await new Promise((r) => setTimeout(r, 5));
  await debitWallet(sara._id, 40050, { kind: 'PAYMENT', related_ref: 'payment-9', description: 'Extra hours' });

  const { body } = await get('/api/wallet', sara).expect(200);
  assert.equal(body.currency, 'EGP');
  assert.equal(body.balance, 109950);
  assert.equal(body.balance_egp, '1099.50');
  assert.equal(body.transactions.length, 2);
  const [payment, refund] = body.transactions; // newest first
  assert.deepEqual([payment.type, payment.kind, payment.amount, payment.related_ref, payment.balance_after],
    ['DEBIT', 'PAYMENT', 40050, 'payment-9', 109950]);
  assert.deepEqual([refund.type, refund.kind, refund.amount, refund.related_ref, refund.balance_after],
    ['CREDIT', 'REFUND', 150000, 'extra-hours-request-7', 150000]);
  assert.ok(!Number.isNaN(new Date(payment.date).getTime()));
  assert.equal(payment.amount_egp, '400.50');
});

test('a student sees only their own wallet', async () => {
  const { body } = await get('/api/wallet', nour).expect(200);
  assert.equal(body.balance, 0); // Sara's money is not visible to Nour
  assert.deepEqual(body.transactions, []);
});

test('the wallet cannot go below zero and bad amounts are refused', async () => {
  await assert.rejects(debitWallet(sara._id, 999999999), (e) => e.status === 409);
  for (const bad of [0, -5, 1.5, '100', NaN, undefined]) {
    await assert.rejects(creditWallet(sara._id, bad), (e) => e.status === 400);
  }
  const wallet = await Wallet.findOne({ student_id: sara._id }).lean();
  assert.equal(wallet.balance, 109950); // nothing changed
  assert.equal(wallet.transactions.length, 2);
});

test('simultaneous payments can never overspend, and the history matches the balance', async () => {
  await creditWallet(nour._id, 1000);
  const results = await Promise.allSettled(Array.from({ length: 5 }, () => debitWallet(nour._id, 400)));
  const ok = results.filter((r) => r.status === 'fulfilled').length;
  assert.ok(ok <= 2, `only 2 payments of 400 fit in 1000, but ${ok} succeeded`);
  const wallet = await Wallet.findOne({ student_id: nour._id }).lean();
  assert.ok(wallet.balance >= 0);
  assert.equal(wallet.balance, 1000 - 400 * ok);
  const last = wallet.transactions.at(-1);
  assert.equal(last.balance_after, wallet.balance);
});

test('there is no way for a student to add or spend money through the API', async () => {
  for (const [method, url] of [['post', '/api/wallet/add'], ['post', '/api/wallet/spend'], ['post', '/api/wallet'], ['put', '/api/wallet']]) {
    const res = await request(app)[method](url).set(auth(sara)).send({ amount: 100 });
    assert.ok([403, 404].includes(res.status), `${method} ${url} returned ${res.status}`);
  }
  assert.equal((await Wallet.findOne({ student_id: sara._id }).lean()).balance, 109950);
});
