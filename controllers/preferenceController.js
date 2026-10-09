// Req 57: an Advising Student submits or updates their scheduling preferences before the
//         advising deadline (ranked by priority; optional note)
// Req 58: Advisor / Coordinator views a student's latest preferences, priority order and
//         last update time while creating or updating the draft schedule
const SchedulingPreference = require('../models/SchedulingPreference');
const { validatePreferences, describeItem } = require('../services/preferenceRules');
const externalData = require('../services/externalData');
const { HttpError, loadStudent, assertCanView } = require('../services/studentAccess');

function toResponse(doc) {
  if (!doc) return { submitted: false, items: [], note: '', submittedAt: null, updatedAt: null };
  return {
    submitted: true,
    items: [...doc.items]
      .sort((a, b) => a.priority - b.priority)
      .map((it) => ({ ...it, label: describeItem(it) })),
    note: doc.note || '',
    submittedAt: doc.submitted_at || doc.created_at || null,
    updatedAt: doc.updated_at || null,
  };
}

async function deadlineInfo(now = new Date()) {
  const term = await externalData.currentAdvisingTerm(now);
  const deadline = term?.advisingDeadline || null;
  return { term: term?.name || null, advisingDeadline: deadline, deadlinePassed: Boolean(deadline && now > deadline) };
}

// GET /api/preferences/me   (Req 57 — load the form)
async function getMyPreferences(req, res, next) {
  try {
    const { profile } = await loadStudent('me', req.user);
    assertCanView(req.user, profile);
    const [doc, deadline] = await Promise.all([SchedulingPreference.findById(profile._id).lean(), deadlineInfo()]);
    res.json({ ...toResponse(doc), ...deadline });
  } catch (err) {
    next(err);
  }
}

// PUT /api/preferences/me   body: { items: [{type, day?, from?, to?, group?}, ...], note }
// items are sent in priority order (first = most important). Replaces the previous submission.
async function saveMyPreferences(req, res, next) {
  try {
    const { profile } = await loadStudent('me', req.user);
    assertCanView(req.user, profile);

    const deadline = await deadlineInfo();
    if (deadline.deadlinePassed) {
      throw new HttpError(403, 'The advising deadline has passed, so preferences can no longer be changed');
    }
    const result = validatePreferences(req.body);
    if (!result.ok) return res.status(400).json({ message: 'Please fix the highlighted preferences', errors: result.errors });

    const now = new Date();
    const doc = await SchedulingPreference.findOneAndUpdate(
      { _id: profile._id },
      { $set: { items: result.value.items, note: result.value.note }, $setOnInsert: { submitted_at: now } },
      { upsert: true, returnDocument: 'after', runValidators: true }
    ).lean();
    res.json({ message: 'Your preferences were saved', ...toResponse(doc), ...deadline });
  } catch (err) {
    next(err);
  }
}

// GET /api/preferences/:studentId   (Req 58 — Advisor / Coordinator)
async function getStudentPreferences(req, res, next) {
  try {
    const { profile } = await loadStudent(req.params.studentId, req.user);
    assertCanView(req.user, profile);
    const doc = await SchedulingPreference.findById(profile._id).lean();
    res.json({
      ...toResponse(doc),
      reminder: 'Preferences are not guaranteed. They never override mandatory courses, prerequisites, ' +
        'published offerings, capacity, timetable clashes or credit-hour limits.',
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { getMyPreferences, saveMyPreferences, getStudentPreferences, toResponse };
