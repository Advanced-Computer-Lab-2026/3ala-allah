// Table `extra_hours_requests` (Req 83-96 belong to Person 8; Person 9 reads them for Req 94, 97-102, 127).
//
// Person 9 created this file because the financial records need a request to point at; it held only the fields the
// financial records use. Person 8 (Sprint 2, Req 83-96) EXTENDED it: every Person 9 field keeps its name and meaning, the
// fields marked "P8" below were added for the request / approval / payment flow (services/extraHours*.js).
//
// Money is WHOLE PIASTRES (100 piastres = 1 EGP), the same as the wallet (Req 89).
const mongoose = require('mongoose');
const { randomUUID } = require('crypto');

// Req 95 statuses. The first four are the Coordinator decision part, the rest the settlement part.
const REQUEST_STATUSES = [
  'PENDING_APPROVAL', 'REJECTED', 'WITHDRAWN', // before / instead of approval (Req 87, 96)
  'AWAITING_PAYMENT_CHOICE', //                  approved, student has not settled yet (Req 90)
  'PAID', 'DEFERRED', 'FAILED', //               Req 91, 92, 93 (FAILED = last gateway attempt failed)
  'CANCELLED', 'REFUNDED', //                    Req 102 (deferred charge cancelled / paid amount refunded)
];

// What happened to a course this request adds to the student's schedule.
//   PENDING  added after payment/deferral, the schedule has not been processed yet  -> revoked on reversal
//   APPLIED  the schedule was processed with it                                      -> kept; staff reopen the schedule
//   REVOKED  removed by a refund / deferred-charge cancellation (Req 102)
const ADDITION_STATUSES = ['PENDING', 'APPLIED', 'REVOKED'];

const courseSchema = new mongoose.Schema({
  course_code: { type: String, required: true, trim: true },
  course_name: { type: String, trim: true },
  credit_hours: { type: Number, required: true, min: 1 },
  repeated: { type: Boolean, default: false }, //               repeated course: EGP 1,000 / hour, new course: EGP 800 / hour
  price_per_hour: { type: Number, required: true, min: 0 }, //  piastres
  subtotal: { type: Number, required: true, min: 0 }, //        piastres = credit_hours * price_per_hour
  offering_id: { type: String, ref: 'CourseOffering', default: null }, // the offering the course is added from
  schedule_addition: { type: String, enum: [...ADDITION_STATUSES, null], default: null }, // null = not added yet
}, { _id: false });

const historySchema = new mongoose.Schema({
  status: { type: String, enum: REQUEST_STATUSES, required: true },
  at: { type: Date, default: Date.now },
  by: { type: String, ref: 'User', default: null },
  note: { type: String, trim: true, maxlength: 500 },
}, { _id: false });

// P8: how the student settles an approved request (Req 90-92). PAY_NOW = wallet or sandbox gateway.
const SETTLEMENT_OPTIONS = ['PAY_NOW', 'NEXT_INSTALLMENT'];
const PAYMENT_METHODS = ['WALLET', 'GATEWAY'];
// P8: one attempt at the sandbox payment gateway (Req 91, 93). The gateway page collects the card details, never this
// platform, so there is deliberately no field for a card number, CVV or gateway password anywhere in this model.
const GATEWAY_SESSION_STATUSES = ['OPEN', 'SUCCEEDED', 'DECLINED', 'CANCELLED'];
const gatewaySessionSchema = new mongoose.Schema({
  session_id: { type: String, required: true },
  reference: { type: String, required: true }, //          the gateway's transaction reference, e.g. gw_sbx_1a2b3c4d5e6f
  status: { type: String, enum: GATEWAY_SESSION_STATUSES, default: 'OPEN' },
  created_at: { type: Date, default: Date.now },
  completed_at: { type: Date, default: null },
  failure_reason: { type: String, trim: true, maxlength: 300, default: null },
}, { _id: false });

const extraHoursRequestSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() }, // request_id
  request_number: { type: String, unique: true, sparse: true, trim: true }, // human-readable, e.g. EH-2026-0001
  student_id: { type: String, ref: 'StudentProfile', required: true },
  advisor_id: { type: String, ref: 'User', default: null }, //       requesting Advisor
  term_id: { type: String, ref: 'AcademicTerm', default: null },
  courses: { type: [courseSchema], default: [] },
  total_hours: { type: Number, required: true, min: 0 },
  total_amount: { type: Number, required: true, min: 0 }, // piastres
  status: { type: String, enum: REQUEST_STATUSES, default: 'PENDING_APPROVAL' },
  extra_hours_active: { type: Boolean, default: false }, //  true once paid or deferred (Req 91, 92); false after reversal
  history: { type: [historySchema], default: [] },

  // ---- P8 (Req 83-96) ----
  reason: { type: String, trim: true, maxlength: 500, default: null }, //   the Advisor's optional justification (Req 83)
  eligibility: { type: mongoose.Schema.Types.Mixed, default: null }, //     the eligibility checks as they were when requested (Req 84)
  decision: { //                                                            the Coordinator's decision (Req 87)
    result: { type: String, enum: ['APPROVED', 'REJECTED', null], default: null },
    note: { type: String, trim: true, maxlength: 500, default: null },
    by: { type: String, ref: 'User', default: null },
    at: { type: Date, default: null },
  },
  payment_choice: { type: String, enum: [...SETTLEMENT_OPTIONS, null], default: null }, // Req 90: picked, NOT confirmed yet
  settlement_option: { type: String, enum: [...SETTLEMENT_OPTIONS, null], default: null }, // confirmed by a payment or a deferral
  payment_method: { type: String, enum: [...PAYMENT_METHODS, null], default: null },
  installment: { label: { type: String, trim: true }, due_date: { type: Date } }, //          Req 92: the installment charged
  gateway_sessions: { type: [gatewaySessionSchema], default: [] },
  // true while the request still needs somebody to act: waiting for the Coordinator, or waiting for the student to
  // settle (including after a failed / cancelled gateway attempt). At most ONE open request per student per term.
  is_open: { type: Boolean, default: false },
  // Set for a moment while a payment is being applied, so a double click can never charge twice.
  payment_lock: { type: { at: Date, by: String, method: String, _id: false }, default: null },
  // The workflow action that puts the student's status back if the request is rejected or withdrawn.
  workflow_restore: { type: String, default: null },
}, { collection: 'extra_hours_requests', timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } });

extraHoursRequestSchema.index({ student_id: 1, created_at: -1 });
// P8: one open request per student per term (two Advisors clicking at the same moment cannot both succeed).
extraHoursRequestSchema.index({ student_id: 1, term_id: 1 }, { unique: true, partialFilterExpression: { is_open: true }, name: 'one_open_request_per_student_term' });
extraHoursRequestSchema.index({ status: 1, created_at: -1 });
extraHoursRequestSchema.index({ advisor_id: 1, created_at: -1 });

module.exports = mongoose.models.ExtraHoursRequest || mongoose.model('ExtraHoursRequest', extraHoursRequestSchema);
module.exports.REQUEST_STATUSES = REQUEST_STATUSES;
module.exports.ADDITION_STATUSES = ADDITION_STATUSES;
module.exports.SETTLEMENT_OPTIONS = SETTLEMENT_OPTIONS;
module.exports.PAYMENT_METHODS = PAYMENT_METHODS;
module.exports.GATEWAY_SESSION_STATUSES = GATEWAY_SESSION_STATUSES;
