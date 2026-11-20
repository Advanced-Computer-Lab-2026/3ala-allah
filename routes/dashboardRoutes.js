// Mounted at /api/dashboard.
//   Coordinator  GET /pending-work   every student's workflow status, blocking step and requests awaiting
//                                    action, grouped by student type, request type and Advisor      Req 122
const express = require('express');
const { protect, requireRole } = require('../middleware/auth');
const { handleErrors } = require('../services/httpError');
const { pendingWork } = require('../services/pendingWork');

const router = express.Router();
router.use(protect);

router.get('/pending-work', requireRole('COORDINATOR'), (req, res, next) => {
  pendingWork().then((body) => res.json(body)).catch(next);
});

router.use(handleErrors);
module.exports = router;
