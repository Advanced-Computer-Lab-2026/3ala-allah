const { StudentSchedule, sequelize } = require('../models');

const swapSchedules = async (studentId1, studentId2) => {
  // We use a transaction to ensure that either BOTH students swap, or NEITHER do.
  // This prevents a scenario where student 1 changes but student 2 fails, leaving them both with the same group.
  const t = await sequelize.transaction();

  try {
    // 1. Find the schedule for both students
    const schedule1 = await StudentSchedule.findOne({ where: { student_id: studentId1 }, transaction: t });
    const schedule2 = await StudentSchedule.findOne({ where: { student_id: studentId2 }, transaction: t });

    if (!schedule1 || !schedule2) {
      throw new Error('One or both students do not have a valid schedule to swap.');
    }

    // 2. Store the group IDs temporarily
    const group1 = schedule1.group_id;
    const group2 = schedule2.group_id;

    if (group1 === group2) {
      throw new Error('Both students are already in the same group.');
    }

    // 3. Perform the swap
    await schedule1.update({ group_id: group2 }, { transaction: t });
    await schedule2.update({ group_id: group1 }, { transaction: t });

    // 4. Commit the transaction to save changes permanently
    await t.commit();

    return {
      success: true,
      message: `Schedules successfully swapped between ${studentId1} and ${studentId2}.`
    };
  } catch (error) {
    // If anything goes wrong, roll back all changes made during this transaction
    await t.rollback();
    throw error;
  }
};

module.exports = {
  swapSchedules
};
