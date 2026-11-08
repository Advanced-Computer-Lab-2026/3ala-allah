// Table `exit_exam_requests` (Person 7, Req 108, 109, 115).
// An Advisor asks for an exit exam for an advising student whose ONLY remaining failed course cannot be repeated
// before graduation. The Coordinator approves or rejects it with a note. An approved request lets the graduation
// plan (Req 103, 107) leave that one course unassigned: the exit exam replaces it.
const mongoose = require('mongoose');
const { randomUUID } = require('crypto');

const EXIT_EXAM_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'];
// Req 108: why the course cannot be placed in the next Winter, Spring or Summer term.
const EXIT_EXAM_REASONS = ['NOT_OFFERED', 'NO_VALID_PLACEMENT', 'OTHER'];

const historySchema = new mongoose.Schema({
  status: { type: String, enum: EXIT_EXAM_STATUSES, required: true },
  at: { type: Date, default: Date.now },
  by: { type: String, ref: 'User', default: null },
  note: { type: String, trim: true, maxlength: 1000 },
}, { _id: false });

const exitExamRequestSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  request_number: { type: String, required: true, unique: true, trim: true }, // EX-2026-4F7A1C
  student_id: { type: String, ref: 'StudentProfile', required: true },
  course_code: { type: String, required: true, trim: true },
  course_name: { type: String, trim: true },
  credit_hours: { type: Number, min: 0 },
  reason_type: { type: String, enum: EXIT_EXAM_REASONS, required: true },
  explanation: { type: String, trim: true, maxlength: 1000, default: '' }, // required only for OTHER
  requested_by: { type: String, ref: 'User', required: true }, // the Advisor
  status: { type: String, enum: EXIT_EXAM_STATUSES, default: 'PENDING' },
  // Req 109: the Coordinator's decision.
  coordinator_note: { type: String, trim: true, maxlength: 1000, default: null },
  decided_by: { type: String, ref: 'User', default: null },
  decided_at: { type: Date, default: null },
  // true while the request is PENDING or APPROVED; a partial unique index uses it so a student never has two
  // open requests, even if two Advisors submit at the same moment.
  is_open: { type: Boolean, default: true },
  history: { type: [historySchema], default: [] },
}, { collection: 'exit_exam_requests', timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } });

exitExamRequestSchema.index({ student_id: 1 }, { unique: true, partialFilterExpression: { is_open: true }, name: 'one_open_exit_exam_per_student' });
exitExamRequestSchema.index({ status: 1, created_at: -1 });

module.exports = mongoose.models.ExitExamRequest || mongoose.model('ExitExamRequest', exitExamRequestSchema);
module.exports.EXIT_EXAM_STATUSES = EXIT_EXAM_STATUSES;
module.exports.EXIT_EXAM_REASONS = EXIT_EXAM_REASONS;
