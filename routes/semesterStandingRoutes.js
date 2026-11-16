const express = require('express');
const { protect, requireRole } = require('../middleware/auth');
const { HttpError, handleErrors } = require('../services/httpError');
const SemesterStanding = require('../models/SemesterStanding');
const StudentProfile = require('../models/StudentProfile');
const { warnAfterSecondSemester } = require('../services/probationWarnings');

const router = express.Router();
router.use(protect, requireRole('ADMIN'));

router.put('/:studentId/:semester', async (req, res) => {
  const semester = Number(req.params.semester);
  const standing = req.body?.standing;
  if (!Number.isSafeInteger(semester) || semester < 1 || !['PROBATION', 'GOOD_STANDING'].includes(standing)) {
    throw new HttpError(400, 'Enter a semester number and its finalized academic standing.');
  }
  const student_id = req.params.studentId;
  if (!(await StudentProfile.exists({ _id: student_id }))) throw new HttpError(404, 'Student not found.');
  await SemesterStanding.init();
  await SemesterStanding.updateOne({ student_id, semester }, { $set: { standing } }, { upsert: true });
  let warningSent = false;
  for (let candidate = semester; candidate <= semester + 2; candidate++) {
    try {
      if (await warnAfterSecondSemester(student_id, candidate, req.app.locals.sendProbationEmail)) warningSent = true;
    } catch {
      throw new HttpError(502, 'Standing was saved. The warning email failed. Save the same standing again to retry.');
    }
  }
  res.json({ standing, warning_sent: warningSent });
});

router.use(handleErrors);
module.exports = router;
