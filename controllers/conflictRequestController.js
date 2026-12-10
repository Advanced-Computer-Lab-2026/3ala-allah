// Sprint 3, Feature 5: One-Time Conflict Request.
// Any student (normal or advising) can ask to miss one class session on one date because of a conflict (e.g. an
// evaluation in another course), attach proof, and ask to attend another group that week, get a make-up session,
// or be excused. The student's Advisor (advising students) or any Coordinator accepts or rejects it on one screen.
//
// Student:   GET  /api/conflict-requests/options            own classes and the term's teaching dates
//            GET  /api/conflict-requests/alternatives       ?slot_id=&date=  other groups that week without a clash
//            POST /api/conflict-requests                    submit (with the proof file as base64)
//            GET  /api/conflict-requests/mine               own requests
//            POST /api/conflict-requests/:id/withdraw       withdraw a pending request
// Reviewer:  GET  /api/conflict-requests                    ?status=Pending|Approved|Rejected|Withdrawn|all
//            POST /api/conflict-requests/:id/decision       { decision: APPROVE|REJECT, note }
// Both:      GET  /api/conflict-requests/:id/evidence       the proof file
const AcademicTerm = require('../models/AcademicTerm');
const ConflictRequest = require('../models/ConflictRequest');
const { REASON_TYPES, REQUESTED_ACTIONS, STATUSES } = require('../models/ConflictRequest');
const CourseOffering = require('../models/CourseOffering');
const StudentProfile = require('../models/StudentProfile');
const User = require('../models/User');
const { HttpError } = require('../services/httpError');
const { createNotification, createNotifications } = require('../services/inAppNotifications');
const { alternativeGroups, checkSessionDate, readEvidence } = require('../services/conflictRules');
const { scheduleOf } = require('./scheduleController');

const TYPE_WORD = { LECTURE: 'lecture', TUTORIAL: 'tutorial', LAB: 'lab' };
const ACTION_LABEL = { ATTEND_OTHER_GROUP: 'attend another group', MAKEUP_SESSION: 'a make-up session', EXCUSED_ABSENCE: 'an excused absence' };

// The student's current schedule; a schedule they cannot see yet (an advising draft) means no classes to report.
async function myScheduleOrFail(studentId) {
  try {
    return await scheduleOf(String(studentId), { asStudent: true });
  } catch (error) {
    if (error.status === 404) throw new HttpError(409, 'You need a schedule before you can report a class conflict.');
    throw error;
  }
}

function findMySlot(schedule, slotId) {
  const slot = schedule.slots.find((s) => s.slot_id === slotId);
  if (!slot) throw new HttpError(400, 'Choose one of the classes in your schedule.', { errors: { slot_id: 'Not one of your classes.' } });
  return slot;
}

const snapshot = (s) => ({ slot_id: s.slot_id, type: s.type, group_number: s.group_number, day: s.day,
  start_time: s.start_time, end_time: s.end_time, room: s.room });

const classLabel = (r) => `${r.course_code} ${TYPE_WORD[r.slot.type] ?? r.slot.type} ${r.slot.group_number}`;

/** Who may decide this student's requests: their assigned Advisor (advising students) and every Coordinator. */
async function canReview(user, studentId) {
  if (user.role === 'COORDINATOR') return true;
  if (user.role !== 'ADVISOR') return false;
  const profile = await StudentProfile.findById(studentId).select('assigned_advisor_id').lean();
  return Boolean(profile && profile.assigned_advisor_id === user._id);
}

async function view(requests) {
  const ids = [...new Set(requests.flatMap((r) => [r.student_id, r.reviewer_id]).filter(Boolean))];
  const [users, profiles] = await Promise.all([
    User.find({ _id: { $in: ids } }).select('full_name guc_email').lean(),
    StudentProfile.find({ _id: { $in: ids } }).select('guc_student_id').lean(),
  ]);
  const u = new Map(users.map((x) => [x._id, x]));
  const p = new Map(profiles.map((x) => [x._id, x]));
  return requests.map((r) => ({
    _id: r._id, status: r.status, student_type: r.student_type, term_id: r.term_id,
    student: { student_id: r.student_id, full_name: u.get(r.student_id)?.full_name ?? null,
      guc_email: u.get(r.student_id)?.guc_email ?? null, guc_student_id: p.get(r.student_id)?.guc_student_id ?? null },
    course_code: r.course_code, course_name: r.course_name, slot: r.slot, session_date: r.session_date,
    reason_type: r.reason_type, reason_details: r.reason_details, requested_action: r.requested_action,
    alternative: r.alternative ?? null, evidence: r.evidence,
    reviewer: r.reviewer_id ? { user_id: r.reviewer_id, full_name: u.get(r.reviewer_id)?.full_name ?? null } : null,
    decision_note: r.decision_note, decided_at: r.decided_at, created_at: r.created_at,
  }));
}

// GET /api/conflict-requests/options
async function options(req, res) {
  const schedule = await myScheduleOrFail(req.user._id);
  const term = await AcademicTerm.findById(schedule.term?.term_id).lean();
  res.json({
    term: term ? { term_id: term._id, name: term.name, teaching_start: term.teaching_start, teaching_end: term.teaching_end } : null,
    slots: schedule.slots,
    reason_types: REASON_TYPES,
    requested_actions: REQUESTED_ACTIONS,
  });
}

async function alternativesFor(studentId, slotId, date) {
  const schedule = await myScheduleOrFail(studentId);
  const slot = findMySlot(schedule, slotId);
  const term = await AcademicTerm.findById(schedule.term?.term_id).lean();
  const dateError = checkSessionDate(date, slot, term);
  if (dateError) throw new HttpError(400, dateError, { errors: { session_date: dateError } });
  const offering = await CourseOffering.findById(slot.offering_id).lean();
  const alternatives = offering ? alternativeGroups({ offering, slot, date, mySlots: schedule.slots }) : [];
  return { schedule, slot, term, alternatives };
}

// GET /api/conflict-requests/alternatives?slot_id=&date=
async function alternatives(req, res) {
  const { alternatives: list } = await alternativesFor(req.user._id, String(req.query.slot_id ?? ''), String(req.query.date ?? ''));
  res.json({ alternatives: list });
}

// POST /api/conflict-requests
async function submit(req, res) {
  const body = req.body ?? {};
  const errors = {};
  if (!REASON_TYPES.includes(body.reason_type)) errors.reason_type = 'Choose the reason for the conflict.';
  const details = typeof body.reason_details === 'string' ? body.reason_details.trim() : '';
  if (!details) errors.reason_details = 'Describe the conflict, e.g. which evaluation and when.';
  else if (details.length > 500) errors.reason_details = 'Keep the description under 500 characters.';
  if (!REQUESTED_ACTIONS.includes(body.requested_action)) errors.requested_action = 'Choose what you are asking for.';
  const proof = readEvidence(body.evidence);
  if (proof.error) errors.evidence = proof.error;
  if (Object.keys(errors).length) throw new HttpError(400, Object.values(errors)[0], { errors });

  const profile = await StudentProfile.findById(req.user._id).lean();
  if (!profile) throw new HttpError(404, 'Student not found.');
  const { schedule, slot, alternatives: list } = await alternativesFor(req.user._id, String(body.slot_id ?? ''), String(body.session_date ?? ''));

  let alternative = null;
  if (body.requested_action === 'ATTEND_OTHER_GROUP') {
    const chosen = list.find((a) => a.slot_id === body.alternative_slot_id);
    if (!chosen) {
      throw new HttpError(400, list.length ? 'Choose the other group you want to attend.' : 'No other group fits your schedule that week. Ask for a make-up session or an excused absence instead.',
        { errors: { alternative_slot_id: 'Choose a group from the list.' } });
    }
    alternative = { ...snapshot(chosen), date: chosen.date };
  }

  const duplicate = await ConflictRequest.exists({ student_id: req.user._id, 'slot.slot_id': slot.slot_id,
    session_date: body.session_date, status: 'Pending' });
  if (duplicate) throw new HttpError(409, 'You already have a pending request for this class on this date.');

  const request = await ConflictRequest.create({
    student_id: req.user._id, student_type: profile.student_type, term_id: schedule.term.term_id,
    offering_id: slot.offering_id, course_code: slot.course_code, course_name: slot.course_name, slot: snapshot(slot),
    session_date: body.session_date, reason_type: body.reason_type, reason_details: details,
    requested_action: body.requested_action, alternative,
    evidence: { file_name: proof.file.file_name, mime_type: proof.file.mime_type, size_bytes: proof.file.size_bytes },
    evidence_data: proof.file.buffer,
  });

  // Tell whoever can decide it: the assigned Advisor and the Coordinators. A notification problem never undoes the request.
  try {
    const coordinators = await User.find({ role: 'COORDINATOR', account_status: 'ACTIVE' }).select('_id').lean();
    const reviewers = [...coordinators.map((c) => c._id), profile.assigned_advisor_id].filter(Boolean);
    const who = `${req.user.full_name} (${profile.guc_student_id})`;
    await createNotifications(reviewers, `New one-time conflict request: ${who} asks for ${ACTION_LABEL[request.requested_action]} `
      + `for ${classLabel(request)} on ${request.session_date}.`);
  } catch (error) { console.error('Conflict request notification failed:', error.message); }

  res.status(201).json((await view([request.toObject()]))[0]);
}

// GET /api/conflict-requests/mine
async function mine(req, res) {
  const rows = await ConflictRequest.find({ student_id: req.user._id }).sort({ created_at: -1 }).lean();
  res.json(await view(rows));
}

// POST /api/conflict-requests/:id/withdraw
async function withdraw(req, res) {
  const updated = await ConflictRequest.findOneAndUpdate({ _id: req.params.id, student_id: req.user._id, status: 'Pending' },
    { $set: { status: 'Withdrawn' } }, { returnDocument: 'after' }).lean();
  if (!updated) {
    const exists = await ConflictRequest.exists({ _id: req.params.id, student_id: req.user._id });
    throw new HttpError(exists ? 409 : 404, exists ? 'Only a pending request can be withdrawn.' : 'Request not found.');
  }
  res.json((await view([updated]))[0]);
}

// GET /api/conflict-requests?status=
async function list(req, res) {
  const status = String(req.query.status ?? 'Pending');
  if (status !== 'all' && !STATUSES.includes(status)) {
    throw new HttpError(400, 'Unknown status.', { errors: { allowed: [...STATUSES, 'all'] } });
  }
  const filter = status === 'all' ? {} : { status };
  if (req.user.role === 'ADVISOR') {
    const mineIds = (await StudentProfile.find({ assigned_advisor_id: req.user._id }).select('_id').lean()).map((p) => p._id);
    filter.student_id = { $in: mineIds };
  }
  const rows = await ConflictRequest.find(filter).sort({ created_at: status === 'Pending' ? 1 : -1 }).limit(500).lean();
  res.json(await view(rows));
}

// POST /api/conflict-requests/:id/decision
async function decide(req, res) {
  const { decision } = req.body ?? {};
  const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
  if (!['APPROVE', 'REJECT'].includes(decision)) throw new HttpError(400, 'Choose Approve or Reject.', { errors: { decision: 'Approve or Reject.' } });
  if (decision === 'REJECT' && !note) throw new HttpError(400, 'Give the student a reason for the rejection.', { errors: { note: 'Required when rejecting.' } });
  if (note.length > 500) throw new HttpError(400, 'Keep the note under 500 characters.', { errors: { note: 'Too long.' } });

  const request = await ConflictRequest.findById(req.params.id).lean();
  if (!request || !(await canReview(req.user, request.student_id))) throw new HttpError(404, 'Request not found.');
  const updated = await ConflictRequest.findOneAndUpdate({ _id: request._id, status: 'Pending' }, { $set: {
    status: decision === 'APPROVE' ? 'Approved' : 'Rejected', reviewer_id: req.user._id, decision_note: note, decided_at: new Date(),
  } }, { returnDocument: 'after' }).lean();
  if (!updated) throw new HttpError(409, 'This request has already been decided or withdrawn.');

  const outcome = decision === 'APPROVE' ? 'approved' : 'rejected';
  const extra = decision === 'APPROVE' && updated.alternative
    ? ` Attend ${TYPE_WORD[updated.alternative.type] ?? ''} group ${updated.alternative.group_number} on ${updated.alternative.date} `
      + `${updated.alternative.start_time}-${updated.alternative.end_time} in ${updated.alternative.room}.`
    : '';
  try {
    await createNotification(updated.student_id, `Your one-time conflict request for ${classLabel(updated)} on ${updated.session_date} `
      + `was ${outcome}.${extra}${note ? ` Note: ${note}` : ''}`);
  } catch (error) { console.error('Conflict decision notification failed:', error.message); }
  res.json((await view([updated]))[0]);
}

// GET /api/conflict-requests/:id/evidence
async function evidence(req, res) {
  const request = await ConflictRequest.findById(req.params.id).select('+evidence_data').lean();
  const allowed = request && (request.student_id === req.user._id || (await canReview(req.user, request.student_id)));
  if (!allowed) throw new HttpError(404, 'Request not found.');
  const data = Buffer.from(request.evidence_data.buffer ?? request.evidence_data);
  res.set('Content-Type', request.evidence.mime_type);
  res.set('Content-Disposition', `inline; filename="${request.evidence.file_name.replace(/"/g, '')}"`);
  res.set('Cache-Control', 'private, no-store');
  res.send(data);
}

module.exports = { options, alternatives, submit, mine, withdraw, list, decide, evidence };
