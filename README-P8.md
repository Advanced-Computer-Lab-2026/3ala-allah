# Person 8: advisor student directory, academic history and transcript (Req 50-56)

Built on `dev` (after Person 4's merge): login and roles from `middleware/auth.js`, UUID string ids, Mongoose 9, CommonJS.
Run `npm test` (or `npm run test:records` for just these tests).

Every route needs a login (`Authorization: Bearer <token>` or the login cookie). Roles are checked on the server.

| Req | Who | Route | What it does |
| --- | --- | --- | --- |
| 50 | Advisor | `GET /api/advisor/students` | Every advising student, including other advisors' students: advisor, workflow status, blocking step, last update. Normal students never appear. |
| 51 | Advisor | `?search=` | Student ID (prefix), full name or GUC email, over all advising students. |
| 52 | Advisor | `?advisor=me\|none\|<id>&major=&advisingReason=&scheduleStatus=&pendingRequestType=` | Filters combine; empty = cleared. `advisor=me` is "My assigned students". Unknown values answer 400 with the allowed list in `errors.allowed`. `GET /api/advisor/students/filter-options` fills the drop-downs. |
| 53 | Advisor | `GET /api/advisor/students/:studentRef` | Opens one student: advising reasons, status, blocking step, pending request types, GPA and failed/unattended counts. |
| 54 | Student (own) / Advisor / Coordinator | `GET /api/records/:studentRef/academic-history` | Completed courses with grades, current courses, remaining courses (hours, prerequisites, offering season, why still open), plus advisor, major, GPA, completed hours, semester. |
| 55 | same | `GET /api/records/:studentRef/transcript/years` then `GET /api/records/:studentRef/transcript?academicYear=2025-2026` | Year picker, then Winter / Spring / Summer results with first and second makeup sittings and year / cumulative GPA. |
| 56 | same | `GET /api/records/:studentRef/transcript/pdf?academicYear=2025-2026` | The same transcript as a PDF download. |

`:studentRef` is the student's id (UUID), their GUC student ID (`64-12345`) or `me`. An Advising Student can open only their own record
(403 otherwise); Normal Students and Administrators get 403 on `/api/records`.

## Decisions to know about
- **One directory implementation.** The advisor directory reuses Person 3's query code (`controllers/studentController.js`), so search and
  filters behave the same for Coordinators and Advisors. The advisor controller only limits it to Advising Students and adds the advisor filters.
- **One academic-records model.** Person 4 (`AcademicRecord`) and Person 8 (`AcademicHistory`) built the same table. There is now only
  `models/AcademicRecord.js` (collection `academic_records`), with Person 8's two additions.
- **Course data comes from Person 5's `Course` model.** "Remaining courses" use `curriculum` (major + semester), so majors are `CS` / `DMET` as in `data/curriculum.js`.
- **Routes live at `/api/records`**, not `/api/students/...`, because `/api/students` is Person 3's Coordinator/Admin router and rejects other roles.
- **Grades** use the GUC scale (A+ = 0.7 ... D = 4.0, F = 5.0, lower is better), in `services/grades.js`.

## Changes to shared files (for the merge)
- `models/AcademicRecord.js`: status `IN_PROGRESS`, new field `sitting` (`REGULAR`, `FIRST_MAKEUP`, `SECOND_MAKEUP`).
- `models/StudentProfile.js`: new arrays `advising_reasons` and `pending_request_types` (Req 52 filters; Sprint 2 keeps the second one up to date).
- `controllers/studentController.js`: two extra filters in `buildStudentQuery` (`advisingReason`, `pendingRequestType`) and more exports. Behaviour for Coordinators is unchanged.
- `app.js`: mounts `/api/advisor/students` and `/api/records`.
- `package.json`: dependency `pdfkit`, scripts `seed:records` and `test:records`. Run `npm install` and commit the updated `package-lock.json`.

## Seed
`npm run seed` then `npm run seed:catalogue` then `npm run seed:records` fills grades, failed, unattended and in-progress courses and makeup sittings for the advising students already in the database.
