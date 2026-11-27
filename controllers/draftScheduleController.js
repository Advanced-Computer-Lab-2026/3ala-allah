// Person 4 (Sprint 2, Req 62, 71-74, 79, 80). Thin HTTP layer over services/draftSchedules.js.
// Roles are checked by routes/draftScheduleRoutes.js; who may CHANGE a draft (assigned Advisor or Coordinator) by the service.
const drafts = require('../services/draftSchedules');

const viewer = (req) => ({ role: req.user.role, _id: req.user._id });
const ref = (req) => ({ studentRef: req.params.studentRef, termId: req.query.termId || req.body?.termId });

// GET    /api/draft-schedules/:studentRef?termId=                      the draft, credit hours, issues, preferences (Req 62, 73, 74, 79)
async function getDraft(req, res) { res.json(await drafts.getDraft({ ...ref(req), viewer: viewer(req) })); }
// POST   /api/draft-schedules/:studentRef   { termId? }                create an open draft (Req 62)
async function createDraft(req, res) { res.status(201).json(await drafts.createDraft({ ...ref(req), viewer: viewer(req) })); }
// GET    /api/draft-schedules/:studentRef/eligible-courses?termId=     courses that can be added, and why the others cannot (Req 71)
async function eligibleCourses(req, res) { res.json(await drafts.eligibleCourses(ref(req))); }
// POST   /api/draft-schedules/:studentRef/courses   { courseCode | offeringId, version? }   (Req 71)
async function addCourse(req, res) { res.json(await drafts.addCourse({ ...ref(req), body: req.body, viewer: viewer(req) })); }
// DELETE /api/draft-schedules/:studentRef/courses/:courseCode?version=   (Req 72)
async function removeCourse(req, res) {
  res.json(await drafts.removeCourse({ ...ref(req), courseCode: req.params.courseCode, version: req.query.version, viewer: viewer(req) }));
}
// GET    /api/draft-schedules/:studentRef/credit-hours?termId=         selected / allowed / extra / remaining (Req 73)
async function creditHours(req, res) { res.json(await drafts.creditHours(ref(req))); }
// PUT    /api/draft-schedules/:studentRef   { notes?, version? }       save the incomplete draft (Req 74)
async function saveDraft(req, res) { res.json(await drafts.saveDraft({ ...ref(req), body: req.body, viewer: viewer(req) })); }
// GET    /api/draft-schedules/:studentRef/validation?termId=           every validation issue (Req 79)
async function validation(req, res) { res.json(await drafts.validation(ref(req))); }
// POST   /api/draft-schedules/:studentRef/ready-for-review   { version? }   (Req 80)
async function markReady(req, res) { res.json(await drafts.markReady({ ...ref(req), body: req.body, viewer: viewer(req) })); }

module.exports = { getDraft, createDraft, eligibleCourses, addCourse, removeCourse, creditHours, saveDraft, validation, markReady };
