// Built from the "MET and DMET Curriculum" sheet (semesters 1-7 + the 9th/10th semester core courses).
// credit_hours = the sheet's "Total Hours" column. ASSUMPTION: the sheet has no separate credit-hour column,
// and the standard allowances (34/30/28/24 hours) only make sense against total contact hours.
// [code, name, semester, totalHours, prerequisites, scope ('ALL'|'CSEN'|'DMET'), type, season]
module.exports = [
  ['CSEN 102', 'Introduction to Computer Science', 1, 6, [], 'ALL', 'CORE', 'WINTER'],
  ['MATH 103', 'Maths', 1, 8, [], 'ALL', 'CORE', 'WINTER'],
  ['CHEMp 102', 'Chemistry (practical)', 1, 2, [], 'ALL', 'CORE', 'WINTER'],
  ['CHEMt 102', 'Chemistry (theory)', 1, 4, [], 'ALL', 'CORE', 'WINTER'],
  ['PHYS 101', 'Physics', 1, 5, [], 'ALL', 'CORE', 'WINTER'],
  ['EDPT 201', 'Production Technology', 1, 3, [], 'ALL', 'CORE', 'WINTER'],

  ['MATH 203', 'Mathematics I', 2, 8, ['MATH 103'], 'ALL', 'CORE', 'SPRING'],
  ['PHYS 202', 'Physics II', 2, 5, ['PHYS 101'], 'ALL', 'CORE', 'SPRING'],
  ['CSEN 202', 'Introduction to Computer Programming', 2, 6, ['CSEN 102'], 'ALL', 'CORE', 'SPRING'],
  ['ENGD 301', 'Engineering Drawing & Design', 2, 3, [], 'ALL', 'CORE', 'SPRING'],
  ['ELCT 201', 'Digital Logic Design', 2, 4, [], 'ALL', 'CORE', 'SPRING'],

  ['MATH 301', 'Mathematics III', 3, 8, ['MATH 103', 'MATH 203'], 'ALL', 'CORE', 'WINTER'],
  ['PHYSp 301', 'Physics III (p)', 3, 2, [], 'ALL', 'CORE', 'WINTER'],
  ['PHYSt 301', 'Physics III (t)', 3, 5, ['PHYS 101', 'PHYS 202'], 'ALL', 'CORE', 'WINTER'],
  ['ELCT 301', 'Electric Circuits I', 3, 6, [], 'ALL', 'CORE', 'WINTER'],
  ['CSEN 301', 'Data Structures and Algorithms', 3, 6, ['CSEN 102', 'CSEN 202'], 'ALL', 'CORE', 'WINTER'],

  ['MATH 401', 'Mathematics IV Probability and Statistics', 4, 4, ['MATH 103', 'MATH 203', 'MATH 301'], 'ALL', 'CORE', 'SPRING'],
  ['CSEN 403', 'Concepts of Programming Languages', 4, 4, ['CSEN 202'], 'ALL', 'CORE', 'SPRING'],
  ['CSIS 402', 'Computer Organization and System Programming', 4, 4, ['ELCT 201'], 'ALL', 'CORE', 'SPRING'],
  ['CSEN 401', 'Computer Programming Lab', 4, 4, ['CSEN 202', 'CSEN 301'], 'ALL', 'CORE', 'SPRING'],
  ['ELCT 401', 'Electric Circuits II', 4, 6, ['ELCT 301'], 'ALL', 'CORE', 'SPRING'],
  ['COMM 401', 'Signal and System Theory', 4, 6, ['MATH 103'], 'ALL', 'CORE', 'SPRING'],

  ['MATH 501', 'Mathematics V (Discrete Math)', 5, 4, [], 'ALL', 'CORE', 'WINTER'],
  ['DMET 501', 'Introduction to Media Engineering', 5, 4, ['CSEN 202'], 'ALL', 'CORE', 'WINTER'],
  ['CSEN 501', 'Data Base I', 5, 6, [], 'ALL', 'CORE', 'WINTER'],
  ['CSEN 503', 'Introduction to Communication Networks', 5, 4, ['CSEN 301'], 'ALL', 'CORE', 'WINTER'],
  ['CSEN 605', 'Digital System Design', 5, 4, [], 'ALL', 'CORE', 'WINTER'],
  ['CSEN 502', 'Theory of Computation', 5, 6, ['CSEN 202'], 'CSEN', 'CORE', 'WINTER'],
  ['DMET 502', 'Computer Graphics', 5, 6, ['CSEN 202', 'CSEN 301'], 'DMET', 'CORE', 'WINTER'],

  ['CSEN 601', 'Computer System Architecture', 6, 6, ['ELCT 201', 'CSIS 402'], 'ALL', 'CORE', 'SPRING'],
  ['CSEN 602', 'Operating Systems', 6, 4, ['CSEN 301'], 'ALL', 'CORE', 'SPRING'],
  ['MNGT 601', 'Introduction to Management', 6, 2, [], 'ALL', 'HUMA', 'SPRING'],
  ['DMET 602', 'Network and Media Lab', 6, 4, ['CSEN 503'], 'ALL', 'CORE', 'SPRING'],
  ['CSEN 603', 'Software Engineering', 6, 4, [], 'CSEN', 'CORE', 'SPRING'],
  ['CSEN 604', 'Data Bases II', 6, 4, ['CSEN 501'], 'CSEN', 'CORE', 'SPRING'],
  ['DMET 601', 'Web Technologies and Usability', 6, 4, ['CSEN 202'], 'DMET', 'CORE', 'SPRING'],
  ['DMET 603', 'Digital Signal Processing', 6, 4, ['COMM 401'], 'DMET', 'CORE', 'SPRING'],

  ['CSEN 701', 'Embedded System Architecture', 7, 5, [], 'ALL', 'CORE', 'WINTER'],
  ['CSEN 703', 'Analysis and Design of Algorithms', 7, 4, [], 'CSEN', 'CORE', 'WINTER'],
  ['CSEN 702', 'Microprocessors', 7, 5, ['CSEN 601'], 'CSEN', 'CORE', 'WINTER'],
  ['CSEN 704', 'Advanced Computer Lab', 7, 4, [], 'CSEN', 'CORE', 'WINTER'],
  ['DMET 702', 'Visualization and Animation', 7, 7, ['CSEN 202', 'CSEN 301', 'DMET 502'], 'DMET', 'CORE', 'WINTER'],
  ['DMET 703', 'Video and Audio Technology', 7, 4, ['DMET 603'], 'DMET', 'CORE', 'WINTER'],
  ['DMET 704', 'Multimedia & Networking', 7, 4, ['CSEN 503'], 'DMET', 'CORE', 'WINTER'],
  ['DMET 706', 'Advanced Media Lab', 7, 4, [], 'DMET', 'CORE', 'WINTER'],

  ['AS 102', 'English for Academic Purposes', 2, 2, [], 'ALL', 'HUMA', 'WINTER'],
  ['SM 101', 'Scientific Methods', 1, 2, [], 'ALL', 'HUMA', 'WINTER'],
  ['CPS 402', 'Communication and Presentation Skills', 4, 2, [], 'ALL', 'HUMA', 'SPRING'],
  ['RPW 401', 'Research Paper Writing', 4, 2, [], 'ALL', 'HUMA', 'SPRING'],
];
