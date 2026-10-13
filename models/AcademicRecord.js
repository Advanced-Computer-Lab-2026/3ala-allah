// A student's result in one course. Req 61 reads FAILED / UNATTENDED rows from here.
// Req 54-56 (Person 8) read the same rows: IN_PROGRESS marks a course the student is taking now, and `sitting` tells a
// regular result from a first or second makeup. A row with no `sitting` is a regular one.
const mongoose = require('mongoose');
const { randomUUID } = require('crypto');

const RECORD_STATUSES = ['COMPLETED', 'FAILED', 'UNATTENDED', 'IN_PROGRESS'];
const SITTINGS = ['REGULAR', 'FIRST_MAKEUP', 'SECOND_MAKEUP'];

const academicRecordSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => randomUUID() },
    student_id: { type: String, ref: 'StudentProfile', required: true },
    course_code: { type: String, required: true },
    grade: { type: String },
    semester_taken: { type: String },
    academic_year: { type: String },
    status: { type: String, enum: RECORD_STATUSES, required: true },
    sitting: { type: String, enum: SITTINGS, default: 'REGULAR' },
    // Req 61: a failed/unattended course is mandatory unless an approved removal applies.
    removal_approved: { type: Boolean, default: false },
  },
  { collection: 'academic_records' }
);

academicRecordSchema.index({ student_id: 1, status: 1 });

module.exports = mongoose.models.AcademicRecord || mongoose.model('AcademicRecord', academicRecordSchema);
module.exports.RECORD_STATUSES = RECORD_STATUSES;
module.exports.SITTINGS = SITTINGS;
