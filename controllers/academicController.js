const AcademicRecord = require('../models/AcademicRecord');
const SchedulingPreference = require('../models/SchedulingPreference');

export const getStudentAcademicHistory = async (req, res) => {
    try {
        const { studentId } = req.params;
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
        // Req 58: Advisor views preferences. Added sort by priority.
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

        // Req 57: Deadline check logic
        // In the real project, we call P5's assertBeforeDeadline('advising')
        // For the module, we mock the check:
        const isDeadlinePassed = false; // This would be a call to P5's service
        if (isDeadlinePassed) {
            return res.status(403).json({ message: 'The advising deadline has passed.' });
        }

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

// Req 61: Implement failed and unattended courses logic
export const getFailedAndUnattended = async (req, res) => {
    try {
        const { studentId } = req.params;
        const failedCourses = await AcademicRecord.find({
            student_id: studentId,
            status: { $in: ['FAILED', 'UNATTENDED'] }
        });
        res.status(200).json(failedCourses);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};
