// Person 7: graduation plans. Mounted at /api/graduation-plans.
//   Advisor   GET  /mine?status=                         my plans (drafts are private to me)        Req 106
//   Advisor   GET  /student/:studentRef                  planning page: terms, limits, courses      Req 103
//   Advisor   POST /student/:studentRef/preview          validate assignments without saving        Req 103
//   Advisor   POST /student/:studentRef                  create the plan as a private draft         Req 103, 106
//   Advisor   GET  /:id                                  one of my plans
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

router.use(protect);

router.get('/mine', advisor, wrap(c.mine));
router.get('/student/:studentRef', advisor, resolve, wrap(c.planning));
router.post('/student/:studentRef/preview', advisor, resolve, wrap(c.preview));
router.post('/student/:studentRef', advisor, resolve, wrap(c.create));
router.get('/:id', requireRole('ADVISOR'), wrap(c.details));
router.put('/:id', advisor, wrap(c.update));
router.delete('/:id', advisor, wrap(c.remove));
router.post('/:id/submit', advisor, wrap(c.submit));

router.use(handleErrors);
module.exports = router;
