import express from 'express';
const router = express.Router();
import * as advisorController from '../controllers/advisorController.js';

// Req 11: Add advisor
router.post('/add', advisorController.addAdvisor);

// Req 12: Remove advisor
router.delete('/remove/:id', advisorController.removeAdvisor);

// Req 14: Assign advisor to student
router.post('/assign', advisorController.assignAdvisorToStudent);

// Req 15: Student views their assigned advisor
router.get('/my-advisor/:studentId', advisorController.getMyAdvisor);

export default router;
