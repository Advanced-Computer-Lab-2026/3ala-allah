// SHARED MODEL (Person 2 owns the base). Person 8 ADDS three fields - flagged in docs/SCHEMA_ADDITIONS.md:
//   advising_reasons, pending_request_types, workflow_updated_at
// _id is the same ObjectId as users._id (schema: student_id PK, FK -> users.user_id).
const mongoose = require('mongoose');
const { ADVISING_REASONS, PENDING_REQUEST_TYPES } = require('../config/academic');

const studentProfileSchema = new mongoose.Schema(
  {
    _id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    guc_student_id: { type: String, required: true, unique: true, index: true }, // e.g. 64-12345
    student_type: { type: String, enum: ['NORMAL', 'ADVISING'], required: true, index: true },
    major: { type: String, index: true },
    current_semester: { type: Number },
    academic_standing: { type: String },
    assigned_advisor_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    workflow_status: { type: String, default: 'Not Started', index: true },

    // --- Person 8 additions ---
    advising_reasons: { type: [{ type: String, enum: ADVISING_REASONS }], default: [] },
    pending_request_types: { type: [{ type: String, enum: PENDING_REQUEST_TYPES }], default: [] },
    workflow_updated_at: { type: Date, default: Date.now },
  },
  { collection: 'student_profiles', timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

module.exports = mongoose.models.StudentProfile || mongoose.model('StudentProfile', studentProfileSchema);
