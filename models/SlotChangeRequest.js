// Table `slot_change_requests` (Req 40-48). An Advising Student asks for ONE lecture, tutorial or lab slot of
// their completed schedule to be changed while it is Ready for Student Review (Req 40). The student cannot
// change the slot themselves: an Advisor or Coordinator approves (choosing the replacement slot) or rejects.
//
// The current slot (and, once approved, the replacement) is also stored as a small snapshot, so the request
// still reads correctly after the offering's slot is edited or the schedule has moved to the new slot.
const mongoose = require('mongoose');
const { randomUUID } = require('crypto');

const SLOT_CHANGE_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN']; // Req 41
const COMPONENT_TYPES = ['LECTURE', 'TUTORIAL', 'LAB'];

const slotSnapshot = new mongoose.Schema({
  group_number: { type: String, trim: true },
  day: { type: String },
  start_time: { type: String }, // "HH:MM", 24-hour
  end_time: { type: String },
  room: { type: String, trim: true },
}, { _id: false });

const slotChangeRequestSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  request_number: { type: String, required: true, unique: true, trim: true }, // SC-2026-4F7A1C
  student_id: { type: String, ref: 'StudentProfile', required: true },
  term_id: { type: String, ref: 'AcademicTerm', default: null },
  schedule_id: { type: String, ref: 'AdvisingSchedule', default: null },
  // Req 40: the request identifies the course, the component type and the current slot.
  offering_id: { type: String, ref: 'CourseOffering', required: true },
  course_code: { type: String, required: true, trim: true },
  course_name: { type: String, trim: true },
  component_type: { type: String, enum: COMPONENT_TYPES, required: true },
  current_slot_id: { type: String, required: true }, // -> course_offerings.groups._id
  current_slot: { type: slotSnapshot, default: null },
  preference_note: { type: String, trim: true, maxlength: 500, default: '' }, // optional: a preferred group or day
  status: { type: String, enum: SLOT_CHANGE_STATUSES, default: 'PENDING' },
  // Req 48: the Advisor's or Coordinator's response. Approval names the exact replacement slot.
  response_note: { type: String, trim: true, maxlength: 1000, default: null },
  replacement_slot_id: { type: String, default: null },
  replacement_slot: { type: slotSnapshot, default: null },
  decided_by: { type: String, ref: 'User', default: null },
  decided_at: { type: Date, default: null },
  withdrawn_at: { type: Date, default: null }, // Req 42
}, { collection: 'slot_change_requests', timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } });

slotChangeRequestSchema.index({ student_id: 1, created_at: -1 });
slotChangeRequestSchema.index({ status: 1, created_at: -1 });

module.exports = mongoose.models.SlotChangeRequest || mongoose.model('SlotChangeRequest', slotChangeRequestSchema);
module.exports.SLOT_CHANGE_STATUSES = SLOT_CHANGE_STATUSES;
module.exports.COMPONENT_TYPES = COMPONENT_TYPES;
