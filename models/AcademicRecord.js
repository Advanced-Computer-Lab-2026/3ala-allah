const mongoose = require('mongoose');

const academicRecordSchema = new mongoose.Schema({
    _id: { type: String }, // UUID String
    student_id: {
        type: String, // UUID String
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

const AcademicRecord = mongoose.model('AcademicRecord', academicRecordSchema);

AcademicRecord.init = async function() {
    console.log('AcademicRecord model initialized');
};

module.exports = AcademicRecord;
