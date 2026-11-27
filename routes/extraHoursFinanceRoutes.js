// Person 9 (Req 94, 97-102, 127): extra-hours financial records.
//   Advising Student                 GET  /api/extra-hours-finance/me                         Req 97  my payment + deferred-charge history
//                                    GET  /api/extra-hours-finance/me/:recordId/receipt       Req 94  view (JSON) or ?format=pdf download
//   Coordinator / Administrator      GET  /api/extra-hours-finance/records                    Req 98-100  list, search (q), filters
//                                    GET  /api/extra-hours-finance/records/options            filter dropdown values
//                                    GET  /api/extra-hours-finance/records/export             Req 127  CSV of the filtered list
//                                    GET  /api/extra-hours-finance/records/:recordId          Req 101  details
//                                    POST /api/extra-hours-finance/records/:recordId/reverse  Req 102  refund / cancel deferred charge
//   Advisor (the student's)          GET  /api/extra-hours-finance/requests/:requestId/reversal-request   can a cancellation be asked for
//                                    POST /api/extra-hours-finance/requests/:requestId/reversal-request   Req 102/120  ask for it { reason }
const express = require('express');
const { protect, requireRole } = require('../middleware/auth');
const { handleErrors } = require('../services/httpError');
const c = require('../controllers/extraHoursFinanceController');

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const staff = requireRole('COORDINATOR', 'ADMIN');

router.use(protect);

router.get('/me', requireRole('STUDENT'), wrap(c.myHistory));
router.get('/me/:recordId/receipt', requireRole('STUDENT'), wrap(c.myReceipt));

router.get('/records', staff, wrap(c.list));
router.get('/records/options', staff, wrap(c.options));
router.get('/records/export', staff, wrap(c.exportRecords));
router.get('/records/:recordId', staff, wrap(c.details));
router.post('/records/:recordId/reverse', staff, wrap(c.reverse));

router.get('/requests/:requestId/reversal-request', requireRole('ADVISOR'), wrap(c.reversalRequestState));
router.post('/requests/:requestId/reversal-request', requireRole('ADVISOR'), wrap(c.requestReversal));

router.use(handleErrors);
module.exports = router;
