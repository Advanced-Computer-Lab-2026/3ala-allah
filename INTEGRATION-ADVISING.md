# Person 5 — Advising / Academic Information (Req 50–59, 61)

Built on the **Sprint 1 unified schema** used by `feature-Coordinator` (UUID string `_id`s,
`users` / `student_profiles` collections, `middleware/auth.js`, `services/workflowStatus.js`).

## Endpoints
All routes need a logged-in user (`Authorization: Bearer <token>` from Req 1).
`:id` is `student_profiles.student_id` (= `users.user_id`); students use `me`.

| Req | What | Endpoint | Roles |
|---|---|---|---|
| 50 | All advising students + advisor, workflow status, blocking step, last update | `GET /api/advising/students` | Advisor, Coordinator |
| 51 | Search by student ID (prefix), name, GUC email | `?search=` | |
| 52 | Filters (combinable): `advisor` (`me` = my students, `none`), `major`, `reason`, `status`, `pendingType` | `?advisor=&major=&reason=&status=&pendingType=` + `GET /api/advising/students/filter-options` | |
| 53 | Open a selected student's advising details | `GET /api/advising/students/:id` | Advisor, Coordinator |
| 54 | Academic history: completed (grades), current, remaining (hours, prerequisites, offering season), Advisor, major, GPA, completed hours, semester | `GET /api/academic/:id/history` | Advising Student (own), Advisor, Coordinator |
| 55 | Attended years / transcript of one year (Winter, Spring, Summer, 1st & 2nd makeup) | `GET /api/academic/:id/transcript/years`, `GET /api/academic/:id/transcript?year=2025/2026` | same |
| 56 | Download the transcript as PDF | `GET /api/academic/:id/transcript/pdf?year=2025/2026` | same |
| 57 | Submit / update ranked preferences (blocked after the advising deadline) | `GET /api/preferences/me`, `PUT /api/preferences/me` | Advising Student |
| 58 | View a student's latest preferences, priority order, last update | `GET /api/preferences/:id` | Advisor, Coordinator |
| 61 | Failed + unattended courses as mandatory candidates | `GET /api/academic/:id/mandatory-courses` | Advisor, Coordinator |
| 59 (Sprint 2) | Advising reasons, credit-hour allowance, schedule status, bachelor eligibility | `GET /api/academic/:id/advising-info` | Advisor, Coordinator, Administrator |

`PUT /api/preferences/me` body — items in priority order (first = priority 1):
```json
{ "items": [ { "type": "DAY_OFF", "day": "THURSDAY" },
             { "type": "AVOIDED_TIME", "from": "08:15", "to": "10:00" },
             { "type": "PREFERRED_GROUP", "group": "T12" } ],
  "note": "I work part-time on Thursdays." }
```
Types: `PREFERRED_DAY`, `AVOIDED_DAY`, `DAY_OFF` (need `day`), `PREFERRED_TIME`, `AVOIDED_TIME`
(need `from`, `to`, optional `day`), `PREFERRED_GROUP` (needs `group`). Days: Saturday–Thursday.

## New collections (owned by Person 5)
| Collection | Model | Notes |
|---|---|---|
| `academic_records` | `models/AcademicRecord.js` | one row per attempt: `academic_year` "2025/2026", `season` WINTER/SPRING/SUMMER, `attempt` REGULAR/FIRST_MAKEUP/SECOND_MAKEUP, `grade_letter`, `grade_points` (GUC: 0.7 best, 4.0 last pass, 5.0 fail), `status` COMPLETED/FAILED/UNATTENDED/IN_PROGRESS |
| `scheduling_preferences` | `models/SchedulingPreference.js` | one document per student (`_id` = student_id) |

## What this reads from other people
- **Course catalogue (Req 18–21):** `course_catalogue` via `models/Course.js`. If the catalogue owner
  already has a model, keep theirs and adjust **only** `normalizeCourse()` in `services/courseCatalog.js`.
- **Academic terms (Req 16–17):** collection `academic_terms`, fields `term_start`, `term_end`,
  `advising_deadline` (other common spellings are also accepted — see `services/externalData.js`).
  With no term in the DB, preferences are never blocked.
- **Sprint 2 requests:** the pending-request filter (Req 52) and approved removals (Req 61) read
  `slot_change_requests`, `extra_hours_requests`, `mandatory_course_removal_requests`,
  `exit_exam_requests` with `student_id` + `status: 'PENDING' | 'APPROVED'`. Please use these names.
- **Student profile:** optional `advising_reasons: [String]` (e.g. `['TRANSFER']`) and `is_transfer`.
  Probation, >2 failures in a season, unattended and undeclared major are calculated automatically.

## Merging
- Branch `feature-advising-academic` starts from `feature-Coordinator`, so it already has the shared
  User/StudentProfile models, auth middleware and workflow status.
- `server.js`: keep all `app.use(...)` lines — this branch adds `/api/advising`, `/api/academic`, `/api/preferences`.
- `package.json`: adds `pdfkit` (dependency), `mingo` (dev, used by tests) and `npm run seed:academic`.
- `feature-academic-records` also has `models/AcademicRecord.js`, `models/SchedulingPreference.js`,
  `controllers/academicController.js`, `routes/academicRoutes.js` and components for history,
  transcript and preferences. Those use MongoDB ObjectId references, which do not work with the
  UUID `_id`s of the shared StudentProfile. When merging, **keep this branch's versions** of those four
  files and drop `components/AcademicRecords/*` and `components/AdvisorManagement/StudentPreferences.jsx`
  (replaced by `components/Advising/*`). The advisor-management files (Req 11–15) are untouched.

## Frontend (`components/Advising/`)
- `AdvisingPage.jsx` — Advisor route: list (50–52) → click a row → details with tabs (53, 54, 55–56, 58, 61, 59).
- `MyAcademicPage.jsx` — Advising Student route: history (54), transcript + PDF (55–56), preferences (57).
- `api.js` reads the JWT from `localStorage.token` and calls `/api/...` (set the React dev-server proxy to the
  Express port). Change `getToken()` if the login stores the token elsewhere.
- Needs `axios`. Styles are in `advising.css` (all classes start with `adv-`).

```jsx
<Route path="/advising" element={<AdvisingPage />} />        {/* Advisor */}
<Route path="/my-academics" element={<MyAcademicPage />} />   {/* Advising Student */}
```

## Run and test (Command Prompt)
```bat
npm install
npm run test:advising     :: 21 automated tests, no MongoDB needed
npm run seed              :: users, student profiles, workflow history (feature-Coordinator)
npm run seed:academic     :: course catalogue, academic records, sample preferences
npm run dev               :: window 1: API on http://localhost:5050
npm run smoke             :: window 2: 34 PASS/FAIL checks on the real server + saves transcript-test.pdf
npm run token             :: prints a login token per role (dev only, until Req 1 login is merged)
```
MongoDB Atlas instead of a local MongoDB: run `set MONGO_URI=mongodb+srv://...` in each window first.
Seed logins: advisors e.g. `amr.hassan@guc.edu.eg`, students e.g. `omar.khaled@student.guc.edu.eg`,
password `Password123!`.

## Rules the PM may ask about
- **GPA**: credit-hour weighted, `Σ(points × hours) / Σ(hours)`, one grade per course (the passing attempt,
  else the latest graded attempt). Unattended courses are not graded.
- **Probation**: GPA ≥ 3.70. Allowance 34 (sem 1–4), 30 (5–6), 28 (7), 24 (8+); probation = 25 % less rounded
  up (34 → 26, 30 → 23, 28 → 21, 24 → 18) and no increase.
- **Mandatory candidates**: last attempt FAILED or UNATTENDED and never passed afterwards; hidden while being
  retaken; marked "removal approved" when a Coordinator approved removal.
- **Bachelor eligibility**: all semester 1–6 courses + all English (AS, SM, CPS, RPW) passed; still eligible with
  only one or two *failed* semester 1–6 courses if English is complete.
