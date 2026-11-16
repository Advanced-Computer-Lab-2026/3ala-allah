const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');

const schema = new mongoose.Schema({
  _id: { type: String, default: randomUUID },
  kind: { type: String, enum: ['SWAP', 'SLOT_CHANGE'], required: true },
  student_id: { type: String, required: true },
  term_id: { type: String, required: true },
  status: { type: String, enum: ['Open', 'Completed', 'Expired', 'Withdrawn', 'Pending', 'Approved', 'Rejected'], required: true },
  source_template_id: String,
  desired_template_ids: [String],
  desired_groups: [String],
  current_schedule: mongoose.Schema.Types.Mixed,
  partner_id: String,
  offering_id: String,
  course_code: String,
  component_type: String,
  current_slot: mongoose.Schema.Types.Mixed,
  preference: String,
  response: String,
  replacement_slot: mongoose.Schema.Types.Mixed,
  // Req 48: who approved or rejected a slot-change request, and when.
  decided_by: String,
  decided_at: Date,
}, { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } });

schema.index({ student_id: 1, kind: 1 }, { unique: true, partialFilterExpression: { status: 'Open' } });
schema.index({ kind: 1, term_id: 1, status: 1 });
module.exports = mongoose.model('ScheduleRequest', schema);
