// Advising-student slot-change requests. Mounted at /api/slot-change-requests.
//   Advisor / Coordinator  GET /?page=&limit=   the list (Advisor: assigned students only)   Req 43
const express = require('express');
const { protect, requireRole } = require('../middleware/auth');
const { handleErrors } = require('../services/httpError');
const { listForStaff } = require('../services/slotChangeRequests');

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);

router.use(protect);

router.get('/', requireRole('ADVISOR', 'COORDINATOR'), wrap(async (req, res) => {
  res.json(await listForStaff(req.user, req.query));
}));

router.use(handleErrors);
module.exports = router;
