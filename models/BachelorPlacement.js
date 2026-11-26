'use strict';
const mongoose = require('mongoose');
const { randomUUID } = require('crypto');
const schema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  studentId: { type: String, required: true },
  academicYear: { type: String, required: true },
  season: { type: String, enum: ['WINTER', 'SPRING'], required: true },
  courses: [{ code: String, name: String, category: { type: String, enum: ['core', 'humanities'] }, extraHours: Boolean, _id: false }],
  extraHoursRequestId: { type: String, default: null }, // Req 60: Person 8's request for the humanities courses
  addedBy: { _id: false, id: String, email: String },
}, { timestamps: true, collection: 'bachelor_placements' });
schema.index({ studentId: 1 }, { unique: true }); // one bachelor project per student
module.exports = mongoose.models.P3BachelorPlacement || mongoose.model('P3BachelorPlacement', schema);
