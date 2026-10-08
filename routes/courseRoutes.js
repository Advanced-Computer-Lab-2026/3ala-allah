const express = require('express');
const router = express.Router();
const courseController = require('../controllers/courseController');

// Req 32 & 33: View registered courses and total credits
router.get('/:studentId', courseController.getCourses);

module.exports = router;
