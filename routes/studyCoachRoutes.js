// Sprint 3, Feature 2 (services/studyCoach.js): the AI Study Coach. Mounted at /api/study-coach.
// Advising Student, own data only (the id comes from the login):
//   GET  /me                              weak areas, risky current courses, their plans and this week's progress
//   POST /me/plans                        { course_code } make (or remake) the study plan for a risky course
//   PUT  /me/plans/:courseCode/progress   { task, done } tick off one of this week's tasks
//   POST /me/plans/:courseCode/chat       { message } ask the coach about the course (503 when the AI is down)
// Advisor / Coordinator (any advising student, like the academic history, Req 54):
//   GET  /students/:studentRef            the same overview with each plan's progress, without the chat
const express = require('express');
const { protect, requireRole } = require('../middleware/auth');
const { handleErrors } = require('../services/httpError');
const coach = require('../services/studyCoach');

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
router.use(protect);

const me = (req) => ({ userId: req.user._id, courseCode: req.params.courseCode, body: req.body });
router.get('/me', requireRole('STUDENT'), wrap(async (req, res) => res.json(await coach.myOverview(me(req)))));
router.post('/me/plans', requireRole('STUDENT'), wrap(async (req, res) => res.json(await coach.createPlan(me(req)))));
router.put('/me/plans/:courseCode/progress', requireRole('STUDENT'), wrap(async (req, res) => res.json(await coach.setProgress(me(req)))));
router.post('/me/plans/:courseCode/chat', requireRole('STUDENT'), wrap(async (req, res) => res.json(await coach.chat(me(req)))));
router.get('/students/:studentRef', requireRole('ADVISOR', 'COORDINATOR'),
  wrap(async (req, res) => res.json(await coach.studentOverview({ studentRef: req.params.studentRef }))));

router.use(handleErrors);
module.exports = router;
