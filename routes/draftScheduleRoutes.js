// Person 4 (Sprint 2): an advising student's draft schedule. Mounted at /api/draft-schedules. Advisor and Coordinator only.
//   GET    /:studentRef                       the draft (or "none yet") with credit hours, issues and preferences   Req 62, 73, 74, 79
//   POST   /:studentRef                       create an open draft schedule                                       Req 62
//   GET    /:studentRef/eligible-courses      courses that can be added now                                       Req 71
//   POST   /:studentRef/courses               add an eligible non-mandatory course                                Req 71
//   DELETE /:studentRef/courses/:courseCode   remove a non-mandatory course                                       Req 72
//   GET    /:studentRef/credit-hours          selected, allowed, extra and remaining hours                        Req 73
//   PUT    /:studentRef                       save the incomplete draft (notes) to continue later                 Req 74
//   GET    /:studentRef/validation            all validation issues                                               Req 79
//   POST   /:studentRef/ready-for-review      mark it Ready for Student Review                                    Req 80
// :studentRef = the student's id or GUC student ID (64-12345). Every route takes ?termId= (default: the advising term).
// Any Advisor or Coordinator can read; only the assigned Advisor or a Coordinator can change (services/draftSchedules.js).
const express = require('express');
const { protect, requireRole } = require('../middleware/auth');
const { handleErrors } = require('../services/httpError');
const c = require('../controllers/draftScheduleController');

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);

router.use(protect, requireRole('ADVISOR', 'COORDINATOR'));

router.get('/:studentRef', wrap(c.getDraft));
router.post('/:studentRef', wrap(c.createDraft));
router.put('/:studentRef', wrap(c.saveDraft));
router.get('/:studentRef/eligible-courses', wrap(c.eligibleCourses));
router.post('/:studentRef/courses', wrap(c.addCourse));
router.delete('/:studentRef/courses/:courseCode', wrap(c.removeCourse));
router.get('/:studentRef/credit-hours', wrap(c.creditHours));
router.get('/:studentRef/validation', wrap(c.validation));
router.post('/:studentRef/ready-for-review', wrap(c.markReady));

router.use(handleErrors);
module.exports = router;
