// Person 8, Req 54-56: academic history and transcript. Mounted at /api/records.
// An Advising Student sees only their own record ("me" or their own id); Advisors and Coordinators any advising student.
// (Not under /api/students: that router is Person 3's Coordinator/Admin directory and rejects other roles.)
const express = require('express');
const { protect, requireRole } = require('../middleware/auth');
const { resolveStudent } = require('../middleware/studentAccess');
const { handleErrors } = require('../services/httpError');
const c = require('../controllers/academicHistoryController');

const router = express.Router();
router.use(protect, requireRole('STUDENT', 'ADVISOR', 'COORDINATOR'));

router.get('/:studentRef/academic-history', resolveStudent, c.getAcademicHistory); //    Req 54
router.get('/:studentRef/transcript/years', resolveStudent, c.getAttendedYears); //      Req 55 (year picker)
router.get('/:studentRef/transcript/pdf', resolveStudent, c.downloadTranscriptPdf); //   Req 56 (before /transcript)
router.get('/:studentRef/transcript', resolveStudent, c.getTranscript); //               Req 55

router.use(handleErrors);
module.exports = router;
