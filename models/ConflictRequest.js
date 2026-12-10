// Sprint 3, Feature 5: One-Time Conflict Request. Table `conflict_requests`.
// A student asks to miss ONE class session on ONE date (e.g. an evaluation in another course at the same time),
// with proof, and asks to attend another group's session that week, get a make-up session, or be excused.
// Unlike a slot change (Req 40-48), the regular schedule never changes.
const mongoose = require('mongoose');
const { randomUUID } = require('crypto');

const REASON_TYPES = ['EVALUATION', 'EXAM', 'MEDICAL', 'OTHER'];
const REQUESTED_ACTIONS = ['ATTEND_OTHER_GROUP', 'MAKEUP_SESSION', 'EXCUSED_ABSENCE'];
const STATUSES = ['Pending', 'Approved', 'Rejected', 'Withdrawn'];

// A copy of the class as it was when the request was made, so the request still reads correctly later.
const slotSnapshot = {
  slot_id: { type: String, required: true },
  type: { type: String, required: true },
  group_number: { type: String, required: true },
  day: { type: String, required: true },
  start_time: { type: String, required: true },
  end_time: { type: String, required: true },
  room: { type: String },
};

const conflictRequestSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => randomUUID() }, // conflict_request_id
    student_id: { type: String, ref: 'User', required: true },
    student_type: { type: String, enum: ['NORMAL', 'ADVISING'], required: true },
    term_id: { type: String, ref: 'AcademicTerm', required: true },
    offering_id: { type: String, ref: 'CourseOffering', required: true },
    course_code: { type: String, required: true },
    course_name: { type: String },
    slot: { type: new mongoose.Schema(slotSnapshot, { _id: false }), required: true },
    session_date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ }, // the one date it applies to
    reason_type: { type: String, enum: REASON_TYPES, required: true },
    reason_details: { type: String, required: true, trim: true, maxlength: 500 },
    requested_action: { type: String, enum: REQUESTED_ACTIONS, required: true },
    // Only for ATTEND_OTHER_GROUP: the other group's session the student will attend instead, and its date.
    alternative: { type: new mongoose.Schema({ ...slotSnapshot, date: { type: String, required: true } }, { _id: false }), default: null },
    evidence: {
      file_name: { type: String, required: true },
      mime_type: { type: String, required: true },
      size_bytes: { type: Number, required: true },
    },
    evidence_data: { type: Buffer, required: true, select: false }, // the proof itself; only sent by GET /:id/evidence
    status: { type: String, enum: STATUSES, default: 'Pending' },
    reviewer_id: { type: String, ref: 'User', default: null },
    decision_note: { type: String, trim: true, maxlength: 500, default: '' },
    decided_at: { type: Date, default: null },
  },
  { collection: 'conflict_requests', timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

conflictRequestSchema.index({ student_id: 1, created_at: -1 });
conflictRequestSchema.index({ status: 1, created_at: -1 });

module.exports = mongoose.models.ConflictRequest || mongoose.model('ConflictRequest', conflictRequestSchema);
module.exports.REASON_TYPES = REASON_TYPES;
module.exports.REQUESTED_ACTIONS = REQUESTED_ACTIONS;
module.exports.STATUSES = STATUSES;
