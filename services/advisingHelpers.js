'use strict';
// Small request helpers for the advising features (Person 3). Errors use the team's HttpError, handled by services/httpError.handleErrors.
const { HttpError } = require('./httpError');
const { SEASONS } = require('./advisingConstants');

const httpError = (status, message, errors) => new HttpError(status, message, errors ? { errors } : {});
const termOf = (src) => {
  const academicYear = String(src.academicYear || '').trim();
  const season = String(src.season || '').trim().toUpperCase();
  if (!academicYear || !season) throw httpError(400, 'academicYear and season are required');
  if (!SEASONS.includes(season)) throw httpError(400, `season must be one of ${SEASONS.join(', ')}`);
  return { academicYear, season, termKey: `${academicYear}-${season}` };
};
/** req.user comes from `protect` (users collection, snake_case). */
const userRef = (req) => ({ id: req.user._id, email: String(req.user.guc_email || '').toLowerCase(), name: req.user.full_name });

module.exports = { httpError, termOf, userRef };
