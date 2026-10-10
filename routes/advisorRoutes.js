const express = require('express');
const router = express.Router();
const advisorController = require('../controllers/advisorController');

// Req 11: Add advisor (Coordinator only)
router.post('/add', advisorController.addAdvisor);

// Req 12: Remove advisor (Coordinator only)
router.delete('/remove/:email', advisorController.removeAdvisor);

// Req 14: Assign advisor to student (Coordinator only)
router.post('/assign', advisorController.assignAdvisorToStudent);

// Req 15: Student views their assigned advisor (Student only)
router.get('/my-advisor/:studentId', advisorController.getMyAdvisor);

module.exports = router;
