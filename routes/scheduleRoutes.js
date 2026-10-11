// Req 31-34, 49 (Person 7): schedule viewing. Students see only their own data (the id comes from
// the login, never from the URL); staff may read a student's schedule.
const express = require('express');
const { protect, requireRole } = require('../middleware/auth');
const { handleErrors } = require('../services/httpError');
const c = require('../controllers/scheduleController');

const router = express.Router();
router.use(protect);

const student = requireRole('STUDENT');
router.get('/me', student, c.mySchedule); //                              Req 31
router.get('/me/courses', student, c.myCourses); //                       Req 32
router.get('/me/courses/:courseCode', student, c.myCourse); //            Req 33
router.get('/me/swap-options', student, c.mySwapOptions); //              Req 34
router.get('/me/print', student, c.printSchedule); //                     Req 49
router.get('/me/download', student, c.downloadSchedule); //               Req 49
router.get('/student/:studentId', requireRole('ADVISOR', 'COORDINATOR', 'ADMIN'), c.studentSchedule); // Req 31

router.use(handleErrors);
module.exports = router;
