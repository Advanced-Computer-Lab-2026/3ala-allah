const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  student_id: { type: String, required: true },
  semester: { type: Number, required: true, min: 1 },
  standing: { type: String, required: true, enum: ['PROBATION', 'GOOD_STANDING'] },
  warning_sent_at: Date,
  warning_claimed_at: Date,
}, { timestamps: true });
schema.index({ student_id: 1, semester: 1 }, { unique: true });

module.exports = mongoose.model('SemesterStanding', schema);
