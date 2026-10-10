import User from '../models/User.js';
import StudentProfile from '../models/StudentProfile.js';
import AdvisorAssignment from '../models/AdvisorAssignment.js';
import notificationService from '../services/notificationService.js';

// Middleware for Role Checking (Integrated with project role system)
const checkRole = (role) => (req, res, next) => {
    const userRole = req.headers['x-user-role'];
    if (userRole !== role) {
        return res.status(403).json({ message: `Access denied. ${role} role required.` });
    }
    next();
};

export const addAdvisor = async (req, res) => {
    try {
        const { guc_email } = req.body;

        if (!guc_email || !guc_email.endsWith('@guc.edu.eg')) {
            return res.status(400).json({ message: 'Valid GUC email required' });
        }

        // FIX Req 11: Find existing user, don't create new account
        const user = await User.findOne({ guc_email });
        if (!user) {
            return res.status(404).json({ message: 'User not found in system' });
        }

        user.role = 'ADVISOR';
        user.account_status = 'ACTIVE';
        await user.save();

        res.status(200).json({ message: 'User promoted to Advisor successfully', advisor: user });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

export const removeAdvisor = async (req, res) => {
    try {
        const { email } = req.params; // FIX Req 12: Remove by email, not ID

        const advisor = await User.findOne({ guc_email: email });
        if (!advisor) return res.status(404).json({ message: 'Advisor not found' });

        // FIX Req 12: "Remove from advising system"
        advisor.role = 'STUDENT';
        await advisor.save();

        // Fix Req 13: Notification on removal
        await notificationService.notifyAdvisorAssignment(advisor.guc_email, 'System Admin', 'REMOVED');

        res.status(200).json({ message: 'Advisor removed from advising system successfully' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

export const assignAdvisorToStudent = async (req, res) => {
    try {
        const { studentId, advisorId } = req.body;

        const student = await StudentProfile.findById(studentId);
        const advisor = await User.findById(advisorId);

        if (!student || !advisor) return res.status(404).json({ message: 'Student or Advisor not found' });

        // FIX: Check if student is actually an ADVISING student
        if (student.student_type !== 'ADVISING') {
            return res.status(400).json({ message: 'Only Advising Students can be assigned an advisor' });
        }

        // FIX: Check if chosen user is an active advisor
        if (advisor.role !== 'ADVISOR' || advisor.account_status !== 'ACTIVE') {
            return res.status(400).json({ message: 'Chosen user is not an active advisor' });
        }

        // FIX Req 14: Close previous assignment history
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

        await notificationService.notifyAdvisorAssignment(advisor.guc_email, student.guc_student_id, 'ADDED');

        res.status(200).json({ message: 'Advisor assigned successfully' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

export const getMyAdvisor = async (req, res) => {
    try {
        const { studentId } = req.params;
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
