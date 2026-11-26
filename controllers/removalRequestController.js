'use strict';
// Reqs 64-69
const data = require('../services/advisingData');
const config = require('../services/advisingConstants');
const { tryNotify, applyApprovedRemoval, setPendingRemovalFlag } = require('../services/advisingIntegration');
const Removal = require('../models/MandatoryRemovalRequest');
const Selection = require('../models/MandatorySelection');
const { validateRemovalRequest, normCode, getMandatoryCandidates } = require('../services/mandatoryCourses');
const { buildRemovalQuery } = require('../services/removalSearch');
const { REMOVAL_STATUS } = require('../services/advisingConstants');
const { httpError, termOf, userRef } = require('../services/advisingHelpers');

// Req 64 - Advisor creates a request
exports.create = async (req, res) => {
  const { studentId, courseCode, reasonType, reasonText } = req.body;
  if (!studentId || !courseCode) throw httpError(400, 'studentId and courseCode are required');
  const term = termOf(req.body);
  const student = await data.getStudent(studentId);
  if (!student) throw httpError(404, 'Student not found');

  const catalogue = await data.getCatalogue(student);
  const courseMap = data.toCourseMap(catalogue);
  const removed = (await Removal.find({ studentId: student.studentId, status: REMOVAL_STATUS.APPROVED }).lean()).map((r) => r.courseCode).concat(student.approvedRemovalCodes);
  const plannedCodes = getMandatoryCandidates(student.transcript, removed).map((c) => c.code);

  const check = validateRemovalRequest({ student, courseCode, reasonType, reasonText, plannedCodes, courseMap, extraRestrictedPairs: config.extraRestrictedPairs });
  if (!check.ok) throw httpError(422, check.errors[0], check.errors);

  const course = courseMap[normCode(courseCode)];
  const display = (course && course.displayCode) || courseCode;
  if (await Removal.exists({ studentId: student.studentId, courseCode: display, status: REMOVAL_STATUS.PENDING })) {
    throw httpError(409, 'A pending removal request already exists for this course');
  }
  const me = userRef(req);
  const doc = await Removal.create({
    studentId: student.studentId, studentName: student.fullName, courseCode: display, courseName: course && course.name,
    advisorId: me.id, advisorName: me.name, advisorEmail: me.email,
    academicYear: term.academicYear, season: term.season, reasonType, reasonText: String(reasonText).trim(),
  });
  await setPendingRemovalFlag(student.profileId, true);
  await require('../services/exitExams').notifyCoordinators(`Mandatory-course removal request for ${student.studentId} (${display}) requires a decision.`);
  res.status(201).json(doc);
};

// Reqs 65-67 - list / search / filter. Coordinator sees all; an Advisor only their own.
exports.list = async (req, res) => {
  const params = { ...req.query };
  if (req.user.role === 'ADVISOR') params.advisor = req.user.guc_email;
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const filter = buildRemovalQuery(params);
  const [items, total, advisors] = await Promise.all([
    Removal.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Removal.countDocuments(filter),
    Removal.aggregate([{ $group: { _id: '$advisorEmail', name: { $first: '$advisorName' } } }]),
  ]);
  res.json({ items, total, page, pages: Math.ceil(total / limit) || 1, advisors: advisors.map((a) => ({ email: a._id, name: a.name })) });
};

// Req 68 - details
exports.getOne = async (req, res) => {
  const doc = await Removal.findById(req.params.id).lean();
  if (!doc) throw httpError(404, 'Request not found');
  if (req.user.role === 'ADVISOR' && doc.advisorEmail !== userRef(req).email) throw httpError(403, 'You do not have access to this page.');
  res.json(doc);
};

// Req 69 - approve / reject with note
exports.decide = async (req, res) => {
  const { decision, responseNote } = req.body;
  if (![REMOVAL_STATUS.APPROVED, REMOVAL_STATUS.REJECTED].includes(decision)) throw httpError(400, 'decision must be Approved or Rejected');
  if (!responseNote || !String(responseNote).trim()) throw httpError(400, 'A response note is required');

  const me = userRef(req);
  // Atomic: only the first decision on a Pending request can succeed.
  const doc = await Removal.findOneAndUpdate(
    { _id: req.params.id, status: REMOVAL_STATUS.PENDING },
    { status: decision, responseNote: String(responseNote).trim(), decidedBy: { id: me.id, name: me.name, email: me.email }, decidedAt: new Date() },
    { returnDocument: 'after' },
  );
  if (!doc) {
    const exists = await Removal.exists({ _id: req.params.id });
    throw httpError(exists ? 409 : 404, exists ? 'This request has already been decided' : 'Request not found');
  }

  const student = await data.getStudent(doc.studentId);
  let draft = null;
  if (student) {
    if (decision === REMOVAL_STATUS.APPROVED) {
      const wanted = normCode(doc.courseCode);
      const selections = await Selection.find({ studentId: doc.studentId }).lean();
      await Promise.all(selections.map((s) => Selection.updateOne({ _id: s._id }, { courseCodes: s.courseCodes.filter((c) => normCode(c) !== wanted) })));
      draft = await applyApprovedRemoval(student, doc.courseCode);
    }
    const stillPending = await Removal.exists({ studentId: doc.studentId, status: REMOVAL_STATUS.PENDING });
    await setPendingRemovalFlag(student.profileId, Boolean(stillPending));
  }
  await tryNotify(doc.advisorId, `Your removal request for ${doc.courseCode} (student ${doc.studentId}) was ${decision.toLowerCase()}: ${doc.responseNote}`);
  res.json({ request: doc, draft });
};
