const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const AdvisorAssignment = require('../models/AdvisorAssignment');
const notificationService = require('../services/notificationService');

exports.addAdvisor = async (req, res) => {
    try {
        const { guc_email, full_name, password } = req.body;

        // Email Domain Validation (Requirement 1)
        if (!guc_email.endsWith('@guc.edu.eg')) {
            return res.status(400).json({ message: 'Advisor emails must end with @guc.edu.eg' });
        }

        // Check if advisor already exists
        const existing = await User.findOne({ guc_email });
        if (existing) return res.status(400).json({ message: 'Advisor already exists' });

        const newAdvisor = new User({
            guc_email,
            full_name,
            password_hash: password, // In real app, use bcrypt.hash()
            role: 'ADVISOR',
            account_status: 'ACTIVE'
        });

        await newAdvisor.save();
        res.status(201).json({ message: 'Advisor added successfully', advisor: newAdvisor });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.removeAdvisor = async (req, res) => {
    try {
        const { advisorId } = req.params;
        const advisor = await User.findById(advisorId);
        if (!advisor) return res.status(404).json({ message: 'Advisor not found' });

        // Instead of deleting, we deactivate for audit history (as per Req 10 logic)
        advisor.account_status = 'DEACTIVATED';
        await advisor.save();

        // Trigger Removal Notification (Req 13 Fix)
        await notificationService.notifyAdvisorAssignment(advisor.guc_email, 'System Admin', 'REMOVED');

        res.status(200).json({ message: 'Advisor removed/deactivated successfully' });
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

        // 1. Update student profile
        student.assigned_advisor_id = advisorId;
        await student.save();

        // 2. Create Assignment record for history
        const assignment = new AdvisorAssignment({
            student_id: studentId,
            advisor_id: advisorId
        });
        await assignment.save();

        // 3. Notify Advisor (Req 13)
        await notificationService.notifyAdvisorAssignment(advisor.guc_email, student.guc_student_id, 'ADDED');

        res.status(200).json({ message: 'Advisor assigned successfully' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
};

exports.getMyAdvisor = async (req, res) => {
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
