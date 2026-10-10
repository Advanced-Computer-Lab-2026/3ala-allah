const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const AdvisorAssignment = require('../models/AdvisorAssignment');
const notificationService = require('../services/notificationService');

// Middleware for Role Checking
const validateRole = (role) => (req, res, next) => {
    const userRole = req.headers['x-user-role'];
    if (userRole !== role) {
        return res.status(403).json({ message: `Access denied. ${role} role required.` });
    }
    next();
};

const addAdvisor = async (req, res) => {
    try {
        const { guc_email } = req.body;
        if (!guc_email || !guc_email.endsWith('@guc.edu.eg')) {
            return res.status(400).json({ message: 'Valid GUC email required' });
        }
        const user = await User.findOne({ guc_email });
        if (!user) {
            return res.status(404).json({ message: 'User not found in system.' });
        }
        user.role = 'ADVISOR';
        user.account_status = 'ACTIVE';
        await user.save();
        await notificationService.notifyAdvisorAssignment(user.guc_email, 'System Administrator', 'ADDED');
        res.status(200).json({ message: 'User promoted to Advisor successfully', advisorName: user.full_name });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

const removeAdvisor = async (req, res) => {
    try {
        const { email } = req.params;
        const advisor = await User.findOne({ guc_email: email });
        if (!advisor) return res.status(404).json({ message: 'Advisor not found' });
        advisor.role = 'STUDENT';
        await advisor.save();
        await StudentProfile.updateMany(
            { assigned_advisor_id: advisor._id },
            { $set: { assigned_advisor_id: null } }
        );
        await notificationService.notifyAdvisorAssignment(advisor.guc_email, 'System Administrator', 'REMOVED');
        res.status(200).json({ message: 'Advisor removed from advising system successfully' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

const assignAdvisorToStudent = async (req, res) => {
    try {
        const { studentId, advisorId } = req.body;
        const student = await StudentProfile.findById(studentId);
        const advisor = await User.findById(advisorId);
        if (!student || !advisor) return res.status(404).json({ message: 'Student or Advisor not found' });
        if (student.student_type !== 'ADVISING') {
            return res.status(400).json({ message: 'Only Advising Students can be assigned an advisor' });
        }
        if (advisor.role !== 'ADVISOR' || advisor.account_status !== 'ACTIVE') {
            return res.status(400).json({ message: 'Chosen user is not an active advisor' });
        }
        await AdvisorAssignment.updateMany(
            { student_id: studentId, removed_at: { $exists: false } },
            { $set: { removed_at: new Date() } }
        );
        student.assigned_advisor_id = advisorId;
        await student.save();
        const assignment = new AdvisorAssignment({ student_id: studentId, advisor_id: advisorId });
        await assignment.save();
        await notificationService.notifyAdvisorAssignment(advisor.guc_email, student.guc_student_id, 'ADDED');
        res.status(200).json({ message: 'Advisor assigned successfully' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

const getMyAdvisor = async (req, res) => {
    try {
        const { studentId } = req.params;
        const currentUserId = req.headers['x-user-id'];
        if (currentUserId !== studentId) {
            return res.status(403).json({ message: 'You can only view your own advisor.' });
        }
        const student = await StudentProfile.findById(studentId).populate('assigned_advisor_id');
        if (!student) return res.status(404).json({ message: 'Student profile not found' });
        if (!student.assigned_advisor_id) return res.status(404).json({ message: 'No advisor assigned yet' });
        res.status(200).json({
            advisorName: student.assigned_advisor_id.full_name,
            advisorEmail: student.assigned_// a bit of code truncated...
            advisorEmail: student.assigned_advisor_id.guc_email
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

module.exports = {
    addAdvisor,
    removeAdvisor,
    assignAdvisorToStudent,
    getMyAdvisor,
    validateRole
};
