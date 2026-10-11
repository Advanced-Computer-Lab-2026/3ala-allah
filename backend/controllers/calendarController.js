const calendarService = require('../services/calendarService');

const getCalendar = async (req, res) => {
  try {
    const { studentId } = req.params;
    const calendarData = await calendarService.getStudentWeeklyCalendar(studentId);
    res.status(200).json({ success: true, data: calendarData });
  } catch (error) {
    res.status(404).json({ success: false, message: error.message });
  }
};

module.exports = {
  getCalendar
};
