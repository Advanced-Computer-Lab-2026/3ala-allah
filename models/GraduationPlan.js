// Table `graduation_plans` (Person 7, Req 103-114).
// An Advisor places every remaining course of an advising student in the next Winter, Spring and Summer terms.
//   DRAFT      private: only the creating Advisor sees it (Req 106). Also where a rejected plan returns (Req 113).
//   SUBMITTED  read-only, waiting for the Coordinator (Req 107, 110)
//   ACCEPTED   the student can complete the remaining requirements within one year; visible to the student (Req 114)
const mongoose = require('mongoose');
const { randomUUID } = require('crypto');

const PLAN_STATUSES = ['DRAFT', 'SUBMITTED', 'ACCEPTED'];
const PLAN_ACTIONS = ['CREATED', 'UPDATED', 'SUBMITTED', 'ACCEPTED', 'REJECTED'];

const termSchema = new mongoose.Schema({
  key: { type: String, required: true }, //            "SPRING 2026/2027"
  label: { type: String, required: true }, //          "Spring 2026/2027"
  season: { type: String, enum: ['WINTER', 'SPRING', 'SUMMER'], required: true },
  academic_year: { type: String, required: true }, //  "2026/2027"
  courses: [{ type: String, trim: true }], //          course codes
}, { _id: false });

const historySchema = new mongoose.Schema({
  action: { type: String, enum: PLAN_ACTIONS, required: true },
  at: { type: Date, default: Date.now },
  by: { type: String, ref: 'User', default: null },
  note: { type: String, trim: true, maxlength: 1000 },
}, { _id: false });

const graduationPlanSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  student_id: { type: String, ref: 'StudentProfile', required: true },
  advisor_id: { type: String, ref: 'User', required: true }, // the creating Advisor
  status: { type: String, enum: PLAN_STATUSES, default: 'DRAFT' },
  terms: { type: [termSchema], default: [] }, // the three plan terms, fixed when the plan is created
  exit_exam_request_id: { type: String, ref: 'ExitExamRequest', default: null }, // set on submission when used
  submitted_at: { type: Date, default: null },
  // The latest Coordinator decision (Req 113). A rejected plan is a DRAFT again with decision.result = 'REJECTED'.
  decision: {
    result: { type: String, enum: ['ACCEPTED', 'REJECTED', null], default: null },
    note: { type: String, trim: true, maxlength: 1000, default: null },
    by: { type: String, ref: 'User', default: null },
    at: { type: Date, default: null },
  },
  // true while SUBMITTED or ACCEPTED: one plan under review / accepted per student (partial unique index).
  is_locked: { type: Boolean, default: false },
  history: { type: [historySchema], default: [] },
}, { collection: 'graduation_plans', timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } });

// One plan per Advisor per student; one submitted-or-accepted plan per student.
graduationPlanSchema.index({ student_id: 1, advisor_id: 1 }, { unique: true });
graduationPlanSchema.index({ student_id: 1 }, { unique: true, partialFilterExpression: { is_locked: true }, name: 'one_locked_plan_per_student' });
graduationPlanSchema.index({ status: 1, submitted_at: -1 });

module.exports = mongoose.models.GraduationPlan || mongoose.model('GraduationPlan', graduationPlanSchema);
module.exports.PLAN_STATUSES = PLAN_STATUSES;
module.exports.PLAN_ACTIONS = PLAN_ACTIONS;
