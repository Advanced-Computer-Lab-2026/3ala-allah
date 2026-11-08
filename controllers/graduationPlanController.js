// Person 7: graduation plans. Thin HTTP layer over services/graduationPlans.js.
const plans = require('../services/graduationPlans');

// GET /api/graduation-plans/student/:studentRef   planning page for one student (Req 103)
async function planning(req, res) {
  res.json(await plans.planningContext(req.target.profile, req.user._id));
}

// POST /api/graduation-plans/student/:studentRef/preview   { assignments }   validate without saving
async function preview(req, res) {
  res.json(await plans.preview({ profile: req.target.profile, advisorId: req.user._id, assignments: req.body?.assignments }));
}

// POST /api/graduation-plans/student/:studentRef   { assignments }   create + save as a private draft (Req 103, 106)
async function create(req, res) {
  res.status(201).json({ plan: await plans.createPlan({ profile: req.target.profile, advisorId: req.user._id, assignments: req.body?.assignments }) });
}

// GET /api/graduation-plans/mine?status=   the Advisor's own plans
async function mine(req, res) {
  res.json({ plans: await plans.listMine(req.user._id, req.query) });
}

// GET /api/graduation-plans/:id
async function details(req, res) {
  res.json({ plan: await plans.getPlanFor(req.params.id, req.user) });
}

// PUT /api/graduation-plans/:id   { assignments }   update a draft (Req 104)
async function update(req, res) {
  res.json({ plan: await plans.updatePlan({ id: req.params.id, advisorId: req.user._id, assignments: req.body?.assignments }) });
}

// DELETE /api/graduation-plans/:id   delete a draft (Req 105)
async function remove(req, res) {
  res.json(await plans.deletePlan({ id: req.params.id, advisorId: req.user._id }));
}

// POST /api/graduation-plans/:id/submit   { assignments? }   submit a finished plan (Req 107)
async function submit(req, res) {
  res.json({ plan: await plans.submitPlan({ id: req.params.id, advisorId: req.user._id, assignments: req.body?.assignments }) });
}

// GET /api/graduation-plans?status=&advisorId=&from=&to=&q=&page=   Coordinator (Req 110-112)
async function list(req, res) {
  res.json(await plans.listSubmitted(req.query));
}

// GET /api/graduation-plans/options   filter values (Req 111)
async function options(req, res) {
  res.json(await plans.reviewFilterOptions());
}

// POST /api/graduation-plans/:id/decision   { decision: 'ACCEPT' | 'REJECT', note }   (Req 113)
async function decide(req, res) {
  res.json({ plan: await plans.decidePlan(req.params.id, { decision: req.body?.decision, note: req.body?.note, by: req.user._id }) });
}

// GET /api/graduation-plans/me   the Advising Student's accepted plan (Req 114)
async function myPlan(req, res) {
  res.json({ plan: await plans.myAcceptedPlan(req.user._id) });
}

module.exports = { planning, preview, create, mine, details, update, remove, submit, list, options, decide, myPlan };
