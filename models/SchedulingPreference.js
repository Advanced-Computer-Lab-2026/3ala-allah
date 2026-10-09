// Table `scheduling_preferences` — ONE document per advising student holding their latest
// submitted preferences (Req 57 submit/update, Req 58 view).
// `items` is stored in priority order: items[0] has priority 1 (most important).
const mongoose = require('mongoose');

const PREFERENCE_TYPES = [
  'PREFERRED_DAY', // day
  'AVOIDED_DAY', //   day
  'PREFERRED_TIME', // from, to
  'AVOIDED_TIME', //  from, to
  'PREFERRED_GROUP', // group
  'DAY_OFF', //       day  (desired day off)
];
const DAYS = ['SATURDAY', 'SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY'];

const itemSchema = new mongoose.Schema(
  {
    type: { type: String, enum: PREFERENCE_TYPES, required: true },
    priority: { type: Number, required: true, min: 1 },
    day: { type: String, enum: DAYS },
    from: { type: String }, // "HH:MM"
    to: { type: String }, //   "HH:MM"
    group: { type: String },
  },
  { _id: false }
);

const schedulingPreferenceSchema = new mongoose.Schema(
  {
    _id: { type: String, ref: 'StudentProfile' }, // student_id (one document per student)
    items: { type: [itemSchema], default: [] },
    note: { type: String, maxlength: 500, default: '' },
    submitted_at: { type: Date }, // first submission
  },
  { collection: 'scheduling_preferences', timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

module.exports =
  mongoose.models.SchedulingPreference ||
  mongoose.model('SchedulingPreference', schedulingPreferenceSchema);
module.exports.PREFERENCE_TYPES = PREFERENCE_TYPES;
module.exports.DAYS = DAYS;
