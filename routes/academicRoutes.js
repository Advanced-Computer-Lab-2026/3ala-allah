const express = require('express');
const { protect, requireRole } = require('../middleware/auth');
const c = require('../controllers/academicController');
const { handleErrors } = require('../services/studentAccess');

const router = express.Router();
router.use(protect);

// :studentId = student_profiles.student_id, or "me" for the logged-in Advising Student.
const viewers = requireRole('STUDENT', 'ADVISOR', 'COORDINATOR');

router.get('/:studentId/history', viewers, c.getAcademicHistory); //               Req 54
router.get('/:studentId/transcript/years', viewers, c.getTranscriptYears); //      Req 55
router.get('/:studentId/transcript/pdf', viewers, c.downloadTranscriptPdf); //     Req 56
router.get('/:studentId/transcript', viewers, c.getTranscript); //                 Req 55
router.get('/:studentId/mandatory-courses', requireRole('ADVISOR', 'COORDINATOR'), c.getMandatoryCourses); // Req 61
router.get('/:studentId/advising-info', requireRole('ADVISOR', 'COORDINATOR', 'ADMIN'), c.getAdvisingInfo); // Req 59

router.use(handleErrors);
module.exports = router;
