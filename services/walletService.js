// Req 89 (Person 7): the wallet of an Advising Student. Other features (refunds, payments) call these two functions;
// they never write the wallet themselves.
//   const { creditWallet, debitWallet } = require('../services/walletService');
//   await creditWallet(studentId, 25000, { related_type: 'REFUND_REQUEST', related_id: id, description: 'Course dropped' });
// Amounts are WHOLE PIASTRES. A change is one atomic update of the wallet document that also checks nobody else
// changed it in between (`version`); if someone did, it re-reads and tries again.
const Wallet = require('../models/Wallet');
const { HttpError } = require('./httpError');

const egp = (piastres) => (piastres / 100).toFixed(2);

function checkAmount(amount) {
  if (!Number.isInteger(amount) || amount <= 0) throw new HttpError(400, 'The amount must be a positive whole number of piastres.');
}

async function change(studentId, type, amount, ref = {}) {
  checkAmount(amount);
  const sid = String(studentId);
  await Wallet.init(); // the unique index on student_id must exist before wallets are created concurrently
  await Wallet.updateOne({ student_id: sid }, { $setOnInsert: { student_id: sid, balance: 0, version: 0 } }, { upsert: true })
    .catch((e) => { if (e.code !== 11000) throw e; }); // two first-time changes at once: the other one created it

  for (let attempt = 0; attempt < 25; attempt += 1) {
    const wallet = await Wallet.findOne({ student_id: sid }).lean();
    const next = type === 'CREDIT' ? wallet.balance + amount : wallet.balance - amount;
    if (next < 0) throw new HttpError(409, 'Insufficient wallet balance.');
    const updated = await Wallet.findOneAndUpdate(
      { _id: wallet._id, version: wallet.version },
      {
        $set: { balance: next },
        $inc: { version: 1 },
        $push: { transactions: {
          type, amount, balance_after: next, created_at: new Date(),
          related_type: ref.related_type, related_id: ref.related_id == null ? undefined : String(ref.related_id),
          description: ref.description,
        } },
      },
      { returnDocument: 'after' }
    ).lean();
    if (updated) return updated;
  }
  throw new HttpError(409, 'The wallet is busy. Please try again.');
}

const creditWallet = (studentId, amount, ref) => change(studentId, 'CREDIT', amount, ref); // refund in
const debitWallet = (studentId, amount, ref) => change(studentId, 'DEBIT', amount, ref); //   payment out

/** What the student sees: balance plus history, newest first. No wallet yet means a balance of 0 and no history. */
async function getWalletView(studentId) {
  const wallet = await Wallet.findOne({ student_id: String(studentId) }).lean();
  const rows = [...(wallet?.transactions || [])].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  return {
    balance: wallet?.balance ?? 0,
    balance_egp: egp(wallet?.balance ?? 0),
    currency: 'EGP',
    transactions: rows.map((t) => ({
      transaction_id: t._id,
      type: t.type,
      kind: t.type === 'CREDIT' ? 'Refund credit' : 'Payment debit',
      amount: t.amount,
      amount_egp: egp(t.amount),
      date: t.created_at,
      related_type: t.related_type ?? null,
      related_id: t.related_id ?? null,
      description: t.description ?? null,
      balance_after: t.balance_after,
      balance_after_egp: egp(t.balance_after),
    })),
  };
}

module.exports = { creditWallet, debitWallet, getWalletView, egp };
