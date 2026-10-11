// Req 31-34 and 49 (Person 7). A student reads only their own schedule; staff read a named student's.
const express = require('express');
const { protect, requireRole } = require('../middleware/auth');
const { handleErrors } = require('../services/httpError');
const c = require('../controllers/scheduleController');

const router = express.Router();
router.use(protect);

const student = requireRole('STUDENT');
const staff = requireRole('ADVISOR', 'COORDINATOR', 'ADMIN');
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

router.get('/me', student, wrap(c.mySchedule)); //                         Req 31
router.get('/me/courses', student, wrap(c.myCourses)); //                  Req 32
router.get('/me/courses/:offeringId', student, wrap(c.myCourse)); //       Req 33
router.get('/me/export', student, wrap(c.exportSchedule)); //              Req 49
router.get('/swap-groups', student, wrap(c.swapGroups)); //                Req 34
router.get('/student/:studentId', staff, wrap(c.studentSchedule)); //      Req 31 (staff)

router.use(handleErrors);
module.exports = router;
