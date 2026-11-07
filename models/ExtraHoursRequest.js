// Table `extra_hours_requests` (Req 83-96 belong to Person 8; Person 9 reads them for Req 94, 97-102, 127).
//
// Person 9 created this file because the financial records need a request to point at and Person 8's branch did
// not exist yet. It holds only the fields the financial records use. Person 8: KEEP the field names below and add
// your own (eligibility checks, decision note, gateway session, ...) — nothing here should need renaming.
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
}, { collection: 'extra_hours_requests', timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } });

extraHoursRequestSchema.index({ student_id: 1, created_at: -1 });

module.exports = mongoose.models.ExtraHoursRequest || mongoose.model('ExtraHoursRequest', extraHoursRequestSchema);
module.exports.REQUEST_STATUSES = REQUEST_STATUSES;
module.exports.ADDITION_STATUSES = ADDITION_STATUSES;
