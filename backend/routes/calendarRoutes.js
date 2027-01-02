const express = require('express');
const router = express.Router();
const calendarController = require('../controllers/calendarController');

// Req 31 & 49: View weekly schedule/calendar
router.get('/:studentId', calendarController.getCalendar);

module.exports = router;
