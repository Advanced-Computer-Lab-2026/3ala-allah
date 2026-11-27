// Person 9 (Req 94, 97-102, 127). Thin HTTP layer over services/extraHoursFinance.js.
const StudentProfile = require('../models/StudentProfile');
const { HttpError } = require('../services/httpError');
const finance = require('../services/extraHoursFinance');
const { renderReceiptPdf } = require('../services/financialReceiptPdf');

async function requireAdvisingStudent(req) {
  const profile = await StudentProfile.findById(req.user._id).lean();
  if (!profile || profile.student_type !== 'ADVISING') {
    throw new HttpError(403, 'Extra-hours payments are only available to Advising Students.');
  }
}

// GET /api/extra-hours-finance/me   (Req 97)
async function myHistory(req, res) {
  await requireAdvisingStudent(req);
  res.json({ records: await finance.studentHistory(req.user._id) });
}

// GET /api/extra-hours-finance/me/:recordId/receipt[?format=pdf]   (Req 94)
async function myReceipt(req, res) {
  await requireAdvisingStudent(req);
  const receipt = await finance.studentReceipt(req.user._id, req.params.recordId);
  if (req.query.format !== 'pdf') return res.json(receipt);
  const name = `${receipt.kind === 'PAYMENT_RECEIPT' ? 'receipt' : 'deferred-payment-confirmation'}-${receipt.request_number}.pdf`
    .replace(/[^\w.-]/g, '_');
  res.set('Content-Type', 'application/pdf');
  res.set('Content-Disposition', `attachment; filename="${name}"`);
  const doc = renderReceiptPdf(receipt);
  doc.pipe(res);
  doc.end();
}

// GET /api/extra-hours-finance/records?q=&from=&to=&settlementOption=&status=&page=&limit=   (Req 98-100)
async function list(req, res) {
  res.json(await finance.listRecords(req.query));
}

async function options(req, res) {
  res.json(finance.filterOptions());
}

// GET /api/extra-hours-finance/records/export?<same filters>   (Req 127)
async function exportRecords(req, res) {
  const csv = await finance.exportCsv(req.query);
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="extra-hours-financial-records-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(csv);
}

// GET /api/extra-hours-finance/records/:recordId   (Req 101)
async function details(req, res) {
  res.json(await finance.recordDetails(req.params.recordId));
}

// POST /api/extra-hours-finance/records/:recordId/reverse   body { reason }   (Req 102)
async function reverse(req, res) {
  res.json(await finance.reverseRecord(req.params.recordId, { reason: req.body?.reason, by: req.user._id }));
}

// GET /api/extra-hours-finance/requests/:requestId/reversal-request   (Advisor)
async function reversalRequestState(req, res) {
  res.json(await finance.reversalRequestState(req.params.requestId, req.user._id));
}

// POST /api/extra-hours-finance/requests/:requestId/reversal-request   body { reason }   (Advisor; Req 102, 120)
async function requestReversal(req, res) {
  res.status(201).json(await finance.requestReversal(req.params.requestId, { reason: req.body?.reason, by: req.user._id }));
}

module.exports = { myHistory, myReceipt, list, options, exportRecords, details, reverse, reversalRequestState, requestReversal };
