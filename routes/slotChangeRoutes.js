// Advising-student slot-change requests. Mounted at /api/slot-change-requests.
//   Advisor / Coordinator  GET /?q=&page=&limit=   the list (Advisor: assigned students only)   Req 43
//                          q searches student ID, student name or course code               Req 44
//                          status, advisorId, course, from, to (YYYY-MM-DD) filter the list  Req 45
//   Advisor / Coordinator  GET /:id                one request's details (same visibility)    Req 46
//   Advisor / Coordinator  GET /:id/alternatives   current slot vs alternatives, seats, clashes  Req 47
//   Advisor / Coordinator  POST /:id/decision      { decision: APPROVE|REJECT, replacementSlotId, note }  Req 48
const express = require('express');
const { protect, requireRole } = require('../middleware/auth');
const { handleErrors } = require('../services/httpError');
const { listForStaff, details, compare, decide } = require('../services/slotChangeRequests');

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);

router.use(protect);

router.get('/', requireRole('ADVISOR', 'COORDINATOR'), wrap(async (req, res) => {
  res.json(await listForStaff(req.user, req.query));
}));

// Req 46: open one request from the list.
router.get('/:id', requireRole('ADVISOR', 'COORDINATOR'), wrap(async (req, res) => {
  res.json({ request: await details(req.user, req.params.id) });
}));

// Req 47: the current slot beside the alternatives, with remaining seats and timetable clashes.
router.get('/:id/alternatives', requireRole('ADVISOR', 'COORDINATOR'), wrap(async (req, res) => {
  res.json(await compare(req.user, req.params.id));
}));

// Req 48: approve (with the exact replacement slot) or reject, with an optional response note.
router.post('/:id/decision', requireRole('ADVISOR', 'COORDINATOR'), wrap(async (req, res) => {
  res.json(await decide(req.user, req.params.id, req.body));
}));

router.use(handleErrors);
module.exports = router;
