// Sprint 3, Feature 5: One-Time Conflict Request. Mounted in app.js with a 3 MB JSON limit for the proof file.
const express = require('express');
const { protect, requireRole } = require('../middleware/auth');
const { handleErrors } = require('../services/httpError');
const c = require('../controllers/conflictRequestController');

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const student = requireRole('STUDENT');
const reviewer = requireRole('ADVISOR', 'COORDINATOR');

router.use(protect);
router.get('/options', student, wrap(c.options));
router.get('/alternatives', student, wrap(c.alternatives));
router.get('/mine', student, wrap(c.mine));
router.post('/', student, wrap(c.submit));
router.post('/:id/withdraw', student, wrap(c.withdraw));
router.get('/', reviewer, wrap(c.list));
router.post('/:id/decision', reviewer, wrap(c.decide));
router.get('/:id/evidence', requireRole('STUDENT', 'ADVISOR', 'COORDINATOR'), wrap(c.evidence));

router.use(handleErrors);
module.exports = router;
