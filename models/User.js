const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
    _id: { type: String }, // UUID String for compatibility with P1, P3, P5
    guc_email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password_hash: { type: String, required: true, select: false }, // Fixed: password hidden by default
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

const User = mongoose.model('User', userSchema);

// Added .init() to match main server.js pattern
User.init = async function() {
    console.log('User model initialized');
};

module.exports = User;
