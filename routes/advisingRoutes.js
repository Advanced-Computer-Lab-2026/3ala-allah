const express = require('express');
const { protect, requireRole } = require('../middleware/auth');
const c = require('../controllers/advisingStudentController');
const { handleErrors } = require('../services/studentAccess');

const router = express.Router();

// Req 50-53 are Advisor features; Coordinators may use the same list.
router.use(protect, requireRole('ADVISOR', 'COORDINATOR'));

router.get('/students', c.listAdvisingStudents); //                 Req 50, 51, 52
router.get('/students/filter-options', c.getFilterOptions); //      Req 52 dropdown values
router.get('/students/:id', c.getAdvisingStudentDetails); //        Req 53

router.use(handleErrors);
module.exports = router;
