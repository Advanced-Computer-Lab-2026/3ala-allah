// Person 4 (Sprint 2): an advising student's draft schedule. Mounted at /api/draft-schedules. Advisor and Coordinator only.
//   GET    /:studentRef                       the draft (or "none yet") with credit hours, issues and preferences   Req 62, 73, 74, 79
//   POST   /:studentRef                       create an open draft schedule                                       Req 62
//   GET    /:studentRef/eligible-courses      courses that can be added now                                       Req 71
//   POST   /:studentRef/courses               add an eligible non-mandatory course                                Req 71
//   DELETE /:studentRef/courses/:courseCode   remove a non-mandatory course                                       Req 72
//   GET    /:studentRef/credit-hours          selected, allowed, extra and remaining hours                        Req 73
//   PUT    /:studentRef                       save the incomplete draft (notes) to continue later                 Req 74
//   GET    /:studentRef/validation            all validation issues                                               Req 79
//   POST   /:studentRef/ready-for-review      mark it Ready for Student Review                                    Req 80
// Person 5 (services/draftSlots.js):
//   GET    /:studentRef/courses/:courseCode/slots           the course's lecture, tutorial and lab slots, seats left  Req 75
//   PUT    /:studentRef/courses/:courseCode/slots           { slotIds, version? } assign or change slots              Req 76, 77
//   DELETE /:studentRef/courses/:courseCode/slots/:slotId   ?version= remove an assigned slot                         Req 78
//   GET    /:studentRef/process-status      can it be processed or reopened now, and what blocks processing         Req 81, 82
//   POST   /:studentRef/process             { version? } process a valid schedule                                     Req 81
//   POST   /:studentRef/reopen              { reason, version? } reopen a processed schedule                          Req 82
// Sprint 3, Feature 1 (services/scheduleBuilder.js): the AI Schedule Builder.
//   GET    /:studentRef/ai-builder              AI status, the student's own words, rules from saved preferences
//   POST   /:studentRef/ai-builder/parse        { text } plain-language wishes -> exact rules (the AI; 503 if it is down)
//   POST   /:studentRef/ai-builder/preview      { rules, keepAssigned?, addCourses? } build a schedule, save nothing
//   POST   /:studentRef/ai-builder/explain      same body: the AI's explanation of that schedule (built-in text if down)
//   POST   /:studentRef/ai-builder/apply        { courses: [{ course_code, slot_ids }], version } write it into the draft
// :studentRef = the student's id or GUC student ID (64-12345). Every route takes ?termId= (default: the advising term).
// Any Advisor or Coordinator can read; only the assigned Advisor or a Coordinator can change (services/draftSchedules.js).
const express = require('express');
const { protect, requireRole } = require('../middleware/auth');
const { handleErrors } = require('../services/httpError');
const c = require('../controllers/draftScheduleController');
const slots = require('../services/draftSlots');
const processing = require('../services/draftProcessing');
const builder = require('../services/scheduleBuilder');

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);

router.use(protect, requireRole('ADVISOR', 'COORDINATOR'));

router.get('/:studentRef', wrap(c.getDraft));
router.post('/:studentRef', wrap(c.createDraft));
router.put('/:studentRef', wrap(c.saveDraft));
router.get('/:studentRef/eligible-courses', wrap(c.eligibleCourses));
router.post('/:studentRef/courses', wrap(c.addCourse));
router.delete('/:studentRef/courses/:courseCode', wrap(c.removeCourse));
router.get('/:studentRef/credit-hours', wrap(c.creditHours));
router.get('/:studentRef/validation', wrap(c.validation));
router.post('/:studentRef/ready-for-review', wrap(c.markReady));

// Req 75-78: slots of one course in the draft.
const viewer = (req) => ({ role: req.user.role, _id: req.user._id });
const where = (req) => ({ studentRef: req.params.studentRef, courseCode: req.params.courseCode, termId: req.query.termId || req.body?.termId });
router.get('/:studentRef/courses/:courseCode/slots', wrap(async (req, res) => res.json(await slots.courseSlots(where(req)))));
router.put('/:studentRef/courses/:courseCode/slots', wrap(async (req, res) => {
  res.json(await slots.assignSlots({ ...where(req), body: req.body, viewer: viewer(req) }));
}));
router.delete('/:studentRef/courses/:courseCode/slots/:slotId', wrap(async (req, res) => {
  res.json(await slots.removeSlot({ ...where(req), slotId: req.params.slotId, version: req.query.version, viewer: viewer(req) }));
}));

// Req 81-82: process and reopen.
router.get('/:studentRef/process-status', wrap(async (req, res) => res.json(await processing.finalState({ ...where(req), viewer: viewer(req) }))));
router.post('/:studentRef/process', wrap(async (req, res) => {
  res.json(await processing.processSchedule({ ...where(req), body: req.body, viewer: viewer(req) }));
}));
router.post('/:studentRef/reopen', wrap(async (req, res) => {
  res.json(await processing.reopenSchedule({ ...where(req), body: req.body, viewer: viewer(req) }));
}));

// Sprint 3, Feature 1: the AI Schedule Builder.
router.get('/:studentRef/ai-builder', wrap(async (req, res) => res.json(await builder.builderInfo(where(req)))));
router.post('/:studentRef/ai-builder/parse', wrap(async (req, res) => res.json(await builder.parseWishes({ text: req.body?.text }))));
router.post('/:studentRef/ai-builder/preview', wrap(async (req, res) => {
  res.json(await builder.preview({ ...where(req), body: req.body, viewer: viewer(req) }));
}));
router.post('/:studentRef/ai-builder/explain', wrap(async (req, res) => {
  res.json(await builder.explain({ ...where(req), body: req.body, viewer: viewer(req) }));
}));
router.post('/:studentRef/ai-builder/apply', wrap(async (req, res) => {
  res.json(await builder.apply({ ...where(req), body: req.body, viewer: viewer(req) }));
}));

router.use(handleErrors);
module.exports = router;
