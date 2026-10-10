import nodemailer from 'nodemailer';

const notificationService = {
    sendEmail: async (to, subject, text) => {
        console.log(`[MOCK EMAIL SENT] To: ${to} | Subject: ${subject} | Body: ${text}`);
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

export default notificationService;
