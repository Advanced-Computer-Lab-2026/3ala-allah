// Person 8 (Sprint 2, Req 83-88, 90-93, 95, 96): extra-hours requests, Coordinator review and the student's payment flow.
// Mounted at /api/extra-hours (Person 9's financial records stay at /api/extra-hours-finance).
//   Advisor                GET  /mine                                      requests I made
//                          GET  /student/:studentRef                       the request form: eligibility, courses, history   Req 83, 95
//                          POST /student/:studentRef/quote                 cost + eligibility of a selection (nothing saved)
//                          POST /student/:studentRef                       request extra hours                               Req 83
//                          POST /:id/withdraw                              withdraw before the Coordinator decides           Req 96
//   Coordinator            GET  /?q=&advisor=&decision=&settlementOption=&settlementStatus=   list, search, filter            Req 84, 85, 86
//                          GET  /options                                   filter drop-down values
//                          POST /:id/decision                              approve / reject with a note                      Req 87
//   Advisor / Coordinator  GET  /:id                                       one request with its history                      Req 84, 95
//   Advising Student      GET  /me, /me/:id                               my requests, the approved request with its cost   Req 88, 95
//                          POST /me/:id/choice                             pay now / next installment (not confirmed yet)    Req 90
//                          POST /me/:id/pay/wallet                         pay from the wallet                               Req 91
//                          POST /me/:id/pay/gateway | /pay/retry           open a sandbox gateway session                    Req 91, 93
//                          POST /me/:id/gateway/:sessionId/complete        the gateway's outcome (sandbox callback)
//                          POST /me/:id/defer                              confirm "add to my next installment"              Req 92
// :studentRef = the student's id, GUC student ID (64-12345) or "me" (students use the /me routes instead).
const express = require('express');
const { protect, requireRole } = require('../middleware/auth');
const { resolveStudent } = require('../middleware/studentAccess');
const { handleErrors } = require('../services/httpError');
const c = require('../controllers/extraHoursController');

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const resolve = (req, res, next) => Promise.resolve(resolveStudent(req, res, next)).catch(next);

router.use(protect);

// Advisor
router.get('/mine', requireRole('ADVISOR'), wrap(c.mine));
router.get('/student/:studentRef', requireRole('ADVISOR'), resolve, wrap(c.studentContext));
router.post('/student/:studentRef/quote', requireRole('ADVISOR'), resolve, wrap(c.quote));
router.post('/student/:studentRef', requireRole('ADVISOR'), resolve, wrap(c.create));

// Advising Student (before /:id so "me" is never read as an id)
router.get('/me', requireRole('STUDENT'), wrap(c.myRequests));
router.get('/me/:id', requireRole('STUDENT'), wrap(c.myRequest));
router.post('/me/:id/choice', requireRole('STUDENT'), wrap(c.choose));
router.post('/me/:id/pay/wallet', requireRole('STUDENT'), wrap(c.payWallet));
router.post('/me/:id/pay/gateway', requireRole('STUDENT'), wrap(c.payGateway));
router.post('/me/:id/pay/retry', requireRole('STUDENT'), wrap(c.retryGateway));
router.post('/me/:id/gateway/:sessionId/complete', requireRole('STUDENT'), wrap(c.completeGateway));
router.post('/me/:id/defer', requireRole('STUDENT'), wrap(c.defer));

// Coordinator
router.get('/options', requireRole('COORDINATOR'), wrap(c.options));
router.get('/', requireRole('COORDINATOR'), wrap(c.list));
router.post('/:id/decision', requireRole('COORDINATOR'), wrap(c.decide));

// Advisor / Coordinator
router.post('/:id/withdraw', requireRole('ADVISOR'), wrap(c.withdraw));
router.get('/:id', requireRole('ADVISOR', 'COORDINATOR'), wrap(c.details));

router.use(handleErrors);
module.exports = router;
