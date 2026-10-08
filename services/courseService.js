const { StudentSchedule, ScheduleGroup, CourseOffering, CourseCatalogue } = require('../models');

const getRegisteredCourses = async (studentId) => {
  // We join the tables to get from the student to the actual course details
  const schedules = await StudentSchedule.findAll({
    where: { student_id: studentId },
    include: [{
      model: ScheduleGroup,
      include: [{
        model: CourseOffering,
        include: [{
          model: CourseCatalogue
        }]
      }]
    }]
  });

  if (!schedules || schedules.length === 0) {
    return { courses: [], totalCredits: 0 };
  }

  const courses = [];
  let totalCredits = 0;

  schedules.forEach(s => {
    const courseData = s.ScheduleGroup.CourseOffering.CourseCatalogue;
    courses.push({
      courseCode: courseData.course_code,
      courseName: courseData.course_name,
      credits: courseData.credit_hours,
      group: s.ScheduleGroup.group_number
    });
    totalCredits += courseData.credit_hours;
  });

  return {
    courses,
    totalCredits
  };
};

module.exports = {
  getRegisteredCourses
};
