// Req 49: a processed schedule as a printable web page or a CSV file. Pure functions: schedule in, text out.
// Every value goes through escapeHtml / csvCell, because course and room names are typed by administrators.
const escapeHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// A cell that starts with = + - @ would be run as a formula by Excel, so it is prefixed with an apostrophe.
function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(schedule) {
  const head = ['Day', 'Start', 'End', 'Course code', 'Course name', 'Type', 'Group', 'Room'];
  const rows = [];
  for (const day of schedule.calendar) {
    if (day.is_day_off) rows.push([day.label, '', '', '', 'Day off', '', '', '']);
    for (const s of day.slots) {
      rows.push([day.label, s.start_time, s.end_time, s.course_code, s.course_name, s.type_label, s.group_number, s.room]);
    }
  }
  return `﻿${[head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

function toHtml(schedule, { studentName = '' } = {}) {
  const g = schedule.study_group;
  const days = schedule.calendar.map((d) => {
    const body = d.is_day_off
      ? '<tr><td colspan="6" class="off">Day off</td></tr>'
      : d.slots.map((s) => `<tr><td>${escapeHtml(s.start_time)}&ndash;${escapeHtml(s.end_time)}</td><td>${escapeHtml(s.course_code)}</td>`
        + `<td>${escapeHtml(s.course_name)}</td><td>${escapeHtml(s.type_label)}</td><td>${escapeHtml(s.group_number)}</td><td>${escapeHtml(s.room)}</td></tr>`).join('');
    return `<h2>${escapeHtml(d.label)}</h2><table><thead><tr><th>Time</th><th>Code</th><th>Course</th><th>Type</th><th>Group</th><th>Room</th></tr></thead><tbody>${body}</tbody></table>`;
  }).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Weekly schedule</title><style>
body{font:14px/1.5 system-ui,sans-serif;margin:24px auto;max-width:900px;padding:0 16px;color:#111}
table{border-collapse:collapse;width:100%;margin-bottom:8px}th,td{border:1px solid #bbb;padding:6px 8px;text-align:left}th{background:#f1f1f1}
.off{color:#666;font-style:italic}button{margin:8px 0;padding:8px 14px}@media print{button{display:none}}</style></head><body>
<h1>Weekly schedule</h1><p>${escapeHtml(studentName)} &middot; ${escapeHtml(schedule.term?.name ?? '')} &middot; ${g ? `${escapeHtml(g.major)} semester ${escapeHtml(g.semester)}, group ${escapeHtml(g.study_group)}` : 'Advising schedule'}
 &middot; ${escapeHtml(schedule.total_credit_hours)} credit hours</p><button onclick="window.print()">Print</button>${days}</body></html>`;
}

module.exports = { toCsv, toHtml, escapeHtml, csvCell };
