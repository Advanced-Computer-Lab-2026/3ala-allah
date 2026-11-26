'use strict';
const mongoose = require('mongoose');
const { randomUUID } = require('crypto');
const { REMOVAL_REASONS, REMOVAL_STATUS } = require('../services/advisingConstants');

const schema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  studentId: { type: String, required: true, index: true },
  studentName: String,
  courseCode: { type: String, required: true, index: true },
  courseName: String,
  advisorId: { type: String },
  advisorName: String,
  advisorEmail: { type: String, lowercase: true, index: true },
  academicYear: String,
  season: String,
  reasonType: { type: String, enum: Object.values(REMOVAL_REASONS), required: true },
  reasonText: { type: String, required: true, trim: true },
  status: { type: String, enum: Object.values(REMOVAL_STATUS), default: REMOVAL_STATUS.PENDING, index: true },
  responseNote: String,
  decidedBy: { _id: false, id: String, name: String, email: String },
  decidedAt: Date,
}, { timestamps: true, collection: 'mandatory_removal_requests' });

schema.index({ studentId: 1, courseCode: 1, status: 1 });
module.exports = mongoose.models.P3MandatoryRemovalRequest || mongoose.model('P3MandatoryRemovalRequest', schema);
