const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
    guc_email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password_hash: { type: String, required: true },
    full_name: { type: String, required: true },
    role: {
        type: String,
        enum: ['STUDENT', 'ADVISOR', 'COORDINATOR', 'ADMIN'],
        required: true
    },
    account_status: {
        type: String,
        enum: ['ACTIVE', 'DEACTIVATED'],
        default: 'ACTIVE'
    },
    created_at: { type: Date, default: Date.now },
    updated_at: { type: Date, default: Date.now }
});

userSchema.pre('save', function(next) {
    this.updated_at = Date.now();
    next();
});

module.exports = mongoose.model('User', userSchema);
