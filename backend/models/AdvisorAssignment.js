const mongoose = require('mongoose');

const advisorAssignmentSchema = new mongoose.Schema({
    student_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'StudentProfile',
        required: true
    },
    advisor_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    assigned_at: { type: Date, default: Date.now },
    removed_at: { type: Date, nullable: true }
});

module.exports = mongoose.model('AdvisorAssignment', advisorAssignmentSchema);
