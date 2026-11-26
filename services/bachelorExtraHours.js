'use strict';
// Req 60: the humanities courses of a bachelor project are EXTRA HOURS, so they follow Person 8's extra-hours flow
// (Advisor request -> Coordinator approval -> payment choice). This file is the only place Person 3 talks to Person 8.
const AcademicTerm = require('../models/AcademicTerm');
const StudentProfile = require('../models/StudentProfile');
const User = require('../models/User');
const extraHours = require('./extraHours');
const { httpError } = require('./advisingHelpers');

/** The academic term of the placement. Terms store "2026/2027"; a placement may say "2026-2027". */
async function termOf({ academicYear, season }) {
  const term = await AcademicTerm.findOne({ academic_year: String(academicYear).replace('-', '/'), season }).lean();
  if (!term) throw httpError(409, `There is no ${season.toLowerCase()} term for ${academicYear}. Ask the Administrator to create it.`);
  return term;
}

/** An Advisor makes the request in their own name; for a Coordinator it is made in the student's assigned Advisor's name. */
async function requestingAdvisor(actor, profile) {
  if (actor.role === 'ADVISOR') return actor;
  const assigned = profile.assigned_advisor_id ? await User.findById(profile.assigned_advisor_id).lean() : null;
  if (!assigned) throw httpError(409, 'This student has no assigned Advisor. Assign one first: the extra-hours request is made in the Advisor\'s name.');
  return assigned;
}

/**
 * Creates ONE extra-hours request for the humanities courses of a bachelor placement (nothing when there are none).
 * Person 8's rules apply as they are (probation, the 34-hour cap, published offerings, one open request per term), so a
 * refusal comes back as Person 8's own 409 and the placement is not saved.
 * @returns {Promise<null | { requestId: string, requestNumber: string, advisorId: string, totalHours: number, status: string }>}
 */
async function requestHumanities({ actor, studentProfileId, academicYear, season, courses }) {
  const humanities = courses.filter((c) => c.extraHours);
  if (!humanities.length) return null;
  const [profile, user] = await Promise.all([StudentProfile.findById(studentProfileId).lean(), User.findById(studentProfileId).lean()]);
  const [term, advisor] = await Promise.all([termOf({ academicYear, season }), requestingAdvisor(actor, profile)]);
  const request = await extraHours.createRequest({
    profile, user, advisor,
    body: {
      courseCodes: humanities.map((c) => c.displayCode || c.code), termId: term._id,
      reason: `Bachelor project (${season.toLowerCase()} ${academicYear}): humanities courses are extra hours`,
    },
  });
  return { requestId: request.id, requestNumber: request.request_number, advisorId: advisor._id, totalHours: request.total_hours, status: request.status };
}

/** Undo requestHumanities() when the placement itself could not be saved. Best effort: a pending request can be withdrawn. */
async function undo(created) {
  if (!created) return;
  try { await extraHours.withdraw(created.requestId, { advisorId: created.advisorId, reason: 'The bachelor-project placement could not be saved.' }); } catch { /* nothing more to do */ }
}

module.exports = { requestHumanities, undo, termOf, requestingAdvisor };
