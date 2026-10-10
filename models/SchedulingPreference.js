const mongoose = require('mongoose');

const schedulingPreferenceSchema = new mongoose.Schema({
    _id: { type: String }, // UUID String
    student_id: {
        type: String, // UUID String
        ref: 'StudentProfile',
        required: true
    },
    preference_type: {
        type: String,
        enum: ['PREFERRED_DAY', 'AVOIDED_TIME', 'PREFERRED_GROUP', 'TIME_RANGE', 'DAYS_OFF', 'NOTE'],
        required: true
    },
    value: { type: String, required: true },
    priority: { type: Number, default: 1 },
    created_at: { type: Date, default: Date.now },
    updated_at: { type: Date, default: Date.now }
});

schedulingPreferenceSchema.pre('save', function(next) {
    this.updated_at = Date.now();
    next();
});

const SchedulingPreference = mongoose.model('SchedulingPreference', schedulingPreferenceSchema);

SchedulingPreference.init = async function() {
    console.log('SchedulingPreference model initialized');
};

module.exports = SchedulingPreference;
