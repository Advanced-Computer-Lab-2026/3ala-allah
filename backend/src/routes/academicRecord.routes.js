const router = require('express').Router();
const { authenticate, authorize } = require('../middleware/auth');
const { resolveStudent } = require('../middleware/studentAccess');
const c = require('../controllers/academicHistory.controller');

// Mounted at /api/students  (Advising Student = own only, Advisor/Coordinator = any advising student - Req 54-56)
router.use(authenticate, authorize('STUDENT', 'ADVISOR', 'COORDINATOR'));
router.get('/:studentRef/academic-history', resolveStudent, c.getAcademicHistory);   // Req 54
router.get('/:studentRef/transcript/years', resolveStudent, c.getAttendedYears);     // Req 55
router.get('/:studentRef/transcript/pdf', resolveStudent, c.downloadTranscriptPdf);  // Req 56
router.get('/:studentRef/transcript', resolveStudent, c.getTranscript);              // Req 55

module.exports = router;
