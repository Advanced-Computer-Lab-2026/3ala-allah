const mongoose = require('mongoose');

const studentProfileSchema = new mongoose.Schema({
    student_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    guc_student_id: { type: String, required: true, unique: true },
    student_type: {
        type: String,
        enum: ['NORMAL', 'ADVISING'],
        required: true
    },
    major: { type: String, required: true },
    current_semester: { type: Number, required: true },
    academic_standing: { type: String },
    assigned_advisor_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        nullable: true
    },
    workflow_status: { type: String, default: 'Not Started' }
});

module.exports = mongoose.model('StudentProfile', studentProfileSchema);
