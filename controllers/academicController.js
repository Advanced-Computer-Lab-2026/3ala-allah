const AcademicRecord = require('../models/AcademicRecord');
const SchedulingPreference = require('../models/SchedulingPreference');

exports.getStudentAcademicHistory = async (req, res) => {
    try {
        const { studentId } = req.params;
        const history = await AcademicRecord.find({ student_id: studentId }).sort({ academic_year: -1 });
        res.status(200).json(history);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.getTranscript = async (req, res) => {
    try {
        const { studentId, year } = req.query;
        const records = await AcademicRecord.find({
            student_id: studentId,
            academic_year: year
        });

        // Basic aggregation for transcript summary
        const summary = {
            studentId,
            year,
            courses: records,
            totalCourses: records.length,
            completedCourses: records.filter(r => r.status === 'COMPLETED').length
        };

        res.status(200).json(summary);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.getStudentPreferences = async (req, res) => {
    try {
        const { studentId } = req.params;
        const preferences = await SchedulingPreference.find({ student_id: studentId });
        res.status(200).json(preferences);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.updateStudentPreferences = async (req, res) => {
    try {
        const { studentId } = req.params;
        const { preference_type, value, priority } = req.body;

        const pref = await SchedulingPreference.findOneAndUpdate(
            { student_id: studentId, preference_type: preference_type },
            { value, priority },
            { upsert: true, new: true }
        );

        res.status(200).json(pref);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};
