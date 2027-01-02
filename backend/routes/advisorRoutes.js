const express = require('express');
const router = express.Router();
const advisorController = require('../controllers/advisorController');

// Req 11: Add advisor
router.post('/add', advisorController.addAdvisor);

// Req 12: Remove advisor
router.delete('/remove/:advisorId', advisorController.removeAdvisor);

// Req 14: Assign advisor to student
router.post('/assign', advisorController.assignAdvisorToStudent);

// Req 15: Student views their assigned advisor
router.get('/my-advisor/:studentId', advisorController.getMyAdvisor);

module.exports = router;
