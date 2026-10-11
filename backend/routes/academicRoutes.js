const express = require('express');
const router = express.Router();
const academicController = require('../controllers/academicController');

// Req 57: View academic history
router.get('/history/:studentId', academicController.getStudentAcademicHistory);

// Req 58: View transcript for specific year
router.get('/transcript', academicController.getTranscript);

// Req 61: Advisor views student preferences
router.get('/preferences/:studentId', academicController.getStudentPreferences);

// Req 60: Student updates preferences
router.post('/preferences/:studentId', academicController.updateStudentPreferences);

module.exports = router;
