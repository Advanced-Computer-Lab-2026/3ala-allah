// Req 50/51/52 - turns the query string into an aggregation pipeline. Pure function => unit-testable without MongoDB.
const mongoose = require('mongoose');
const ApiError = require('../utils/ApiError');
const {
  ADVISING_STATUSES, ADVISING_REASONS, PENDING_REQUEST_TYPES, MAJORS,
} = require('../config/academic');

const OBJECT_ID = /^[a-f\d]{24}$/i;
const SORTS = {
  fullName: 'user.full_name',
  studentId: 'guc_student_id',
  lastUpdate: 'workflow_updated_at',
  major: 'major',
  semester: 'current_semester',
};

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const csv = (v) => (v === undefined || v === '' ? [] : String(v).split(',').map((x) => x.trim()).filter(Boolean));

const enumValues = (raw, allowed, label, transform = (x) => x) => {
  const values = csv(raw).map(transform);
  const bad = values.filter((v) => !allowed.includes(v));
  if (bad.length) throw new ApiError(400, `Unknown ${label}: ${bad.join(', ')}.`, { allowed });
  return values;
};

const buildDirectoryPipeline = (query = {}, currentUserId) => {
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || 20, 1), 100);

  // Req 50: ADVISING students only, every advisor's students visible.
  const profileMatch = { student_type: 'ADVISING' };

  const majors = enumValues(query.major, MAJORS, 'major', (x) => x.toUpperCase());
  if (majors.length) profileMatch.major = { $in: majors };

  const statuses = enumValues(query.scheduleStatus, ADVISING_STATUSES, 'schedule status');
  if (statuses.length) profileMatch.workflow_status = { $in: statuses };

  const reasons = enumValues(query.advisingReason, ADVISING_REASONS, 'advising reason', (x) => x.toUpperCase());
  if (reasons.length) profileMatch.advising_reasons = { $in: reasons };

  const requestTypes = enumValues(query.pendingRequestType, PENDING_REQUEST_TYPES, 'pending-request type', (x) => x.toUpperCase());
  if (requestTypes.length) profileMatch.pending_request_types = { $in: requestTypes };

  // Advisor filter: 'me' = "My assigned students", 'unassigned', or advisor ids.
  const advisorTokens = csv(query.advisorId);
  if (advisorTokens.length) {
    const ids = advisorTokens.map((t) => {
      if (t === 'me') return new mongoose.Types.ObjectId(currentUserId);
      if (t === 'unassigned') return null;
      if (!OBJECT_ID.test(t)) throw new ApiError(400, `Invalid advisor id: ${t}.`);
      return new mongoose.Types.ObjectId(t);
    });
    profileMatch.assigned_advisor_id = { $in: ids }; // null also matches a missing field
  }

  const pipeline = [
    { $match: profileMatch },
    { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
    { $unwind: '$user' },
  ];

  // Req 51: one search box over student ID, full name and GUC email, across ALL advising students.
  const term = typeof query.q === 'string' ? query.q.trim() : '';
  if (term) {
    const re = new RegExp(escapeRegex(term), 'i');
    pipeline.push({ $match: { $or: [{ guc_student_id: re }, { 'user.full_name': re }, { 'user.guc_email': re }] } });
  }

  pipeline.push(
    { $lookup: { from: 'users', localField: 'assigned_advisor_id', foreignField: '_id', as: 'advisor' } },
    { $unwind: { path: '$advisor', preserveNullAndEmptyArrays: true } }
  );

  const sortField = SORTS[query.sortBy] || SORTS.fullName;
  const sortDir = query.order === 'desc' ? -1 : 1;
  pipeline.push({ $sort: { [sortField]: sortDir, _id: 1 } });

  pipeline.push({
    $facet: {
      data: [
        { $skip: (page - 1) * limit },
        { $limit: limit },
        {
          $project: {
            guc_student_id: 1, major: 1, current_semester: 1, academic_standing: 1, workflow_status: 1,
            workflow_updated_at: 1, updated_at: 1, advising_reasons: 1, pending_request_types: 1,
            'user._id': 1, 'user.full_name': 1, 'user.guc_email': 1, 'user.account_status': 1,
            'advisor._id': 1, 'advisor.full_name': 1, 'advisor.guc_email': 1,
          },
        },
      ],
      total: [{ $count: 'n' }],
    },
  });

  return { pipeline, page, limit };
};

module.exports = { buildDirectoryPipeline, escapeRegex, csv };
