// Sprint 3, Feature 2 (AI Study Coach): a study plan for one risky course of one advising student.
// Made by the AI (Gemma 4, local) or, without it, from built-in tips (services/studyCoachRules.js#builtInPlan).
// The student ticks off the weekly tasks (progress, one row per study week); the Advisor sees how well they keep up.
const mongoose = require('mongoose');
const { randomUUID } = require('crypto');

const studyPlanSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => randomUUID() },
    student_id: { type: String, ref: 'StudentProfile', required: true },
    course_code: { type: String, required: true, trim: true },
    area: { type: String, required: true },
    // The warning the plan was made for ("You failed ELCT 201, and you're taking ELCT 301 now.").
    warning: { type: String, default: '' },
    plan: {
      summary: { type: String, default: '' },
      likely_reasons: [{ type: String }],
      weekly_routine: [{ _id: false, task: { type: String, required: true } }],
      review_topics: [{ type: String }],
      resources: [{ type: String }],
    },
    source: { type: String, enum: ['AI', 'BUILT_IN'], required: true },
    model: { type: String, default: null },
    // week = the Saturday the study week starts on ("2026-12-05"); done = indexes of weekly_routine ticked that week.
    progress: [{ _id: false, week: { type: String, required: true }, done: [{ type: Number }] }],
    // The student's chat with the coach about this course (the last messages only).
    chat: [{ _id: false, role: { type: String, enum: ['user', 'assistant'], required: true }, content: { type: String, required: true }, at: { type: Date, default: Date.now } }],
  },
  { collection: 'study_plans', timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

studyPlanSchema.index({ student_id: 1, course_code: 1 }, { unique: true });

module.exports = mongoose.models.StudyPlan || mongoose.model('StudyPlan', studyPlanSchema);
