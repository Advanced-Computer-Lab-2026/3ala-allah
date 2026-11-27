// Table `extra_hours_financial_records` (Person 9: Req 94, 97-102, 127).
//
// One row per settlement event of an extra-hours request:
//   - a pay-now attempt through the wallet or the sandbox gateway (Paid, Failed or Cancelled), or
//   - a confirmed "add it to my next installment" choice (a deferred charge).
// A request that failed once and was then paid has two rows, so the student's payment history (Req 97) is complete.
// Rows are created only through services/extraHoursFinance.js (recordPayment / recordDeferredCharge), which
// Person 8's payment flow calls. Reversals (Req 102) change the row's status and fill `reversal`; nothing is deleted.
//
// Money is WHOLE PIASTRES, like the wallet. Student id/name are copied in so staff can search and export quickly.
const mongoose = require('mongoose');
const { randomUUID } = require('crypto');

const SETTLEMENT_OPTIONS = ['PAY_NOW', 'NEXT_INSTALLMENT'];
const PAYMENT_METHODS = ['WALLET', 'GATEWAY'];
const RECORD_STATUSES = [
  'PAID', //             pay-now succeeded                       (Req 91)
  'FAILED', //           gateway payment failed                  (Req 93 can retry)
  'CANCELLED', //        gateway payment cancelled by the student (Req 93 can retry)
  'DEFERRED', //         outstanding deferred charge on the next installment (Req 92)
  'REFUNDED', //         paid amount returned to the wallet      (Req 102)
  'CHARGE_CANCELLED', // deferred charge removed from the installment (Req 102)
];

const historySchema = new mongoose.Schema({
  status: { type: String, enum: RECORD_STATUSES, required: true },
  at: { type: Date, default: Date.now },
  by: { type: String, ref: 'User', default: null },
  note: { type: String, trim: true, maxlength: 500 },
}, { _id: false });

const reversalSchema = new mongoose.Schema({
  type: { type: String, enum: ['REFUND', 'CHARGE_CANCELLATION'], required: true },
  amount: { type: Number, required: true, min: 0 }, // piastres
  reason: { type: String, trim: true, maxlength: 500, required: true },
  by: { type: String, ref: 'User', required: true },
  at: { type: Date, default: Date.now },
  wallet_transaction_id: { type: String, default: null }, // REFUND only: the wallet credit
  revoked_hours: { type: Number, default: 0 },
  revoked_courses: [{ type: String }], //  course codes removed from the unprocessed schedule
  kept_courses: [{ type: String }], //     already in a processed schedule: staff must reopen it to remove them
}, { _id: false });

const recordSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() }, // financial_record_id
  request_id: { type: String, ref: 'ExtraHoursRequest', required: true },
  request_number: { type: String, default: null },
  student_id: { type: String, ref: 'StudentProfile', required: true },
  guc_student_id: { type: String, required: true }, // e.g. 53-1001
  student_name: { type: String, required: true },
  amount: { type: Number, required: true, min: 0, validate: Number.isInteger }, // piastres
  settlement_option: { type: String, enum: SETTLEMENT_OPTIONS, required: true },

  // PAY_NOW
  payment_method: { type: String, enum: [...PAYMENT_METHODS, null], default: null },
  transaction_reference: { type: String, trim: true, default: null }, // gateway reference or wallet transaction id
  failure_reason: { type: String, trim: true, maxlength: 300, default: null },

  // NEXT_INSTALLMENT
  deferred_charge_reference: { type: String, trim: true, default: null },
  installment: {
    label: { type: String, trim: true }, // e.g. "Spring 2027 installment"
    due_date: { type: Date },
  },

  status: { type: String, enum: RECORD_STATUSES, required: true },
  record_date: { type: Date, required: true }, // paid / attempted / deferral confirmed — the "relevant date" (Req 98)
  // An Advisor asked for the request to be cancelled and its charge reversed (Req 102 "cancelled request", Req 120).
  // The Coordinator acts on it with reverseRecord; the request stays here as part of the history.
  reversal_request: {
    type: new mongoose.Schema({
      by: { type: String, ref: 'User', required: true },
      at: { type: Date, default: Date.now },
      reason: { type: String, trim: true, maxlength: 500, required: true },
    }, { _id: false }),
    default: null,
  },
  reversal: { type: reversalSchema, default: null },
  history: { type: [historySchema], default: [] },
}, { collection: 'extra_hours_financial_records', timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } });

recordSchema.index({ transaction_reference: 1 }, { unique: true, partialFilterExpression: { transaction_reference: { $type: 'string' } } });
recordSchema.index({ deferred_charge_reference: 1 }, { unique: true, partialFilterExpression: { deferred_charge_reference: { $type: 'string' } } });
recordSchema.index({ student_id: 1, record_date: -1 });
recordSchema.index({ record_date: -1 });

module.exports = mongoose.models.ExtraHoursFinancialRecord || mongoose.model('ExtraHoursFinancialRecord', recordSchema);
module.exports.SETTLEMENT_OPTIONS = SETTLEMENT_OPTIONS;
module.exports.PAYMENT_METHODS = PAYMENT_METHODS;
module.exports.RECORD_STATUSES = RECORD_STATUSES;
