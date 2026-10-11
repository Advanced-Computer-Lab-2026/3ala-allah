// A student's result in one course. Req 61 reads FAILED / UNATTENDED rows from here.
// Shared by Person 4 (Req 61) and Person 8 (Req 54-56 history and transcript): one model, one collection.
const mongoose = require('mongoose');
const { randomUUID } = require('crypto');

// IN_PROGRESS = a course the student is taking this term (Req 54 "current courses"). Person 8.
const RECORD_STATUSES = ['COMPLETED', 'FAILED', 'UNATTENDED', 'IN_PROGRESS'];
// Req 55: the transcript shows regular, first-makeup and second-makeup results. Person 8.
const { SITTINGS } = require('../services/academicConfig');

const academicRecordSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => randomUUID() },
    student_id: { type: String, ref: 'StudentProfile', required: true },
    course_code: { type: String, required: true },
    grade: { type: String },
    semester_taken: { type: String }, // season: WINTER | SPRING | SUMMER
    academic_year: { type: String }, // e.g. '2025-2026'
    sitting: { type: String, enum: SITTINGS, default: 'REGULAR' },
    status: { type: String, enum: RECORD_STATUSES, required: true },
    // Req 61: a failed/unattended course is mandatory unless an approved removal applies.
    removal_approved: { type: Boolean, default: false },
  },
  { collection: 'academic_records' }
);

academicRecordSchema.index({ student_id: 1, status: 1 });

module.exports = mongoose.models.AcademicRecord || mongoose.model('AcademicRecord', academicRecordSchema);
module.exports.RECORD_STATUSES = RECORD_STATUSES;
module.exports.SITTINGS = SITTINGS;
