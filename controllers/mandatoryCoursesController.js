'use strict';
// Reqs 63 + 70 (mandatory selection and eligible courses)
const data = require('../services/advisingData');
const Selection = require('../models/MandatorySelection');
const Removal = require('../models/MandatoryRemovalRequest');
const { calculateAllowance } = require('../services/advisingAllowance');
const { getMandatoryCandidates, evaluateMandatorySelection, normCode } = require('../services/mandatoryCourses');
const { getEligibleCourses } = require('../services/eligibleCourses');
const { REMOVAL_STATUS } = require('../services/advisingConstants');
const { httpError, termOf, userRef } = require('../services/advisingHelpers');

async function context(req) {
  const term = termOf(req.method === 'GET' ? req.query : req.body);
  const student = await data.getStudent(req.params.studentId);
  if (!student) throw httpError(404, 'Student not found');
  const catalogue = await data.getCatalogue(student);
  return { term, student, catalogue, courseMap: data.toCourseMap(catalogue) };
}
// Removed = approved through the request workflow OR flagged on the team's academic records.
const removedCodes = async (student) => [
  ...(await Removal.find({ studentId: student.studentId, status: REMOVAL_STATUS.APPROVED }).lean()).map((r) => r.courseCode),
  ...student.approvedRemovalCodes,
];

exports.get = async (req, res) => {
  const { term, student, courseMap } = await context(req);
  const removals = await Removal.find({ studentId: student.studentId }).sort({ createdAt: -1 }).lean();
  const candidates = getMandatoryCandidates(student.transcript, await removedCodes(student)).map((c) => ({
    ...c, name: courseMap[normCode(c.code)]?.name, creditHours: courseMap[normCode(c.code)]?.creditHours ?? null,
    removalRequest: removals.find((r) => normCode(r.courseCode) === normCode(c.code)) || null, // newest first
  }));
  const saved = await Selection.findOne({ studentId: student.studentId, termKey: term.termKey }).lean();
  const allowance = calculateAllowance(student);
  const selection = evaluateMandatorySelection({ candidates, selectedCodes: saved ? saved.courseCodes : [], courseMap, allowance });
  const display = new Map(candidates.map((c) => [normCode(c.code), c.code]));
  res.json({ candidates, allowance, selection: { ...selection, selectedCodes: selection.selectedCodes.map((c) => display.get(c) || c), saved: Boolean(saved) } });
};

exports.save = async (req, res) => {
  const { term, student, courseMap } = await context(req);
  const candidates = getMandatoryCandidates(student.transcript, await removedCodes(student));
  const allowance = calculateAllowance(student);
  const result = evaluateMandatorySelection({
    candidates, selectedCodes: req.body.courseCodes || [], courseMap, allowance,
    extraHoursApproved: Number(req.body.extraHoursApproved) || 0,
  });
  if (!result.ok) throw httpError(422, result.errors[0], result.errors);
  const display = new Map(candidates.map((c) => [normCode(c.code), c.code]));
  const codes = result.selectedCodes.map((c) => display.get(c) || c);
  await Selection.findOneAndUpdate(
    { studentId: student.studentId, termKey: term.termKey },
    { courseCodes: codes, consumedHours: result.consumedHours, selectedBy: { id: userRef(req).id, email: userRef(req).email } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  );
  res.json({ ...result, selectedCodes: codes });
};

exports.eligible = async (req, res) => {
  const { term, student, catalogue } = await context(req);
  const published = await data.getPublishedOfferingCodes(term);
  const mandatory = getMandatoryCandidates(student.transcript, await removedCodes(student)).map((c) => c.code);
  const courses = getEligibleCourses(student, catalogue, { season: term.season, publishedOfferingCodes: published, mandatoryCodes: mandatory });
  res.json({ term: { academicYear: term.academicYear, season: term.season }, courses });
};
