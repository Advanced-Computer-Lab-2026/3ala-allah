# Sprint 1 - Person 8: Advisor student directory, academic history, transcript

Requirements **50-56** (17 marks). Stack: Node/Express + Mongoose (MongoDB) + React (Vite).

| Req | Marks | What the user can do | Backend | Frontend |
|---|---|---|---|---|
| 50 | 2 | Advisor sees all advising students with advisor, status, blocking step, last update | `GET /api/advisor/students` | `AdvisingStudentsPage` |
| 51 | 2 | Search by student ID, name or GUC email | same route, `?q=` | `SearchBar` |
| 52 | 2 | Filter by advisor, major, advising reason, schedule status, pending-request type; combine, clear, "My assigned students" | same route + `GET /filter-options` | `FilterPanel` |
| 53 | 2 | Open a student from the results | `GET /api/advisor/students/:studentRef` | `StudentDetailsPage` |
| 54 | 3 | Academic history: completed (grades), current, remaining; advisor, major, GPA, hours, semester | `GET /api/students/:studentRef/academic-history` | `AcademicHistoryView` |
| 55 | 3 | Pick an attended year, see transcript (Winter/Spring/Summer + makeups) | `GET .../transcript/years`, `GET .../transcript?academicYear=` | `TranscriptView` |
| 56 | 3 | Download that transcript as PDF | `GET .../transcript/pdf?academicYear=` | "Download PDF" button |

`:studentRef` accepts a student id, a GUC student ID (`64-12345`), or `me` (advising student viewing themselves).

## Access rules
* Req 50-53: **Advisor** only (any advisor sees every advising student).
* Req 54-56: Advisor and Coordinator see any advising student; an **Advising Student sees only their own** (403 otherwise); Normal Students and Admins get 403.

## Run it
```bash
# backend
cd backend && cp .env.example .env && npm install
npm run seed        # 5 advisors, 10 advising students, curriculum courses (password: Password123!)
npm run dev         # http://localhost:5000
npm test            # 35 unit tests, no database needed

# frontend
cd frontend && npm install && npm run dev   # http://localhost:5173
```
Seed logins: `seed.advisor1@guc.edu.eg` ... `seed.advisor5@guc.edu.eg`; students `seed.6412345@student.guc.edu.eg` etc.
The seed only touches rows whose email starts with `seed.`; it never deletes Person 2's evaluation data.

## Stubs to delete when merging (they only exist so this runs alone)
| File | Replaced by |
|---|---|
| `backend/src/middleware/auth.js` | Person 1's `authenticate` / role check (same contract: sets `req.user = { id, role }`) |
| `backend/src/models/User.js`, `StudentProfile.js`, `CourseCatalogue.js` | Owners' versions - **add the fields listed in `docs/SCHEMA_ADDITIONS.md`** |
| `frontend/src/auth/AuthContext.jsx`, `pages/DevLoginPage.jsx`, `App.jsx` | Person 1's auth + Person 9's router/layout |

Person 9 only has to add two lines (marked in `backend/src/app.js`):
```js
app.use('/api/advisor/students', require('./routes/advisorStudents.routes'));
app.use('/api/students', require('./routes/academicRecord.routes'));
```
and two routes in the React router: `/advisor/students`, `/advisor/students/:id` (ADVISOR) and `/my-academic-record` (STUDENT).

**Shared components with Person 3:** `components/directory/{SearchBar,FilterPanel,DirectoryTable,Pagination}.jsx` are config-driven (props only, no advisor-specific logic). `services/workflow.js` holds the status -> blocking-step mapping Person 3 also needs.

## Assumptions and things to confirm with the TA / team
1. Student ID format: the sheet says `XX-XXXX` but the example `64-12345` has five digits. Validation accepts 4 or 5 digits.
2. GPA = credit-hour-weighted average of each course's **latest** attempt on the GUC scale (lower is better); a makeup replaces the earlier grade. Failed courses count in GPA but not in completed hours.
3. "Remaining courses" = non-elective catalogue courses for the student's major that are not passed and not in progress. Failed/unattended ones stay in this list with a flag (helps Person 4's Req 61). Electives are excluded because they are chosen, not fixed.
4. "Advising reason" and "pending-request type" are stored on the student profile (Sprint 2 features will keep them current). In Sprint 1 they come from the seed.
5. "Blocking step" is derived from the workflow status at read time and never stored, matching "status is calculated, Advisors do not overwrite it".
6. Req 51/52 list "49" (download schedule) as dependency; the Merge Plan notes it is probably meant to be 50. Nothing in this code depends on Person 7.

## Not verified here
The backend unit tests (GPA, history, transcript, query builder, PDF, route protection) run and pass. I could not run the aggregation against a real MongoDB, or click through the UI in a browser, in the environment where this was written. Before the Sprint 1 evaluation, run the seed and walk through the checklist below, and run the Postman collection (`postman/Person8.postman_collection.json`; set `advisorToken`, `studentToken`, `otherStudentObjectId`).

## Manual acceptance checklist
- [ ] Log in as advisor 1: list shows all 10 students, including ones assigned to other advisors; each row shows advisor, status, blocking step, last update
- [ ] Search `64-12345`, `ahmed`, and an email fragment; a nonsense term shows the empty state with "Clear search and filters"
- [ ] Combine Major + Schedule status; click "My assigned students"; "Clear filters" resets everything
- [ ] Open a student, go back: the same search/filters/page are still applied
- [ ] Academic history shows completed (with grades), current, remaining (hours, prerequisites, season); GPA and hours are shown
- [ ] Transcript year picker lists only attended years; makeup rows are labelled; PDF downloads and opens
- [ ] Log in as an advising student: `/my-academic-record` works; changing the URL to another student's id returns 403
- [ ] Deactivated or logged-out users get 401

## Git plan (course rule: at least 3 meaningful commits per sprint)
Branches: `feature/advisor-directory` (Req 50-53) and `feature/academic-history-transcript` (Req 54-56), merged by Person 9 only.
Suggested commits: (1) models + seed + curriculum, (2) directory query builder, routes, controller + tests, (3) directory UI, (4) academic history service + UI, (5) transcript service + PDF + UI, (6) Postman collection + README. Put the commit hashes in your weekly report.
