// Table `advising_schedules` (Req 31-33, 49 for Advising Students). The schedule an Advisor or
// Coordinator builds for one Advising Student in one academic term.
//
// Like a standard schedule template (Req 28), it does not copy times: each entry points at slots that
// live in a course offering (Req 22), so a slot change shows up here at once. Whether the student may
// see it is decided by their workflow status (Ready for Student Review onwards), never by this document.
const mongoose = require('mongoose');
const { randomUUID } = require('crypto');

// One course in the schedule, with the offering slots this student attends.
const entrySchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => randomUUID() },
    offering_id: { type: String, ref: 'CourseOffering', required: true },
    course_code: { type: String, required: true, trim: true },
    course_name: { type: String, trim: true },
    slot_ids: [{ type: String }], // -> course_offerings.groups._id
  },
  { _id: false }
);

const advisingScheduleSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => randomUUID() }, // advising_schedule_id
    student_id: { type: String, ref: 'StudentProfile', required: true },
    term_id: { type: String, ref: 'AcademicTerm', required: true },
    entries: [entrySchema],
    created_by: { type: String, ref: 'User', default: null },
  },
  { collection: 'advising_schedules', timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

// One schedule per Advising Student per term.
advisingScheduleSchema.index({ student_id: 1, term_id: 1 }, { unique: true });

module.exports = mongoose.models.AdvisingSchedule || mongoose.model('AdvisingSchedule', advisingScheduleSchema);
