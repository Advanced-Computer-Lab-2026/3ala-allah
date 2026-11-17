// Person 8 (Sprint 2, Req 83-88, 90-93, 95, 96). Thin HTTP layer over services/extraHours.js (requests, Coordinator review,
// withdrawal) and services/extraHoursSettlement.js (the student's payment flow).
// Who may open which advising student is checked by middleware/studentAccess.js; roles by routes/extraHoursRoutes.js.
const extraHours = require('../services/extraHours');
const settlement = require('../services/extraHoursSettlement');

const viewer = (req) => ({ role: req.user.role, _id: req.user._id });

// ---- Advisor ---------------------------------------------------------------------------------------------------------
// GET  /api/extra-hours/student/:studentRef?termId=            the request form's data: eligibility, courses, past requests (Req 83, 95)
async function studentContext(req, res) {
  const { profile, user, advisor } = req.target;
  res.json(await extraHours.studentContext({ profile, user, advisor, termId: req.query.termId, viewerId: req.user._id }));
}
// POST /api/extra-hours/student/:studentRef/quote   { courseCodes, termId? }   cost + eligibility of a selection, nothing saved
async function quote(req, res) {
  res.json(await extraHours.quote({ profile: req.target.profile, body: req.body }));
}
// POST /api/extra-hours/student/:studentRef   { courseCodes, termId?, reason? }   (Req 83)
async function create(req, res) {
  const { profile, user } = req.target;
  const request = await extraHours.createRequest({ profile, user, advisor: req.user, body: req.body });
  res.status(201).json({ request });
}
// GET  /api/extra-hours/mine                                    requests this Advisor made
async function mine(req, res) {
  res.json({ requests: await extraHours.listMine(req.user._id) });
}
// POST /api/extra-hours/:id/withdraw   { reason? }              (Req 96)
async function withdraw(req, res) {
  res.json({ request: await extraHours.withdraw(req.params.id, { advisorId: req.user._id, reason: req.body?.reason }) });
}

// ---- Coordinator -----------------------------------------------------------------------------------------------------
// GET  /api/extra-hours?q=&advisor=&decision=&settlementOption=&settlementStatus=&page=&limit=   (Req 84, 85, 86)
async function list(req, res) {
  res.json(await extraHours.listAll(req.query, viewer(req)));
}
async function options(req, res) {
  res.json(await extraHours.filterOptions());
}
// POST /api/extra-hours/:id/decision   { decision: 'APPROVE' | 'REJECT', note }   (Req 87)
async function decide(req, res) {
  res.json({ request: await extraHours.decide(req.params.id, { decision: req.body?.decision, note: req.body?.note, by: req.user._id }) });
}

// ---- Advisor / Coordinator -------------------------------------------------------------------------------------------
// GET  /api/extra-hours/:id    one request with its checks, cost and decision / status history (Req 84, 95)
async function details(req, res) {
  res.json({ request: await extraHours.details(req.params.id, viewer(req)) });
}

// ---- Advising Student ------------------------------------------------------------------------------------------------
// GET  /api/extra-hours/me                         my requests (Req 88, 95)
async function myRequests(req, res) {
  res.json({ requests: await extraHours.listForStudent(req.user._id) });
}
// GET  /api/extra-hours/me/:id                     one of mine, with the pay panel's wallet balance (Req 88, 95)
async function myRequest(req, res) {
  await extraHours.listForStudent(req.user._id); // 403 for Normal Students
  res.json({ request: await settlement.viewFor(req.user._id, req.params.id) });
}
// POST /api/extra-hours/me/:id/choice   { option: 'PAY_NOW' | 'NEXT_INSTALLMENT' }   (Req 90)
async function choose(req, res) {
  res.json({ request: await settlement.choose(req.user._id, req.params.id, req.body?.option) });
}
// POST /api/extra-hours/me/:id/pay/wallet                                              (Req 91)
async function payWallet(req, res) {
  res.json({ request: await settlement.payWithWallet(req.user._id, req.params.id) });
}
// POST /api/extra-hours/me/:id/pay/gateway  and  /pay/retry                            (Req 91, 93)
async function payGateway(req, res) {
  res.json({ session: await settlement.startGateway(req.user._id, req.params.id) });
}
async function retryGateway(req, res) {
  res.json({ session: await settlement.startGateway(req.user._id, req.params.id, { retry: true }) });
}
// POST /api/extra-hours/me/:id/gateway/:sessionId/complete   { outcome: 'SUCCESS' | 'DECLINED' | 'CANCELLED' }   sandbox gateway callback
async function completeGateway(req, res) {
  res.json({ request: await settlement.completeGateway(req.user._id, req.params.id, req.params.sessionId, req.body?.outcome) });
}
// POST /api/extra-hours/me/:id/defer   { confirm: true }                               (Req 92)
async function defer(req, res) {
  res.json({ request: await settlement.confirmDeferral(req.user._id, req.params.id, { confirm: req.body?.confirm }) });
}

module.exports = {
  studentContext, quote, create, mine, withdraw, list, options, decide, details,
  myRequests, myRequest, choose, payWallet, payGateway, retryGateway, completeGateway, defer,
};
