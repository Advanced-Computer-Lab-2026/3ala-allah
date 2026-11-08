// Person 7: graduation plans. Mounted at /api/graduation-plans.
//   Coordinator GET /?status=&advisorId=&from=&to=&q=   all submitted plans (never drafts)         Req 110-112
//   Coordinator GET /options                            filter values                              Req 111
//   Coordinator POST /:id/decision                      accept / reject with a note                Req 113
//   Advisor   GET  /mine?status=                         my plans (drafts are private to me)        Req 106, 110
//   Student   GET  /me                                   my ACCEPTED plan (null until accepted)     Req 114
//   Advisor   GET  /student/:studentRef                  planning page: terms, limits, courses      Req 103
//   Advisor   POST /student/:studentRef/preview          validate assignments without saving        Req 103
//   Advisor   POST /student/:studentRef                  create the plan as a private draft         Req 103, 106
//   Advisor / Coordinator GET /:id                      my plan / any submitted plan               Req 110
//   Advisor   PUT  /:id                                  update my draft                            Req 104
//   Advisor   DELETE /:id                                delete my draft                            Req 105
//   Advisor   POST /:id/submit                           submit my finished plan (read-only after)  Req 107
// :studentRef = the student's id or GUC student ID (64-12345). Body: { assignments: { "CSEN 701": "SPRING 2026/2027" } }
const express = require('express');
const { protect, requireRole } = require('../middleware/auth');
const { resolveStudent } = require('../middleware/studentAccess');
const { handleErrors } = require('../services/httpError');
const c = require('../controllers/graduationPlanController');

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const resolve = (req, res, next) => Promise.resolve(resolveStudent(req, res, next)).catch(next);
const advisor = requireRole('ADVISOR');
const coordinator = requireRole('COORDINATOR');

router.use(protect);

router.get('/', coordinator, wrap(c.list));
router.get('/options', coordinator, wrap(c.options));
router.get('/mine', advisor, wrap(c.mine));
router.get('/me', requireRole('STUDENT'), wrap(c.myPlan));
router.get('/student/:studentRef', advisor, resolve, wrap(c.planning));
router.post('/student/:studentRef/preview', advisor, resolve, wrap(c.preview));
router.post('/student/:studentRef', advisor, resolve, wrap(c.create));
router.get('/:id', requireRole('ADVISOR', 'COORDINATOR'), wrap(c.details));
router.post('/:id/decision', coordinator, wrap(c.decide));
router.put('/:id', advisor, wrap(c.update));
router.delete('/:id', advisor, wrap(c.remove));
router.post('/:id/submit', advisor, wrap(c.submit));

router.use(handleErrors);
module.exports = router;
