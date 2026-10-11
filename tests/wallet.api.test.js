// End-to-end tests for Req 89 (Person 7): an Advising Student views their wallet balance and history.
// Also covers walletService, which refund and payment features call to change a wallet.
const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { createApp } = require('../app');
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const Wallet = require('../models/Wallet');
const { creditWallet, debitWallet, getWalletView } = require('../services/walletService');
const { createSessions } = require('./helpers/session');

const secret = 'wallet-test-secret-32-characters-minimum-x';
const app = createApp({ secret, sendResetEmail: async () => {} });
const { signIn, auth } = createSessions(secret);
const get = (user) => request(app).get('/api/wallet').set(user ? auth(user) : {});

let mongo; let dina; let ali; let nora; let advisor;

async function makeUser(name, role, type) {
  const user = await User.create({ full_name: name, guc_email: `${name.toLowerCase()}@guc.edu.eg`, password_hash: 'x', role });
  if (type) await StudentProfile.create({ _id: user._id, guc_student_id: `64-${Math.floor(10000 + Math.random() * 89999)}`, student_type: type, major: 'CS', current_semester: 5 });
  await signIn(user);
  return user;
}

test.before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  dina = await makeUser('Dina', 'STUDENT', 'ADVISING');
  ali = await makeUser('Ali', 'STUDENT', 'ADVISING');
  nora = await makeUser('Nora', 'STUDENT', 'NORMAL');
  advisor = await makeUser('Amr', 'ADVISOR');
});

test.after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

test('a login is required, and only Advising Students have a wallet', async () => {
  await get().expect(401);
  await get(nora).expect(403); // normal student
  await get(advisor).expect(403); // staff
});

test('an Advising Student with no wallet yet sees a balance of 0 and an empty history', async () => {
  const res = await get(dina).expect(200);
  assert.equal(res.body.balance, 0);
  assert.equal(res.body.balance_egp, '0.00');
  assert.equal(res.body.currency, 'EGP');
  assert.deepEqual(res.body.transactions, []);
});

test('Req 89: the history shows refund credits and payment debits with amount, date, related item and resulting balance', async () => {
  await creditWallet(dina._id, 50000, { related_type: 'REFUND_REQUEST', related_id: 'R-1', description: 'Dropped course refund' });
  await debitWallet(dina._id, 12050, { related_type: 'PAYMENT', related_id: 'P-9', description: 'Extra hours' });
  const res = await get(dina).expect(200);
  assert.equal(res.body.balance, 37950);
  assert.equal(res.body.balance_egp, '379.50');
  const [newest, oldest] = res.body.transactions; // newest first
  assert.equal(newest.type, 'DEBIT');
  assert.equal(newest.kind, 'Payment debit');
  assert.equal(newest.amount, 12050);
  assert.equal(newest.amount_egp, '120.50');
  assert.equal(newest.related_type, 'PAYMENT');
  assert.equal(newest.related_id, 'P-9');
  assert.equal(newest.balance_after, 37950);
  assert.ok(!Number.isNaN(Date.parse(newest.date)));
  assert.equal(oldest.type, 'CREDIT');
  assert.equal(oldest.kind, 'Refund credit');
  assert.equal(oldest.related_id, 'R-1');
  assert.equal(oldest.balance_after, 50000);
});

test('a student sees only their own wallet', async () => {
  const res = await get(ali).expect(200);
  assert.equal(res.body.balance, 0);
  assert.deepEqual(res.body.transactions, []);
});

test('a payment larger than the balance is refused and changes nothing', async () => {
  await creditWallet(ali._id, 1000);
  await assert.rejects(debitWallet(ali._id, 1001), (e) => e.status === 409 && /Insufficient/.test(e.message));
  const view = await getWalletView(ali._id);
  assert.equal(view.balance, 1000);
  assert.equal(view.transactions.length, 1);
});

test('amounts must be positive whole piastres', async () => {
  for (const bad of [0, -5, 10.5, '100', null, NaN]) {
    await assert.rejects(creditWallet(ali._id, bad), (e) => e.status === 400, `credit ${bad}`);
    await assert.rejects(debitWallet(ali._id, bad), (e) => e.status === 400, `debit ${bad}`);
  }
});

test('simultaneous changes are never lost: the balance equals the sum and every change is in the history', async () => {
  const sam = await makeUser('Sam', 'STUDENT', 'ADVISING');
  await Promise.all(Array.from({ length: 8 }, (_, i) => creditWallet(sam._id, 100 + i)));
  const view = await getWalletView(sam._id);
  const expected = Array.from({ length: 8 }, (_, i) => 100 + i).reduce((a, b) => a + b, 0);
  assert.equal(view.balance, expected);
  assert.equal(view.transactions.length, 8);
  // Each history row's balance_after is a real running total, so no two rows share one.
  assert.equal(new Set(view.transactions.map((t) => t.balance_after)).size, 8);
  assert.equal(Math.max(...view.transactions.map((t) => t.balance_after)), expected);
});

test('two payments at once cannot spend the same money twice', async () => {
  const kim = await makeUser('Kim', 'STUDENT', 'ADVISING');
  await creditWallet(kim._id, 1000);
  const results = await Promise.allSettled([debitWallet(kim._id, 700), debitWallet(kim._id, 700)]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(results.filter((r) => r.status === 'rejected').length, 1);
  const stored = await Wallet.findOne({ student_id: kim._id }).lean();
  assert.equal(stored.balance, 300);
});
