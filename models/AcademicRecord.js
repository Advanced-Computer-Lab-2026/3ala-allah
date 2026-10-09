// Table `academic_records` — one row per course attempt (Req 54, 55, 56, 59, 61).
// A course failed in Winter and passed in the first makeup is TWO rows:
//   { attempt: 'REGULAR', status: 'FAILED' } and { attempt: 'FIRST_MAKEUP', status: 'COMPLETED' }.
// Courses the student is taking right now are rows with status 'IN_PROGRESS' (no grade yet).
const mongoose = require('mongoose');
const { randomUUID } = require('crypto');

const SEASONS = ['WINTER', 'SPRING', 'SUMMER'];
const ATTEMPTS = ['REGULAR', 'FIRST_MAKEUP', 'SECOND_MAKEUP'];
const RECORD_STATUSES = ['COMPLETED', 'FAILED', 'UNATTENDED', 'IN_PROGRESS'];

const academicRecordSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => randomUUID() }, // record_id
    student_id: { type: String, ref: 'StudentProfile', required: true }, // -> student_profiles.student_id
    course_code: { type: String, required: true, trim: true },
    academic_year: { type: String, required: true, match: /^\d{4}\/\d{4}$/ }, // "2025/2026"
    season: { type: String, enum: SEASONS, required: true },
    attempt: { type: String, enum: ATTEMPTS, default: 'REGULAR' },
    semester_number: { type: Number }, // the student's semester when it was taken
    grade_letter: { type: String }, // "A+" ... "F", "FA" (absent); empty while IN_PROGRESS
    grade_points: { type: Number, min: 0.7, max: 5.0 }, // GUC scale: 0.7 best, 5.0 fail
    status: { type: String, enum: RECORD_STATUSES, required: true },
  },
  { collection: 'academic_records', timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

academicRecordSchema.index({ student_id: 1, academic_year: 1 });
academicRecordSchema.index({ student_id: 1, course_code: 1 });

module.exports =
  mongoose.models.AcademicRecord || mongoose.model('AcademicRecord', academicRecordSchema);
module.exports.SEASONS = SEASONS;
module.exports.ATTEMPTS = ATTEMPTS;
module.exports.RECORD_STATUSES = RECORD_STATUSES;
