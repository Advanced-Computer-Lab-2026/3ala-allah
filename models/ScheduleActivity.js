// P6: immutable snapshots of successful process/reopen actions, not academic grades.
const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const schema = new mongoose.Schema({
  _id: { type: String, default: randomUUID },
  student_id: { type: String, required: true, immutable: true },
  student_number: { type: String, required: true, immutable: true },
  term_id: { type: String, required: true, immutable: true },
  schedule_id: { type: String, required: true, immutable: true },
  schedule_version: { type: Number, required: true, immutable: true },
  action_type: { type: String, enum: ['SCHEDULE_PROCESSED', 'SCHEDULE_REOPENED'], required: true, immutable: true },
  staff_id: { type: String, required: true, immutable: true },
  staff_name: { type: String, required: true, immutable: true },
  staff_email: { type: String, required: true, immutable: true },
  staff_role: { type: String, required: true, immutable: true },
  reason: { type: String, default: '', immutable: true },
}, { collection: 'schedule_activities', timestamps: { createdAt: 'created_at', updatedAt: false } });
schema.index({ student_id: 1, created_at: -1 });
module.exports = mongoose.models.ScheduleActivity || mongoose.model('ScheduleActivity', schema);
