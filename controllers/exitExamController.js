// Person 7: exit-exam requests. Thin HTTP layer over services/exitExams.js.
// Student access (any ADVISOR / COORDINATOR may open an advising student) is checked by middleware/studentAccess.js.
const exitExams = require('../services/exitExams');

// GET /api/exit-exams/student/:studentRef   eligibility + this student's requests (Req 108)
async function studentRequests(req, res) {
  res.json(await exitExams.eligibility(req.target.profile));
}

// POST /api/exit-exams/student/:studentRef   { courseCode, reasonType, explanation }   (Req 108)
async function create(req, res) {
  const { profile, user } = req.target;
  const request = await exitExams.createRequest({ profile, user, advisorId: req.user._id, body: req.body });
  res.status(201).json({ request });
}

// GET /api/exit-exams/mine   requests this Advisor submitted
async function mine(req, res) {
  res.json({ requests: await exitExams.listByAdvisor(req.user._id) });
}

// GET /api/exit-exams?status=&q=&page=&limit=   Coordinator list (Req 109)
async function list(req, res) {
  res.json(await exitExams.listAll(req.query));
}

// GET /api/exit-exams/:id   Coordinator, or the Advisor who requested it
async function details(req, res) {
  const request = await exitExams.details(req.params.id);
  if (req.user.role === 'ADVISOR' && request.requestedBy?.id !== req.user._id) {
    return res.status(403).json({ message: 'You can only open exit-exam requests you submitted.' });
  }
  res.json({ request });
}

// POST /api/exit-exams/:id/decision   { decision: 'APPROVE' | 'REJECT', note }   (Req 109)
async function decide(req, res) {
  res.json({ request: await exitExams.decide(req.params.id, { decision: req.body?.decision, note: req.body?.note, by: req.user._id }) });
}

// GET /api/exit-exams/me   the Advising Student's own requests (Req 115)
async function myRequests(req, res) {
  res.json({ requests: await exitExams.forStudent(req.user._id) });
}

module.exports = { studentRequests, create, mine, list, details, decide, myRequests };
