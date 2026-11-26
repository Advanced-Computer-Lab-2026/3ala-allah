'use strict';
// Reqs 65-67: build a Mongo filter for the removal-request list (search + filters).
const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function buildRemovalQuery(params = {}) {
  const { q, advisor, status, from, to } = params;
  const filter = {};
  const and = [];

  if (q && String(q).trim()) {
    const re = new RegExp(escapeRe(String(q).trim()), 'i');
    and.push({ $or: [{ studentId: re }, { courseCode: re }, { advisorName: re }, { advisorEmail: re }] });
  }
  if (advisor && String(advisor).trim()) and.push({ advisorEmail: String(advisor).trim().toLowerCase() });
  if (status && String(status).trim()) and.push({ status: String(status).trim() });
  if (from || to) {
    const range = {};
    if (from) range.$gte = new Date(from);
    if (to) { const d = new Date(to); d.setHours(23, 59, 59, 999); range.$lte = d; }
    and.push({ createdAt: range });
  }
  if (and.length) filter.$and = and;
  return filter;
}

module.exports = { buildRemovalQuery, escapeRe };
