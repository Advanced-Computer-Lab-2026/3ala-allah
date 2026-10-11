const mongoose = require('mongoose');

const schedulingPreferenceSchema = new mongoose.Schema({
    student_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'StudentProfile',
        required: true
    },
    preference_type: {
        type: String,
        enum: ['PREFERRED_DAY', 'AVOIDED_TIME', 'PREFERRED_GROUP'],
        required: true
    },
    value: { type: String, required: true },
    priority: { type: Number, default: 1 },
    created_at: { type: Date, default: Date.now }
});

module.exports = mongoose.model('SchedulingPreference', schedulingPreferenceSchema);
