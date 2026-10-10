import mongoose from 'mongoose';

const studentProfileSchema = new mongoose.Schema({
    _id: { type: String }, // Using UUID strings as per P1, P3, P5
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
        type: String, // Using String to match User UUID
        ref: 'User',
        nullable: true
    },
    workflow_status: { type: String, default: 'Not Started' }
});

export default mongoose.model('StudentProfile', studentProfileSchema);
