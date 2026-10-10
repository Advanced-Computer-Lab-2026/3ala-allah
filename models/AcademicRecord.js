import mongoose from 'mongoose';

const academicRecordSchema = new mongoose.Schema({
    student_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'StudentProfile',
        required: true
    },
    course_code: { type: String, required: true },
    grade: { type: String, required: true },
    semester_taken: { type: String, required: true },
    academic_year: { type: String, required: true },
    status: {
        type: String,
        enum: ['COMPLETED', 'FAILED', 'UNATTENDED'],
        required: true
    }
});

export default mongoose.model('AcademicRecord', academicRecordSchema);
