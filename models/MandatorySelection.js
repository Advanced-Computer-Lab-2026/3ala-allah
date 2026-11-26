'use strict';
const mongoose = require('mongoose');
const { randomUUID } = require('crypto');
const schema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  studentId: { type: String, required: true },
  termKey: { type: String, required: true }, // e.g. "2026-2027-Winter"
  courseCodes: [String],
  consumedHours: Number,
  selectedBy: { _id: false, id: String, email: String },
}, { timestamps: true, collection: 'mandatory_selections' });
schema.index({ studentId: 1, termKey: 1 }, { unique: true });
module.exports = mongoose.models.P3MandatorySelection || mongoose.model('P3MandatorySelection', schema);
