// STUB OF SHARED MODEL - owned by Person 1/2. Field names follow sprint1_unified_schema.txt exactly.
// On merge, keep the owner's version; nothing in Person 8's code needs more than the fields below.
const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    guc_email: { type: String, required: true, unique: true, index: true, lowercase: true, trim: true },
    password_hash: { type: String, required: true },
    full_name: { type: String, required: true, trim: true },
    role: { type: String, enum: ['STUDENT', 'ADVISOR', 'COORDINATOR', 'ADMIN'], required: true },
    account_status: { type: String, enum: ['ACTIVE', 'DEACTIVATED'], default: 'ACTIVE' },
  },
  { collection: 'users', timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

module.exports = mongoose.models.User || mongoose.model('User', userSchema);
