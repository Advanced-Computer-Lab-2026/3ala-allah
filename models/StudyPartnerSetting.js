// Sprint 3, Feature 4: Study-Partner Finder. Table `study_partner_settings`.
// One row per advising student who has opened the feature. A student is listed to others ONLY while
// `visible` is true (opt-in, off by default), and only students who are visible themselves can see the list.
// Each listing names the course the project is in, and is shown only to students taking that course.
// PK = the student's user id (users.user_id / student_profiles.student_id), stored as Mongo `_id`.
const mongoose = require('mongoose');

const NOTE_MAX = 200;

const studyPartnerSettingSchema = new mongoose.Schema(
  {
    _id: { type: String, ref: 'User' }, // student_id
    visible: { type: Boolean, default: false },
    // The course the student wants a project partner for: one of their own current courses. Required while
    // `visible` is true. Only students currently taking this course see the listing.
    course_code: { type: String, trim: true, uppercase: true, default: null },
    // Optional short line shown next to the student's name, e.g. "Looking for a CSEN 401 project group".
    note: { type: String, trim: true, maxlength: NOTE_MAX, default: '' },
  },
  { collection: 'study_partner_settings', timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

studyPartnerSettingSchema.index({ visible: 1, course_code: 1 });

module.exports = mongoose.models.StudyPartnerSetting || mongoose.model('StudyPartnerSetting', studyPartnerSettingSchema);
module.exports.NOTE_MAX = NOTE_MAX;
