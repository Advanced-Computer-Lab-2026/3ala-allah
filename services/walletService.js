// Req 89 wallet rules. The student can only VIEW the wallet; money moves only through these two
// helpers, which later features call (refund credit when an extra-hours request is declined,
// payment debit when the student pays from the wallet, Req 91).
//   const { creditWallet, debitWallet } = require('../services/walletService');
//   await creditWallet(studentId, 150000, { kind: 'REFUND', related_ref: 'request-123' });
// Amounts are whole piastres. A change is applied only if the balance is still what we read, and
// the new balance and its history row are written in the same update, so two requests at once
// can never overspend or leave the history out of step with the balance.
const Wallet = require('../models/Wallet');
const { HttpError } = require('./httpError');

const MAX_TRIES = 5;

function checkAmount(amount) {
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new HttpError(400, 'The amount must be a positive whole number of piastres.');
  }
}

async function ensureWallet(studentId) {
  if (typeof studentId !== 'string' || !studentId) throw new Error('A student id is needed for a wallet');
  await Wallet.updateOne({ student_id: studentId }, { $setOnInsert: { balance: 0, transactions: [] } }, { upsert: true });
  return Wallet.findOne({ student_id: studentId }).lean();
}

async function applyChange(studentId, { type, kind, amount, related_ref, description }) {
  checkAmount(amount);
  for (let attempt = 0; attempt < MAX_TRIES; attempt += 1) {
    const wallet = await ensureWallet(studentId);
    const after = type === 'CREDIT' ? wallet.balance + amount : wallet.balance - amount;
    if (after < 0) throw new HttpError(409, 'The wallet balance is not enough for this payment.');
    // Returns the updated wallet, or null when the balance changed since we read it (then we retry).
    const updated = await Wallet.findOneAndUpdate(
      { _id: wallet._id, balance: wallet.balance },
      { $set: { balance: after }, $push: { transactions: { type, kind, amount, related_ref, description, balance_after: after, created_at: new Date() } } },
      { returnDocument: 'after' }
    ).lean();
    if (updated) return { balance: updated.balance };
  }
  throw new HttpError(409, 'The wallet is busy. Please try again.');
}

const creditWallet = (studentId, amount, { kind = 'REFUND', related_ref, description } = {}) =>
  applyChange(studentId, { type: 'CREDIT', kind, amount, related_ref, description });

const debitWallet = (studentId, amount, { kind = 'PAYMENT', related_ref, description } = {}) =>
  applyChange(studentId, { type: 'DEBIT', kind, amount, related_ref, description });

const egp = (piastres) => (piastres / 100).toFixed(2);

/** What the student sees: balance plus the history, newest first. */
async function walletView(studentId) {
  const wallet = (await Wallet.findOne({ student_id: studentId }).lean()) || { balance: 0, transactions: [] };
  const rows = [...(wallet.transactions || [])].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  return {
    currency: 'EGP',
    balance: wallet.balance,
    balance_egp: egp(wallet.balance),
    transactions: rows.map((t) => ({
      transaction_id: t._id,
      type: t.type,
      kind: t.kind,
      amount: t.amount,
      amount_egp: egp(t.amount),
      date: t.created_at,
      related_ref: t.related_ref ?? null,
      description: t.description ?? null,
      balance_after: t.balance_after,
      balance_after_egp: egp(t.balance_after),
    })),
  };
}

module.exports = { creditWallet, debitWallet, ensureWallet, walletView };
