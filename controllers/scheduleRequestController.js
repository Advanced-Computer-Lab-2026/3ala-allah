const AcademicTerm = require('../models/AcademicTerm');
const GroupAssignment = require('../models/GroupAssignment');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const ScheduleRequest = require('../models/ScheduleRequest');
const StudentProfile = require('../models/StudentProfile');
const User = require('../models/User');
const { HttpError } = require('../services/httpError');
const { buildSchedule, findAssignment, listEligibleGroups } = require('../services/scheduleService');
const { scheduleOf } = require('./scheduleController');
const { termStatus } = require('../services/termRules');
const { recordWorkflowAction } = require('../services/workflowStatus');
const { notifyAdvisorOfSlotChange } = require('../services/advisorNotifications');

const courseSet = template => JSON.stringify([...new Set(template.entries.map(entry => entry.course_code))].sort());

async function standardSchedule(studentId, termId) {
  const profile = await StudentProfile.findById(studentId).lean();
  if (profile?.student_type !== 'NORMAL') return null;
  const assignment = termId
    ? await GroupAssignment.findOne({ student_id: studentId, term_id: termId })
    : await findAssignment(studentId);
  if (!assignment) return null;
  const template = await ScheduleTemplate.findOne({
    _id: assignment.template_id, term_id: assignment.term_id, is_published: true,
  }).lean();
  if (!template?.entries.length) return null;
  const schedule = await buildSchedule({ termId: template.term_id, entries: template.entries, studyGroup: {
    template_id: template._id, study_group: template.study_group, semester: template.semester, major: template.major,
  } });
  if (schedule.warnings.length || !schedule.slots.length) return null;
  return { assignment, template, schedule };
}

async function swapDeadlineOpen(termId) {
  const term = await AcademicTerm.findById(termId).lean();
  return Boolean(term && termStatus(term).swapOpen);
}

function swapView(request, status = request.status) {
  return {
    _id: request._id, status, term_id: request.term_id, current_schedule: request.current_schedule,
    desired_groups: request.desired_groups, desired_template_ids: request.desired_template_ids, created_at: request.created_at,
  };
}

// Group numbers repeat across majors and semesters (CS group 2, DMET group 2), so lists show the full group name.
const groupLabel = (t) => `${t.major} semester ${t.semester}, group ${t.study_group}`;
async function addGroupLabels(views) {
  const ids = [...new Set(views.flatMap((v) => v.desired_template_ids ?? []))];
  const templates = new Map((await ScheduleTemplate.find({ _id: { $in: ids } }).select('major semester study_group').lean())
    .map((t) => [t._id, groupLabel(t)]));
  for (const v of views) v.desired_group_labels = (v.desired_template_ids ?? []).map((tid) => templates.get(tid)).filter(Boolean);
  return views;
}

async function expireOpenSwap(studentId) {
  const previous = await ScheduleRequest.findOne({ kind: 'SWAP', student_id: studentId, status: 'Open' });
  if (previous && !(await swapDeadlineOpen(previous.term_id))) {
    previous.status = 'Expired';
    await previous.save();
    await recordWorkflowAction(studentId, 'SWAP_EXPIRED', studentId);
    return null;
  }
  return previous;
}

async function submitSwap(req, res) {
  const id = req.user._id;
  const mine = await standardSchedule(id);
  if (!mine || !(await swapDeadlineOpen(mine.assignment.term_id))) {
    throw new HttpError(409, 'A processed standard schedule and an open swap deadline are required.');
  }
  const selected = req.body?.desired_template_ids;
  const choices = await listEligibleGroups(id);
  const valid = new Map(choices.groups.map(group => [group.template_id, group.study_group]));
  if (!Array.isArray(selected) || !selected.length || selected.some(key => !valid.has(key))) {
    throw new HttpError(400, 'Select at least one eligible group.');
  }
  if (await expireOpenSwap(id)) throw new HttpError(409, 'You already have an open swap request.');
  const request = await ScheduleRequest.create({
    student_id: id, term_id: mine.assignment.term_id, kind: 'SWAP', status: 'Open',
    source_template_id: mine.template._id, desired_template_ids: [...new Set(selected)],
    desired_groups: [...new Set(selected.map(key => valid.get(key)))], current_schedule: mine.schedule,
  });
  await recordWorkflowAction(id, 'SWAP_REQUESTED', id);
  await require('../services/p6Notifications').notifyStudentEvent({ type: 'SWAP_OPEN', studentId: id, eventId: request._id, message: 'Your whole-schedule swap request is open.' });
  const candidates = await GroupAssignment.find({ term_id: request.term_id, template_id: { $in: request.desired_template_ids }, student_id: { $ne: id } }).lean();
  for (const candidate of candidates) {
    const partner = await standardSchedule(candidate.student_id, request.term_id);
    if (partner && await eligiblePartner(request, candidate.student_id, partner)) {
      await require('../services/p6Notifications').notifyStudentEvent({ type: 'SWAP_OPEN', studentId: candidate.student_id, eventId: request._id, message: 'An anonymous whole-schedule swap matching your registered courses is open. View Swap groups.' });
    }
  }
  res.status(201).json(swapView(request));
}

async function eligiblePartner(request, viewerId, mine) {
  if (request.student_id === viewerId || !request.desired_template_ids.includes(mine.template._id)) return null;
  if (!(await User.exists({ _id: request.student_id, account_status: 'ACTIVE' }))) return null;
  const theirs = await standardSchedule(request.student_id, request.term_id);
  if (theirs?.template._id !== request.source_template_id || courseSet(theirs.template) !== courseSet(mine.template)) return null;
  return theirs;
}

async function listSwaps(req, res) {
  const id = req.user._id;
  const history = await ScheduleRequest.find({ kind: 'SWAP', $or: [{ student_id: id }, { partner_id: id }] }).sort('-created_at').lean();
  const requests = [];
  for (const row of history) {
    const expired = row.status === 'Open' && !(await swapDeadlineOpen(row.term_id));
    const view = swapView(row, expired ? 'Expired' : row.status);
    view.can_withdraw = row.student_id === id && view.status === 'Open';
    view.completed_by_you = row.partner_id === id; // the viewer accepted someone else's request
    requests.push(view);
  }
  const eligible = [];
  const mine = await standardSchedule(id);
  if (mine && await swapDeadlineOpen(mine.assignment.term_id)) {
    const open = await ScheduleRequest.find({ kind: 'SWAP', status: 'Open', term_id: mine.assignment.term_id,
      student_id: { $ne: id }, desired_template_ids: mine.template._id }).sort('-created_at').lean();
    for (const request of open) {
      const theirs = await eligiblePartner(request, id, mine);
      if (theirs) eligible.push({ ...swapView(request), current_schedule: theirs.schedule });
    }
  }
  await addGroupLabels([...requests, ...eligible]);
  res.json({ requests, eligible });
}

async function completeSwap(req, res) {
  const id = req.user._id;
  const request = await ScheduleRequest.findOne({ _id: req.params.id, kind: 'SWAP', status: 'Open' });
  if (!request) throw new HttpError(409, 'This swap is no longer open.');
  const mine = await standardSchedule(id, request.term_id);
  const theirs = mine && await eligiblePartner(request, id, mine);
  if (!theirs || !(await swapDeadlineOpen(request.term_id))) throw new HttpError(409, 'This swap is no longer eligible.');
  // Each slot has the same total occupants after a one-for-one exchange.
  const pairs = [[mine.assignment, theirs.template], [theirs.assignment, mine.template]];
  for (const [assignment, template] of pairs) {
    assignment.set({ template_id: template._id, study_group: template.study_group, major: template.major, semester: template.semester });
    await assignment.save();
  }
  request.status = 'Completed';
  request.partner_id = id;
  await request.save();
  const other = await ScheduleRequest.findOne({ student_id: id, kind: 'SWAP', status: 'Open' });
  if (other) {
    other.status = 'Withdrawn';
    await other.save();
  }
  await recordWorkflowAction(request.student_id, 'SWAP_COMPLETED', id);
  await recordWorkflowAction(id, 'SWAP_COMPLETED', id);
  for (const recipient of [id, request.student_id]) await require('../services/p6Notifications').notifyStudentEvent({ type: 'SWAP_COMPLETED', studentId: recipient, eventId: request._id, message: 'Your whole-schedule swap is complete. View your updated schedule.' });
  res.json(swapView(request));
}

async function withdrawSwap(req, res) {
  const id = req.user._id;
  const request = await ScheduleRequest.findOne({ _id: req.params.id, student_id: id, kind: 'SWAP' });
  if (!request) throw new HttpError(404, 'Swap request not found.');
  if (request.status !== 'Open' || !(await swapDeadlineOpen(request.term_id))) {
    throw new HttpError(409, 'Only an open swap request can be withdrawn.');
  }
  request.status = 'Withdrawn';
  await request.save();
  await recordWorkflowAction(id, 'SWAP_WITHDRAWN', id);
  res.json(swapView(request));
}

function slotView(request) {
  const { _id, status, term_id, course_code, current_slot, preference, response, replacement_slot, created_at } = request;
  return { _id, status, term_id, course_code, current_slot, preference, response, replacement_slot, created_at };
}

async function submitSlotChange(req, res) {
  const id = req.user._id;
  const schedule = await scheduleOf(id, { asStudent: true });
  if (schedule.workflow_status !== 'Ready for Student Review') {
    throw new HttpError(409, 'Your advising schedule must be ready for student review.');
  }
  const term = await AcademicTerm.findById(schedule.term.term_id).lean();
  if (!term || !termStatus(term).advisingOpen) throw new HttpError(409, 'The advising deadline has passed.');
  const slot = schedule.slots.find(row => row.slot_id === req.body?.slot_id);
  if (!slot) throw new HttpError(400, 'Choose a slot assigned to you.');
  const preference = req.body?.preference ?? '';
  if (typeof preference !== 'string' || preference.length > 500) throw new HttpError(400, 'Enter a preference of up to 500 characters.');
  const request = await ScheduleRequest.create({
    kind: 'SLOT_CHANGE', student_id: id, term_id: term._id, status: 'Pending', offering_id: slot.offering_id,
    course_code: slot.course_code, component_type: slot.type, current_slot: slot, preference: preference.trim(),
  });
  await StudentProfile.updateOne({ _id: id }, { $addToSet: { pending_request_types: 'SLOT_CHANGE' } });
  await recordWorkflowAction(id, 'CHANGE_REQUESTED', id);
  // Req 119: the student's Advisor is told in-app.
  await notifyAdvisorOfSlotChange({ studentId: id, event: 'SUBMITTED', courseCode: request.course_code, componentType: request.component_type });
  res.status(201).json(slotView(request));
}

async function listSlotChanges(req, res) {
  const rows = await ScheduleRequest.find({ kind: 'SLOT_CHANGE', student_id: req.user._id }).sort('-created_at').lean();
  res.json(rows.map(slotView));
}

async function withdrawSlotChange(req, res) {
  const id = req.user._id;
  const request = await ScheduleRequest.findOne({ _id: req.params.id, student_id: id, kind: 'SLOT_CHANGE' });
  if (!request) throw new HttpError(404, 'Slot-change request not found.');
  if (request.status !== 'Pending') throw new HttpError(409, 'Only a pending slot-change request can be withdrawn.');
  request.status = 'Withdrawn';
  await request.save();
  const pending = await ScheduleRequest.exists({ student_id: id, kind: 'SLOT_CHANGE', status: 'Pending' });
  if (!pending) await StudentProfile.updateOne({ _id: id }, { $pull: { pending_request_types: 'SLOT_CHANGE' } });
  const profile = await StudentProfile.findById(id).lean();
  if (!pending && profile?.workflow_status === 'Change Request Pending') {
    await recordWorkflowAction(id, 'SENT_FOR_STUDENT_REVIEW', id);
  }
  // Req 119: the student's Advisor is told in-app.
  await notifyAdvisorOfSlotChange({ studentId: id, event: 'WITHDRAWN', courseCode: request.course_code, componentType: request.component_type });
  res.json(slotView(request));
}

module.exports = { submitSwap, listSwaps, completeSwap, withdrawSwap, submitSlotChange, listSlotChanges, withdrawSlotChange };
