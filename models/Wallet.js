// Table `wallets` (Req 89, owned by Person 7). One wallet per advising student.
// All money is stored as whole piastres (integers), so balances never suffer rounding errors.
// Every change appends one row to `transactions` with the balance it produced, so the history
// can always be replayed. Use services/walletService.js to change a wallet; never write to it directly.
const mongoose = require('mongoose');
const { randomUUID } = require('crypto');

const TRANSACTION_KINDS = ['REFUND', 'PAYMENT'];

const transactionSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => randomUUID() }, // transaction_id
    type: { type: String, enum: ['CREDIT', 'DEBIT'], required: true }, // CREDIT = money in, DEBIT = money out
    kind: { type: String, enum: TRANSACTION_KINDS, required: true }, //  REFUND credit / PAYMENT debit
    amount: { type: Number, required: true, min: 1, validate: Number.isInteger }, // piastres
    related_ref: { type: String, trim: true }, // the extra-hours request or payment this belongs to
    description: { type: String, trim: true, maxlength: 300 },
    balance_after: { type: Number, required: true, min: 0 }, // wallet balance right after this row
    created_at: { type: Date, default: Date.now },
  },
);

const walletSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => randomUUID() }, // wallet_id
    student_id: { type: String, ref: 'StudentProfile', required: true, unique: true }, // = users.user_id
    balance: { type: Number, default: 0, min: 0, validate: Number.isInteger }, // piastres
    currency: { type: String, default: 'EGP' },
    transactions: [transactionSchema],
  },
  { collection: 'wallets', timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

module.exports = mongoose.models.Wallet || mongoose.model('Wallet', walletSchema);
module.exports.TRANSACTION_KINDS = TRANSACTION_KINDS;
