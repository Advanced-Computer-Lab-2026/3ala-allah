const router = require('express').Router();
const { protect, requireRole } = require('../middleware/auth');
const { handleErrors } = require('../services/httpError');
const Activity = require('../models/ScheduleActivity');
const { activityFilter, activityCsv } = require('../services/scheduleActivity');
router.use(protect, requireRole('COORDINATOR', 'ADMIN'));
router.get('/export', async (req, res) => {
  const filter = activityFilter(req.query);
  // Never silently truncate an export relative to the selected filters.
  if (await Activity.countDocuments(filter) > 50000) return res.status(413).json({ message: 'Narrow your filters to export at most 50,000 entries.' });
  const rows = await Activity.find(filter).sort({ created_at: -1, _id: -1 }).lean();
  res.attachment('schedule-activity.csv').type('text/csv').send(activityCsv(rows));
});
router.get('/', async (req, res) => {
  const filter = activityFilter(req.query);
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = 20;
  const rows = await Activity.find(filter).sort({ created_at: -1, _id: -1 }).skip((page-1)*limit).limit(limit).lean();
  const total = await Activity.countDocuments(filter);
  res.json({ rows, total, page, totalPages: Math.max(1, Math.ceil(total/limit)) });
});
router.use(handleErrors);
module.exports = router;
