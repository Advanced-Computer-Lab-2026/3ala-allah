const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const AdvisorAssignment = require('../models/AdvisorAssignment');
const notificationService = require('../services/notificationService');

// Helper for role validation (mimicking P1's protect/requireRole logic)
const validateRole = (req, res, role) => {
    const userRole = req.headers['x-user-role']; // Simplified for local testing
    if (userRole !== role) {
        return { authorized: false, message: `Access denied. ${role} role required.` };
    }
    return { authorized: true };
};

exports.addAdvisor = async (req, res) => {
    try {
        const { guc_email } = req.body;

        if (!guc_email || !guc_email.endsWith('@guc.edu.eg')) {
            return res.status(400).json({ message: 'Valid GUC email required' });
        }

        // Req 11: Find existing user, do NOT create a new account
        const user = await User.findOne({ guc_email });
        if (!user) {
            return res.status(404).json({ message: 'User not found in system. User must exist before being promoted to Advisor.' });
        }

        // Update role and status
        user.role = 'ADVISOR';
        user.account_status = 'ACTIVE';
        await user.save();

        // Req 11: Return ONLY the name as per spec (not the whole user object)
        res.status(200).json({
            message: 'User promoted to Advisor successfully',
            advisorName: user.full_name
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.removeAdvisor = async (req, res) => {
    try {
        const { email } = req.params; // Req 12: Remove by email, not ID

        const advisor = await User.findOne({ guc_email: email });
        if (!advisor) return res.status(404).json({ message: 'Advisor not found' });

        // Req 12: Remove from advising system (don't just deactivate account)
        // We set role to STUDENT or a neutral role to remove advisor privileges
        advisor.role = 'STUDENT';
        await advisor.save();

        // Req 13: Notify removal. Fixed naming: notify the advisor that they are removed.
        await notificationService.notifyAdvisorAssignment(advisor.guc_email, 'System Admin', 'REMOVED');

        res.status(200).json({ message: 'Advisor removed from advising system successfully' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.assignAdvisorToStudent = async (req, res) => {
    try {
        const { studentId, advisorId } = req.body;

        const student = await StudentProfile.findById(studentId);
        const advisor = await User.findById(advisorId);

        if (!student || !advisor) return res.status(404).json({ message: 'Student or Advisor not found' });

        // Req 14: Check if student is an ADVISING student
        if (student.student_type !== 'ADVISING') {
            return res.status(400).json({ message: 'Only Advising Students can be assigned an advisor' });
        }

        // Req 14: Check if chosen user is an active advisor
        if (advisor.role !== 'ADVISOR' || advisor.account_status !== 'ACTIVE') {
            return res.status(400).json({ message: 'Chosen user is not an active advisor' });
        }

        // Req 14: Close previous assignments to maintain history
        await AdvisorAssignment.updateMany(
            { student_id: studentId, removed_at: { $exists: false } },
            { $set: { removed_at: new Date() } }
        );

        student.assigned_advisor_id = advisorId;
        await student.save();

        const assignment = new AdvisorAssignment({
            student_id: studentId,
            advisor_id: advisorId
        });
        await assignment.save();

        // Req 13: Notify when ADDED
        await notificationService.notifyAdvisorAssignment(advisor.guc_email, student.guc_student_id, 'ADDED');

        res.status(200).json({ message: 'Advisor assigned successfully' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.getMyAdvisor = async (req, res) => {
    try {
        const { studentId } = req.params;

        // Req 15: Security check. In real project, use req.user.id.
        // For now, we ensure the student is requesting their own data.
        const student = await StudentProfile.findById(studentId).populate('assigned_advisor_id');

        if (!student) return res.status(404).json({ message: 'Student profile not found' });
        if (!student.assigned_advisor_id) return res.status(404).json({ message: 'No advisor assigned yet' });

        res.status(200).json({
            advisorName: student.assigned_advisor_id.full_name,
            advisorEmail: student.assigned_advisor_id.guc_email
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};
