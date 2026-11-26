'use strict';
// Req 59
const data = require('../services/advisingData');
const { buildAdvisingSummary } = require('../services/advisingAllowance');
const { httpError } = require('../services/advisingHelpers');

exports.getSummary = async (req, res) => {
  const student = await data.getStudent(req.params.studentId);
  if (!student) throw httpError(404, 'Student not found');
  const catalogue = await data.getCatalogue(student);
  res.json(buildAdvisingSummary(student, data.buildBachelorCurriculum(student, catalogue), {}));
};
