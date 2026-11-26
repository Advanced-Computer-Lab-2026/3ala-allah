// Person 3, Req 59, 60, 63-70: advising allowance, bachelor project, mandatory courses, removal requests. Mounted at /api/advising.
const express = require('express');
const { protect, requireRole } = require('../middleware/auth');
const { handleErrors } = require('../services/httpError');
const summary = require('../controllers/advisingSummaryController');
const bachelor = require('../controllers/bachelorProjectController');
const mandatory = require('../controllers/mandatoryCoursesController');
const removal = require('../controllers/removalRequestController');

const router = express.Router();
router.use(protect);
const staff = requireRole('ADVISOR', 'COORDINATOR');

router.get('/students/:studentId/summary', requireRole('ADVISOR', 'COORDINATOR', 'ADMIN'), summary.getSummary); // Req 59
router.get('/students/:studentId/bachelor-project', staff, bachelor.get); //                                    Req 60
router.post('/students/:studentId/bachelor-project', staff, bachelor.add);
router.get('/students/:studentId/mandatory-courses', staff, mandatory.get); //                                  Req 63
router.put('/students/:studentId/mandatory-courses', staff, mandatory.save);
router.get('/students/:studentId/eligible-courses', staff, mandatory.eligible); //                              Req 70
router.post('/removal-requests', requireRole('ADVISOR'), removal.create); //                                     Req 64
router.get('/removal-requests', staff, removal.list); //                                                         Req 65-67 (advisor sees own)
router.get('/removal-requests/:id', staff, removal.getOne); //                                                   Req 68
router.patch('/removal-requests/:id/decision', requireRole('COORDINATOR'), removal.decide); //                   Req 69

router.use(handleErrors);
module.exports = router;
