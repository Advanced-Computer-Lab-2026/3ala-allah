// SHARED MODEL (Person 5 owns). `prerequisites` is an addition (Req 18/19 require it) - see docs/SCHEMA_ADDITIONS.md.
// `faculty` holds the major scope: 'ALL' (every major), 'CSEN' or 'DMET'.
const mongoose = require('mongoose');

const courseSchema = new mongoose.Schema(
  {
    course_code: { type: String, required: true, unique: true, index: true }, // e.g. 'CSEN 301'
    course_name: { type: String, required: true },
    credit_hours: { type: Number, required: true },
    course_type: { type: String, enum: ['CORE', 'ELECTIVE', 'HUMA'], required: true },
    faculty: { type: String, default: 'ALL' },
    recommended_semester: { type: Number },
    offering_season: { type: String, enum: ['WINTER', 'SPRING', 'SUMMER'] },
    prerequisites: { type: [String], default: [] },
  },
  { collection: 'course_catalogue' }
);

module.exports = mongoose.models.CourseCatalogue || mongoose.model('CourseCatalogue', courseSchema);
