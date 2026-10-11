// Table `wallets` (Req 89, Person 7). One wallet per Advising Student. Money is stored as WHOLE PIASTRES
// (100 piastres = 1 EGP), never as decimals, so adding and subtracting cannot drift.
// The history sits inside the wallet document, so a balance change and its history row are ONE atomic write.
// Other features change a wallet only through services/walletService.js (creditWallet / debitWallet).
const mongoose = require('mongoose');
const { randomUUID } = require('crypto');

const TRANSACTION_TYPES = ['CREDIT', 'DEBIT']; // CREDIT = refund into the wallet, DEBIT = payment out of it

const transactionSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() }, // transaction_id
  type: { type: String, enum: TRANSACTION_TYPES, required: true },
  amount: { type: Number, required: true, min: 1, validate: Number.isInteger }, // piastres
  balance_after: { type: Number, required: true, min: 0 }, //                      piastres
  related_type: { type: String, trim: true }, //  e.g. 'REFUND_REQUEST', 'PAYMENT'
  related_id: { type: String, trim: true }, //    id of that request or payment
  description: { type: String, trim: true, maxlength: 300 },
  created_at: { type: Date, default: Date.now },
}, { _id: false });

const walletSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() }, // wallet_id
  student_id: { type: String, ref: 'StudentProfile', required: true, unique: true }, // = users.user_id
  balance: { type: Number, default: 0, min: 0, validate: Number.isInteger }, // piastres
  version: { type: Number, default: 0 }, // bumped on every change; lets two simultaneous changes detect each other
  transactions: [transactionSchema],
}, { collection: 'wallets', timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } });

module.exports = mongoose.models.Wallet || mongoose.model('Wallet', walletSchema);
module.exports.TRANSACTION_TYPES = TRANSACTION_TYPES;
