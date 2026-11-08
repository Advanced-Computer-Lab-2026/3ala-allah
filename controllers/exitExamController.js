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

module.exports = { studentRequests, create, mine };
