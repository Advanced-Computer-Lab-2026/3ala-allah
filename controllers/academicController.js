const AcademicRecord = require('../models/AcademicRecord');
const SchedulingPreference = require('../models/SchedulingPreference');

export const getStudentAcademicHistory = async (req, res) => {
    try {
        const { studentId } = req.params;
        // Req 57: View academic history
        const history = await AcademicRecord.find({ student_id: studentId }).sort({ academic_year: -1 });
        res.status(200).json(history);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

export const getTranscript = async (req, res) => {
    try {
        const { studentId, year } = req.query;
        const records = await AcademicRecord.find({
            student_id: studentId,
            academic_year: year
        });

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

export const getStudentPreferences = async (req, res) => {
    try {
        const { studentId } = req.params;
        // Req 58: Advisor views preferences.
        // Returns preferences including priority and last update time (updated_at).
        const preferences = await SchedulingPreference.find({ student_id: studentId }).sort({ priority: 1 });
        res.status(200).json(preferences);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

export const updateStudentPreferences = async (req, res) => {
    try {
        const { studentId } = req.params;
        const { preference_type, value, priority } = req.body;

        // Req 57: Submit preferences.
        // Handles multiple preferences per student (upsert based on type).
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
