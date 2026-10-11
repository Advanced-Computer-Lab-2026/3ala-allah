const { StudentSchedule, ScheduleGroup, CourseOffering, OfferingSlot } = require('../models');

const getStudentWeeklyCalendar = async (studentId) => {
  // 1. Find the student's current schedule/group
  const schedule = await StudentSchedule.findOne({
    where: { student_id: studentId }
  });

  if (!schedule) {
    throw new Error('No schedule found for this student');
  }

  // 2. Fetch all slots for the courses in that group
  // We go: Schedule -> Group -> Offerings -> Slots
  const group = await ScheduleGroup.findByPk(schedule.group_id, {
    include: [{
      model: CourseOffering,
      include: [{
        model: OfferingSlot
      }]
    }]
  });

  const weeklySchedule = [];

  // 3. Flatten the data into a simple list of events for the calendar
  group.CourseOfferings.forEach(offering => {
    offering.OfferingSlots.forEach(slot => {
      weeklySchedule.push({
        courseId: offering.offering_id,
        day: slot.day,
        startTime: slot.start_time,
        endTime: slot.end_time,
        room: slot.room,
        type: slot.slot_type // LECTURE, TUTORIAL, LAB
      });
    });
  });

  // 4. Sort by day of the week and then by start time
  const dayOrder = { 'Monday': 1, 'Tuesday': 2, 'Wednesday': 3, 'Thursday': 4, 'Friday': 5, 'Saturday': 6, 'Sunday': 7 };
  weeklySchedule.sort((a, b) => {
    if (dayOrder[a.day] !== dayOrder[b.day]) {
      return dayOrder[a.day] - dayOrder[b.day];
    }
    return a.startTime.localeCompare(b.startTime);
  });

  return weeklySchedule;
};

module.exports = {
  getStudentWeeklyCalendar
};
