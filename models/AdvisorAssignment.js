const mongoose = require('mongoose');

const advisorAssignmentSchema = new mongoose.Schema({
    _id: { type: String }, // UUID String
    student_id: {
        type: String, // UUID String
        ref: 'StudentProfile',
        required: true
    },
    advisor_id: {
        type: String, // UUID String
        ref: 'User',
        required: true
    },
    assigned_at: { type: Date, default: Date.now },
    removed_at: { type: Date, nullable: true }
});

const AdvisorAssignment = mongoose.model('AdvisorAssignment', advisorAssignmentSchema);

AdvisorAssignment.init = async function() {
    console.log('AdvisorAssignment model initialized');
};

module.exports = AdvisorAssignment;
