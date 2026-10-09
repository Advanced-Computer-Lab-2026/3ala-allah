// SHARED MODEL (schema section 2, Person 4/8). Person 8 ADDS: `sitting` and the 'IN_PROGRESS' status
// (needed to show "current courses" and first/second makeup results - Req 54/55).
// semester_taken holds the season: WINTER | SPRING | SUMMER. academic_year looks like '2025-2026'.
const mongoose = require('mongoose');
const { SEASONS, SITTINGS } = require('../config/academic');

const academicHistorySchema = new mongoose.Schema(
  {
    student_id: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentProfile', required: true, index: true },
    course_code: { type: String, required: true },
    grade: { type: String, default: null }, // null when UNATTENDED or IN_PROGRESS
    semester_taken: { type: String, enum: SEASONS, required: true },
    academic_year: { type: String, required: true, match: /^\d{4}-\d{4}$/ },
    status: { type: String, enum: ['COMPLETED', 'FAILED', 'UNATTENDED', 'IN_PROGRESS'], required: true },
    sitting: { type: String, enum: SITTINGS, default: 'REGULAR' },
  },
  { collection: 'academic_history' }
);
academicHistorySchema.index({ student_id: 1, academic_year: 1 });

module.exports = mongoose.models.AcademicHistory || mongoose.model('AcademicHistory', academicHistorySchema);
