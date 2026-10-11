const nodemailer = require('nodemailer');

// Mock Notification Service for Sprint 1
// In a real production environment, we would use a real SMTP server or service like SendGrid.
const notificationService = {
    sendEmail: async (to, subject, text) => {
        console.log(`[MOCK EMAIL SENT] To: ${to} | Subject: ${subject} | Body: ${text}`);

        // To implement real email, uncomment the block below and configure your transporter
        /*
        let transporter = nodemailer.createTransport({
            service: 'gmail',
            auth: { user: 'your-email@gmail.com', pass: 'your-app-password' }
        });
        await transporter.sendMail({ from: '"GUC Scheduling" <no-reply@guc.edu.eg>', to, subject, text });
        */

        return { success: true };
    },

    notifyAdvisorAssignment: async (advisorEmail, studentName, action) => {
        const subject = action === 'ADDED' ? 'New Student Assigned' : 'Student Removed';
        const text = action === 'ADDED'
            ? `You have been assigned as the advisor for student: ${studentName}.`
            : `Student ${studentName} has been removed from your advising list.`;

        return await notificationService.sendEmail(advisorEmail, subject, text);
    }
};

module.exports = notificationService;
