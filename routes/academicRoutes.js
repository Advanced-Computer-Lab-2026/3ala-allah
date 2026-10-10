const express = require('express');
const router = express.Router();
const academicController = require('../controllers/academicController');
const { validateRole } = require('../controllers/advisorController');

// Req 57: View academic history
router.get('/history/:studentId', validateRole('ADVISOR'), academicController.getStudentAcademicHistory);

// Req 58: View transcript for specific year
router.get('/transcript', validateRole('ADVISOR'), academicController.getTranscript);

// Req 61: View failed/unattended courses (Advisor only)
router.get('/failed-unattended/:studentId', validateRole('ADVISOR'), academicController.getFailedAndUnattended);

// Req 61: Advisor views student preferences
router.get('/preferences/:studentId', validateRole('ADVISOR'), academicController.getStudentPreferences);

// Req 60: Student updates preferences (Student only)
router.post('/preferences/:studentId', validateRole('STUDENT'), academicController.updateStudentPreferences);

module.exports = router;
