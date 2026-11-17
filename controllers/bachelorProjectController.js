'use strict';
// Req 60
const data = require('../services/advisingData');
const Placement = require('../models/BachelorPlacement');
const { bachelorEligibility } = require('../services/advisingAllowance');
const { validateBachelorPlacement } = require('../services/bachelorProject');
const { normCode } = require('../services/mandatoryCourses');
const { wrap, httpError, userRef } = require('../services/advisingHelpers');

exports.get = async (req, res) => {
  const student = await data.getStudent(req.params.studentId);
  if (!student) throw httpError(404, 'Student not found');
  const catalogue = await data.getCatalogue(student);
  const eligibility = bachelorEligibility(student, data.buildBachelorCurriculum(student, catalogue));
  const placement = await Placement.findOne({ studentId: student.studentId }).lean();
  // Courses an advisor may choose from: core + humanities
  const options = catalogue.filter((c) => ['core', 'huma', 'humanities'].includes(String(c.type).toLowerCase()));
  res.json({ eligibility, placement, options });
};

exports.add = async (req, res) => {
  const { academicYear, courseCodes = [] } = req.body;
  const season = String(req.body.season || '').toUpperCase();
  if (!academicYear) throw httpError(400, 'academicYear is required');
  const student = await data.getStudent(req.params.studentId);
  if (!student) throw httpError(404, 'Student not found');
  if (await Placement.exists({ studentId: student.studentId })) throw httpError(409, 'This student already has a bachelor project placement');

  const catalogue = await data.getCatalogue(student);
  const map = data.toCourseMap(catalogue);
  const missing = courseCodes.filter((c) => !map[normCode(c)]);
  if (missing.length) throw httpError(400, `Unknown courses: ${missing.join(', ')}`);

  const eligibility = bachelorEligibility(student, data.buildBachelorCurriculum(student, catalogue));
  const result = validateBachelorPlacement({ eligibility, season, courses: courseCodes.map((c) => map[normCode(c)]) });
  if (!result.ok) throw httpError(422, result.errors[0], result.errors);

  const placement = await Placement.create({
    studentId: student.studentId, academicYear, season,
    courses: result.courses.map((c) => ({ code: c.displayCode || c.code, name: c.name, category: c.category, extraHours: c.extraHours })),
    addedBy: { id: userRef(req).id, email: userRef(req).email },
  });
  res.status(201).json({ placement, note: result.courses.some((c) => c.extraHours) ? 'Humanities courses are extra hours and follow the extra-hours approval and payment flow.' : undefined });
};
