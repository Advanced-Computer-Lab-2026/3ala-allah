const express = require('express');
const { protect, requireRole } = require('../middleware/auth');
const c = require('../controllers/preferenceController');
const { handleErrors } = require('../services/studentAccess');

const router = express.Router();
router.use(protect);

router.get('/me', requireRole('STUDENT'), c.getMyPreferences); //                         Req 57
router.put('/me', requireRole('STUDENT'), c.saveMyPreferences); //                        Req 57
router.get('/:studentId', requireRole('ADVISOR', 'COORDINATOR'), c.getStudentPreferences); // Req 58

router.use(handleErrors);
module.exports = router;
