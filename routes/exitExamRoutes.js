// Person 7: exit-exam requests. Mounted at /api/exit-exams.
//   Advisor                GET  /mine                     requests I submitted
//   Advising Student       GET  /me                       requests submitted for me + Coordinator response   Req 115
//   Advisor / Coordinator  GET  /student/:studentRef      eligibility + the student's requests      Req 108
//   Advisor                POST /student/:studentRef      request an exit exam                      Req 108
//   Coordinator            GET  /?status=&q=&page=        all requests, search + status filter      Req 109
//   Coordinator / Advisor  GET  /:id                      one request (Advisor: only their own)
//   Coordinator            POST /:id/decision             approve or reject with a note             Req 109
// :studentRef = the student's id, GUC student ID (64-12345).
const express = require('express');
const { protect, requireRole } = require('../middleware/auth');
const { resolveStudent } = require('../middleware/studentAccess');
const { handleErrors } = require('../services/httpError');
const c = require('../controllers/exitExamController');

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const resolve = (req, res, next) => Promise.resolve(resolveStudent(req, res, next)).catch(next);

router.use(protect);

router.get('/mine', requireRole('ADVISOR'), wrap(c.mine));
router.get('/me', requireRole('STUDENT'), wrap(c.myRequests));
router.get('/student/:studentRef', requireRole('ADVISOR', 'COORDINATOR'), resolve, wrap(c.studentRequests));
router.post('/student/:studentRef', requireRole('ADVISOR'), resolve, wrap(c.create));

router.get('/', requireRole('COORDINATOR'), wrap(c.list));
router.get('/:id', requireRole('COORDINATOR', 'ADVISOR'), wrap(c.details));
router.post('/:id/decision', requireRole('COORDINATOR'), wrap(c.decide));

router.use(handleErrors);
module.exports = router;
