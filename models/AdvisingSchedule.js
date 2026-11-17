// Table `advising_schedules` (Req 31-33, 49 for Advising Students). The schedule an Advisor or
// Coordinator builds for one Advising Student in one academic term.
//
// Like a standard schedule template (Req 28), it does not copy times: each entry points at slots that
// live in a course offering (Req 22), so a slot change shows up here at once. Whether the student may
// see it is decided by their workflow status (Ready for Student Review onwards), never by this document.
//
// Sprint 2, Person 4 (Req 62, 71-74, 79, 80) builds the draft; Person 5 (Req 75-78, 81, 82) assigns its slots
// and processes / reopens it. Both share this one model: see INTEGRATION-DRAFTS.md.
const mongoose = require('mongoose');
const { randomUUID } = require('crypto');

// One course in the schedule, with the offering slots this student attends.
const entrySchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => randomUUID() },
    offering_id: { type: String, ref: 'CourseOffering', required: true },
    course_code: { type: String, required: true, trim: true },
    course_name: { type: String, trim: true },
    slot_ids: [{ type: String }], // -> course_offerings.groups._id (Person 5 assigns them, Req 76-78)
    // Person 4: set by the mandatory-course selection (Req 63, Person 3). A mandatory course cannot be removed with
    // Req 72; it leaves the schedule only through an approved removal request (Req 64-69).
    mandatory: { type: Boolean, default: false },
    added_by: { type: String, ref: 'User', default: null },
    added_at: { type: Date, default: null },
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
    // Person 4 (Req 74): the Advisor's working notes, and who saved the draft last. `version` goes up by one on every
    // change, so two people editing the same draft cannot overwrite each other (send it back, get 409 if stale).
    notes: { type: String, trim: true, maxlength: 1000, default: '' },
    last_saved_at: { type: Date, default: null },
    last_saved_by: { type: String, ref: 'User', default: null },
    version: { type: Number, default: 0 },
  },
  { collection: 'advising_schedules', timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

// One schedule per Advising Student per term.
advisingScheduleSchema.index({ student_id: 1, term_id: 1 }, { unique: true });

module.exports = mongoose.models.AdvisingSchedule || mongoose.model('AdvisingSchedule', advisingScheduleSchema);
