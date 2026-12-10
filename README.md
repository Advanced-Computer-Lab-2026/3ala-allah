# GUC University Schedule Management System

> **GUC Scheduling & Advising**: a MERN web platform that helps students, advisors, coordinators and administrators
> at the German University in Cairo build, review, approve and process student schedules.
> Team **3ala-allah**, Advanced Computer Lab (CSEN 704 / DMET 706), Winter 2026.

## Table of contents

- [Motivation](#motivation)
- [Build status](#build-status)
- [Code style](#code-style)
- [Screenshots](#screenshots)
- [Tech / framework used](#tech--framework-used)
- [Features](#features)
- [Code examples](#code-examples)
- [Installation](#installation)
- [API reference](#api-reference)
- [Tests](#tests)
- [How to use](#how-to-use)
- [Contribute](#contribute)
- [Credits](#credits)
- [License](#license)

---

## Motivation

Every semester, GUC advising is run largely on paper and email. Advising students (students on probation, students
with failed or unattended courses, undeclared majors and transfer students) need an advisor to hand-build a schedule
that respects prerequisites, credit-hour limits, offerings and timetable clashes. Extra credit hours must be approved
and paid for, mandatory courses may need to be removed, and graduation plans have to be checked by a coordinator.
Normal students follow a standard group schedule, but still want to swap whole groups with each other.

This project puts that whole process in one place:

- **Students** see their schedule, request changes, set preferences, pay for extra hours and follow their requests.
- **Advisors** build and validate draft schedules, and request extra hours, removals, exit exams and graduation plans.
- **Coordinators** approve or reject those requests, process schedules, and watch every student's status on one dashboard.
- **Administrators** manage users, terms, the course catalogue, course offerings and the financial records.

Every status is **calculated from what actually happened** (drafts, reviews, approvals, payments), never typed in by
hand, so everyone sees the same truth.

---

## Build status

- **Tests:** 510 automated tests pass (`npm test`, Node's built-in test runner against an in-memory MongoDB).
- **Sprint 1 and Sprint 2** functional requirements (Req 1–128) are implemented. Run `npm run seed:all` to get a
  demo database where every workflow status, request type and queue has data.
- There is **no CI pipeline** yet. Tests are run locally before merging.

**Known issues and limitations.** There is no such thing as a perfect project; these are the ones we know about:

1. **Email needs SMTP settings.** The password-reset code (Req 2), the advisor added/removed email (Req 13), the
   probation warning (Req 118) and the deadline reminders (Req 121) are only sent when `SMTP_*` values are set in
   `.env`. Without them the action still succeeds, the email is skipped, and the server logs
   `SMTP is not configured`. Delivery to real inboxes is not covered by the automated tests.
2. **Google Calendar sync (Req 116)** needs a Google OAuth client in `.env`. While the Google app is in "Testing"
   mode, only Google accounts added as test users can connect, and anyone else gets `Error 403: access_denied`.
   There is no "disconnect" button; synced events have to be deleted in Google Calendar by hand.
3. **The payment gateway (Req 91, 93) is a sandbox page inside the app**, not a real third-party gateway. It lets you
   simulate a successful, declined or cancelled payment; no card data is ever entered or stored.
4. **One group per class type.** A schedule holds one lecture, one tutorial and one lab group per course. Courses
   with more weekly hours (e.g. MATH 103: 4 lecture hours = 2 lectures) are modelled as a single lecture slot.
5. **Incomplete standard schedules are only warned about.** A standard schedule missing a cohort course or a class
   type shows an amber "Incomplete" label, but can still be published.
6. **Summer terms accept any course.** The catalogue has no Summer-only courses, so the Winter/Spring season check
   does not apply to Summer offerings.
7. **One status at a time.** A student's workflow status is the result of their latest action. A student with a
   pending slot change *and* a pending removal request shows one status, although the dashboard lists both requests.
8. **Advising reasons are stored, not recalculated live.** They are computed with the Req 59 rules when the
   database is seeded. Nothing in the UI edits grades, so they only change when the data is reseeded.
9. **Delete and deactivate confirmations** use the browser's built-in `confirm()` dialog, not a styled one.
10. **Schedule-activity CSV export** writes timestamps in UTC and raw column names (`staff_email`, …), while the
    screen shows Cairo time and friendly labels.
11. **`npm run seed:all` recreates the seeded users** with new ids on every run, so it is meant for a demo or
    evaluation database, not for real data.
12. **Narrow screens:** the top navigation wraps onto two lines for roles with many pages.

---

## Code style

- **Language and modules:** JavaScript everywhere. The backend uses **CommonJS** (`require` / `module.exports`);
  the React frontend (`frontend/`, `components/`) uses **ES modules** and JSX.
- **Naming conventions:**
  - `camelCase` for variables and functions (`calculateAllowance`, `whyNotRequestable`).
  - `PascalCase` for React components and Mongoose models (`StudentAdvisingPage`, `ExtraHoursRequest`).
  - `snake_case` for MongoDB fields (`guc_email`, `academic_standing`, `assigned_advisor_id`).
  - `UPPER_SNAKE_CASE` for constants and stored enum values (`PROBATION_GPA`, `'PENDING_APPROVAL'`, `'SCHEDULE_PROCESSED'`).
  - Ids are UUID strings (`randomUUID()`), never ObjectIds.
- **Project layout** (one responsibility per folder):
  `routes/` (URL and role checks) → `controllers/` (HTTP in/out) → `services/` (business rules, no HTTP) →
  `models/` (Mongoose schemas). The pages are in `frontend/src/pages/` and shared page components are in `components/`.
- **File names:** `<area>Routes.js`, `<area>Controller.js`, `<area>Rules.js` for pure rule functions;
  tests are `<area>.unit.test.js` (pure functions) or `<area>.api.test.js` (through the real app).
- **Comments** reference the requirement they implement (`// Req 83: …`), so a grader can find any requirement with search.
- **Errors** are thrown as `HttpError(status, message, { errors })` and turned into JSON by one error handler;
  validation errors are returned per field so the forms can highlight them.
- **Formatting:** 2-space indentation, single quotes, semicolons, lines kept around 120 characters. There is no
  linter configured; please follow the style of the file you edit.
- **Styling:** Tailwind CSS with design tokens in `frontend/src/theme/tokens.js` (also exposed as CSS variables for
  the components in `components/`).

---

## Screenshots

| | |
|---|---|
| **Sign in**: every role signs in with their GUC email (Req 1). ![Sign in](docs/screenshots/01-login.jpg) | **Student weekly schedule**: lecture, tutorial and lab with rooms, plus Google Calendar sync, CSV download and print (Req 31, 49, 116). ![Weekly schedule](docs/screenshots/02-student-weekly-schedule.jpg) |
| **Coordinator pending-work dashboard**: every student's status, blocking step and open requests (Req 122). ![Pending work](docs/screenshots/03-coordinator-pending-work.jpg) | **Draft schedule builder**: selected / allowed / extra / remaining hours, courses, slots and validation (Req 62–80). ![Draft builder](docs/screenshots/04-draft-schedule-builder.jpg) |
| **Extra-hours review**: eligibility checks, itemised cost and decision history (Req 84–87, 95). ![Extra-hours review](docs/screenshots/05-extra-hours-review.jpg) | **Course offering**: lecture, tutorial and lab groups with live seats and a weekly view (Req 22–27). ![Offering details](docs/screenshots/06-course-offering-details.jpg) |
| **Extra-hours financial records**: search, filters, cancellation requests and CSV export (Req 98–102, 127). ![Financial records](docs/screenshots/07-financial-records.jpg) | **Student graduation plan**: the Coordinator-accepted plan, term by term (Req 103–114). ![Graduation plan](docs/screenshots/08-student-graduation-plan.jpg) |

---

## Tech / framework used

**MERN stack**

| Layer | Technology |
|---|---|
| **M**ongoDB | MongoDB running as a **replica set** (needed for the multi-document transactions that keep seat counts and payments consistent), accessed through **Mongoose 9** |
| **E**xpress | **Express 5** REST API (`app.js`, `routes/`, `controllers/`, `services/`) |
| **R**eact | **React 18** + **React Router 6**, built with **Vite 5**, styled with **Tailwind CSS 3**, HTTP calls through **Axios** |
| **N**ode | **Node.js 22+** |

**Other libraries and services**

- **Authentication and security:** `jsonwebtoken` (signed session tokens in an HttpOnly, SameSite=Strict cookie or a
  Bearer header), `bcryptjs` (password hashing), `helmet` (security headers), `express-rate-limit` (login and
  reset-code throttling).
- **Email:** `nodemailer` over SMTP (reset codes, advisor and probation emails, reminders).
- **PDF:** `pdfkit` (transcript, payment receipt and deferred-payment confirmation downloads).
- **Google Calendar API** with OAuth 2.0 + PKCE (Req 116). The app never sees the Google password.
- **Testing:** Node's built-in `node:test`, `supertest` (HTTP), `mongodb-memory-server` (a throwaway MongoDB replica
  set per test file), `jsdom` (page rendering tests).
- **API engineering:** Postman for manual API checks during development.

---

## Features

Everything below is in the current build (Sprint 1 and Sprint 2, Req 1–128). Requirement numbers are in brackets.

**Every user**
- Sign in with a GUC email and password, password reset by a one-time code by email, sign out (1–3).
- Own profile with role-specific details, in-app notifications with "mark as read" (4, 5).

**Normal students**
- Weekly calendar of the processed standard schedule, registered courses and credit hours, details per course;
  download (CSV) or print (31–33, 49).
- Whole-schedule swaps: see eligible groups, request a swap, see others' anonymous open requests, complete one
  atomically, withdraw your own, follow statuses (34–39).
- Google Calendar sync of the processed schedule (116), notifications for swaps and schedule changes (117).

**Advising students**
- See the review-ready or processed schedule, ask for a slot change with a preference note, withdraw it, see the
  decision (31, 40–42).
- Academic history, transcript per academic year, transcript PDF (54–56); scheduling preferences with priorities (57).
- Assigned advisor (15), wallet and transaction history (89).
- Extra hours: see the approved request with costs, pay now (wallet or sandbox gateway) or defer to the next
  installment, retry a failed payment, receipt or deferred-payment confirmation PDF, full payment history (88, 90–95, 97).
- Accepted graduation plan and exit-exam decisions (114, 115); a probation warning email after two probation semesters (118).

**Advisors**
- Directory of all advising students with search and combinable filters; open any student's advising details (50–53).
- Advising summary: reasons, credit-hour allowance, schedule status, bachelor-project eligibility (59); add the
  bachelor project with up to 4 courses (60).
- Draft schedules: mandatory candidates, eligible courses, add/remove courses, assign/change/remove slots with live
  capacity and clash checks, save, validate, mark Ready for Student Review, process and reopen with a reason (61–82).
- Requests: mandatory-course removal (64), extra hours with live eligibility and pricing, withdrawal before approval,
  cancellation of a paid or deferred request (83, 96, 102), exit exams (108), graduation plans as private drafts,
  then submit (103–107).
- Slot-change requests of assigned students: search, filter, compare alternatives, approve or reject (43–48).
- Notifications when assigned a student or when a student submits or withdraws a slot change (119), and deadline reminders (121).

**Coordinators**
- All students with status, blocking step, search and filters (6–9); advisor management: add, remove, assign (11–14).
- Standard schedule templates per major, semester and group; assign or reassign normal students (28–30).
- Decide mandatory-course removals (65–69), extra-hours requests (84–87), exit exams (109) and graduation plans (110–113).
- Pending-work dashboard grouped by student type, request type and advisor (122).
- Schedule activity history with filters, search and CSV export (123–126); notifications for everything that needs a decision (120).
- Financial records with search, filters, CSV export, refunds and deferred-charge cancellations (98–102, 127).

**Administrators**
- Activate or deactivate accounts (10); academic terms with registration and advising-season dates (16, 17).
- Course catalogue: create, view, edit, delete, CSV import with row-level validation (18–21, 128).
- Course offerings with lecture, tutorial and lab groups, duplicate from a previous term, publish or unpublish (22–27).
- Record semester standings (triggers the Req 118 warning); read-only access to schedules and advising summaries.

**Sprint 3, Features 4 and 5**
- **Study-Partner Finder (Feature 4, advising students, "Study partners" page).** Advising students often take
  courses with students from other batches whom they do not know. A student who turns on "Show me to study partners"
  must choose the course the project is in, from their own current courses. They see the other advising students
  looking for partners in a course they are taking now: name, GUC ID, GUC email, project course, current courses and
  an optional note, with the students who share the most current courses first and a filter by course. Listings for
  courses the student is not taking are never shown. It is opt-in, off by default and reciprocal: only students who
  share their own details can see the list. Deactivated accounts never appear.
- **One-Time Conflict Request (Feature 5, every student, "Class conflicts" page).** A student who has an evaluation
  (or another conflict) at the same time as one of their classes clicks that class on their weekly schedule, picks the
  one date, gives the reason and uploads proof (PDF, PNG or JPG, up to 2 MB), and asks to attend another group that
  week, a make-up session or an excused absence. The system lists only the other groups of the same course and class
  type that week that do not clash with the student's schedule. The student's Advisor (advising students) or any
  Coordinator sees the request and the proof on one screen ("Class conflicts") and approves or rejects it; rejecting
  needs a reason, and the student is notified either way. Only that one date is affected: unlike a slot change
  (Req 40–48) the regular schedule never changes.
- Demo data: after `npm run seed:all`, run `npm run seed:sprint3-4-5` (opts in the advising students who can see their courses, except one, each for a project in a shared course, and
  creates one pending conflict request with a PDF proof). Tests: `npm run test:sprint3-4-5` (`studyPartners.api` (8),
  `conflictRules.unit` (6), `conflictRequests.api` (10)).

---

## Code examples

**1. Workflow status is calculated from completed actions, never typed in** (`services/workflowStatus.js`, Req 6, 122)

```js
function computeWorkflow(studentType, actions = [], fallbackDate = null) {
  const transitions = studentType === 'NORMAL' ? NORMAL_TRANSITIONS : ADVISING_TRANSITIONS;
  const relevant = actions
    .filter((a) => transitions[a.action_type])
    .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));

  const last = relevant[relevant.length - 1];
  const status = last ? transitions[last.action_type] : defaultStatus(studentType);
  return {
    status,
    blockingStep: BLOCKING_STEP[status],
    updatedAt: last ? new Date(last.created_at) : fallbackDate,
  };
}
```

**2. Credit-hour allowance with the probation reduction** (`services/advisingAllowance.js`, Req 59)

```js
function calculateAllowance(student) {
  const standard = C.standardAllowance(student.currentSemester); // 34 / 30 / 28 / 24 by semester
  if (standard === null) {
    return { standard: null, allowed: null, probation: isProbation(student), canIncrease: false, note: 'Allowance is defined from semester 3 onward' };
  }
  const probation = isProbation(student);
  const allowed = probation ? Math.ceil(standard * (1 - C.PROBATION_REDUCTION)) : standard; // 25% less, rounded up
  return { standard, allowed, probation, canIncrease: !probation };
}
```

**3. One rule decides which courses can be requested as extra hours** (`services/extraHours.js`, Req 83). The form
lists only courses for which this returns `null`, and the server rejects anything else with the returned reason.

```js
function whyNotRequestable(course, { profile, position, term, published, taken }) {
  const code = course.course_code;
  if (!isOfferedIn(course, term, published)) return `is not offered in ${term.name}`;
  if (!inScope(course, profile.major)) return `is not part of the ${profile.major} study plan`;
  if (position.passed.has(code)) return 'has already been passed';
  if (taken.has(code)) return taken.get(code);
  if (position.inProgress.has(code)) return 'is a course the student is taking right now';
  const missing = (course.prerequisites || []).filter((p) => !position.passed.has(p));
  if (missing.length) return `needs ${missing.join(', ')} to be passed first`;
  if (!(course.credit_hours > 0)) return 'has no credit hours in the catalogue';
  return null;
}
```

**4. Every signed-in request re-checks the session** (`middleware/auth.js`, Req 1, 3, 10). A deactivated account,
a logout or a password change ends existing sessions immediately.

```js
async function loadSession(userId, sessionId, secret) {
  const session = await AuthSession.findOne({ _id: sessionId, user_id: userId,
    expires_at: { $gt: new Date() } }).select('+credential_hash').lean();
  if (!session) return { error: 'Please log in again.' };
  const user = await User.findById(userId).select('+password_hash').lean();
  if (!user || user.account_status !== 'ACTIVE') return { error: 'Account is not active.' };
  if (session.credential_hash !== hashCode(user._id, user.password_hash, secret)) return { error: 'Please log in again.' };
  delete user.password_hash;
  return { user, session };
}
```

**5. A course is only offered in its catalogue season** (`services/offeringRules.js`, Req 22, 24, 70)

```js
function seasonMismatch(course, term) {
  const season = course.offering_season || 'BOTH';
  if (term.season === 'SUMMER' || season === term.season || (season === 'BOTH' && ['WINTER', 'SPRING'].includes(term.season))) return null;
  const label = { WINTER: 'Winter', SPRING: 'Spring', SUMMER: 'Summer', BOTH: 'Winter and Spring' };
  return `${course.course_code} is a ${label[season]} course in the catalogue, so it cannot be offered in ${term.name}`;
}
```

**6. Weekly Google Calendar events from a schedule** (`services/googleCalendar.js`, Req 116, excerpt)

```js
return schedule.slots.flatMap(slot => {
  const first = new Date(start);
  first.setUTCDate(start.getUTCDate() + (weekdays[slot.day] - start.getUTCDay() + 7) % 7); // first matching teaching day
  const day = first.toISOString().slice(0, 10);
  if (day > end) return [];
  const count = Math.floor((Date.parse(end) - first.valueOf()) / 604800000) + 1;          // every week until teaching ends
  return [{
    summary: `${slot.course_code} ${slot.course_name} (${slot.type_label})`,
    location: slot.room,
    start: { dateTime: `${day}T${slot.start_time}:00`, timeZone: 'Africa/Cairo' },
    end: { dateTime: `${day}T${slot.end_time}:00`, timeZone: 'Africa/Cairo' },
    recurrence: [`RRULE:FREQ=WEEKLY;COUNT=${count}`],
  }];
});
```

---

## Installation

**You need:** [Node.js 22+](https://nodejs.org), [Git](https://git-scm.com), and MongoDB running as a **replica set**
(either a local MongoDB, or the throwaway one this project can start for you).

```bash
git clone https://github.com/Advanced-Computer-Lab-2026/3ala-allah.git
cd 3ala-allah
npm install
```

**1. Create `.env`.** This copies `.env.example` and fills in a random `JWT_SECRET`:

```bash
npm run setup:env
```

| Variable | Needed for |
|---|---|
| `MONGO_URI` | The database, e.g. `mongodb://127.0.0.1:27017/guc_schedule?replicaSet=rs0` |
| `JWT_SECRET` | Sign-in (at least 32 characters; `setup:env` creates one) |
| `APP_ORIGIN`, `PORT` | The address the app runs on (default `http://localhost:5050`) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Optional: real emails (Req 2, 13, 118, 121) |
| `GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET` | Optional: Google Calendar sync (Req 116); register `APP_ORIGIN` + `/api/calendar/google/callback` as the redirect URI |

**2. Start MongoDB as a replica set.** Either use your own MongoDB (add `replication: replSetName: rs0` to `mongod.conf`,
restart it and run `rs.initiate()` once), or start a temporary one in a separate terminal (its data is lost when closed;
then use `?replicaSet=testset` in `MONGO_URI`):

```bash
npm run mongo
```

**3. Fill the database with the evaluation data.** This creates 10 advising students, 5 normal students, 5 advisors,
1 coordinator, 1 administrator, every CS/DMET course with 10 electives, terms, offerings, schedules and demo
requests. Warning: it replaces the seeded users and their data on every run.

```bash
npm run seed:all
```

**4. Run the app.** This builds the React app and serves everything on `http://localhost:5050`:

```bash
npm start
```

For development with hot reload, run the API with `npm run dev`, and the frontend in another terminal:

```bash
npm --prefix frontend run dev
```

**5. (Optional) Turn on the AI features (Sprint 3).** The AI Schedule Builder (an advising student's "Draft schedule"
tab) and the AI Study Coach (the advising student's "Study coach" page, and the "Study coach" tab staff see) use
Gemma 4 running on your own computer through LM Studio. No API key is needed, nothing goes over the internet once the
model is downloaded, and no student data leaves the machine. Only the computer that runs the app needs the model;
people who just open the app in a browser need nothing extra.

1. Install [LM Studio](https://lmstudio.ai) and open it once. This also installs the `lms` command-line tool.
2. Download the model (about 7 GB): search for `google/gemma-4-12b` in LM Studio's model search, or run
   `lms get google/gemma-4-12b` (check `lms --help` if your version names the command differently).
3. Start the local server and load the model:

   ```bash
   lms server start
   ```

   ```bash
   lms load google/gemma-4-12b
   ```

   `lms server start` prints the port. It is usually 1234, but LM Studio picks another one (such as 1235) when 1234
   is taken.
4. Add these lines to `.env`, with your port:

   ```
   AI_BASE_URL=http://127.0.0.1:1234/v1
   AI_MODEL=google/gemma-4-12b
   ```

5. Run the app as usual (`npm start`). When the model is reachable, the builder card and the Study coach page show a
   purple "google/gemma-4-12b · on this computer" badge.

Good to know:

- **Hardware:** the 12B model needs about 7 GB of free memory. On a slower laptop it works, just more slowly. As a
  guide, understanding the wishes takes about 8 seconds, and a study plan or a chat answer 20-40 seconds.
- **Warm-up:** the first request after the model is loaded can stall, so try each feature once before a demo.
- **Without the model nothing breaks:** the Advisor sets the builder's wishes with checkboxes, a built-in explanation
  replaces the AI one, and the coach gives built-in study plans (only its chat needs the model). Set
  `AI_ENABLED=false` to switch the AI off on purpose. `AI_TIMEOUT_MS` (default 45000) is the time limit for the short
  AI requests.
- **Other model servers:** any server with an OpenAI-compatible API should work, for example Ollama with
  `AI_BASE_URL=http://127.0.0.1:11434/v1`, but only LM Studio has been tested. The app asks for JSON-schema answers
  and turns Gemma's "thinking" off (`reasoning_effort: "none"`); a server that ignores this answers much more slowly
  and may hit the time limit.
- **Reminders:** the coach sends each student one in-app reminder per study week for every plan with tasks left
  (an hourly job started by `server.js`).

---

## API reference

All routes are under `/api`. Every route except sign-in and password reset needs a session: the HttpOnly login cookie
set by `POST /api/auth/login`, or `Authorization: Bearer <token>`. Roles are checked on the server. Errors are JSON:
`{ "message": "…", "errors": { "field": "…" } }`.

**Authentication and users**

| Method | Route | Who | What it does |
|---|---|---|---|
| POST | `/api/auth/login` | anyone | `{ email, password }` → signs in; rate-limited to 10 failed tries per 15 minutes (Req 1) |
| POST | `/api/auth/forgot-password` → `/api/auth/reset-password` | anyone | Emails a 6-digit code, then `{ email, code, password }` sets a new password (Req 2) |
| POST | `/api/auth/logout` | signed in | Ends the session; copied tokens stop working too (Req 3) |
| GET | `/api/users/profile` | every role | Own profile with role-specific details (Req 4) |
| GET | `/api/students?search=&studentType=&workflowStatus=&…` | Coordinator, Admin | All students with status and blocking step, searchable and filterable (Req 6–8) |

**Catalogue, offerings and standard schedules**

| Method | Route | Who | What it does |
|---|---|---|---|
| POST | `/api/catalogue/courses/import` | Admin | `{ csv, dryRun }`: validates every row, then creates or updates courses, all or nothing (Req 128) |
| POST | `/api/offerings` | Admin | Creates an offering with its lecture, tutorial and lab groups as an unpublished draft (Req 22) |
| POST | `/api/offerings/duplicate` | Admin | `{ source_term_id, target_term_id }` copies offerings as drafts and flags clashes (Req 24) |
| PUT | `/api/offerings/:id/publication` | Admin | `{ published }`, blocked if it would invalidate an active schedule (Req 27) |
| POST | `/api/templates/:id/students` | Coordinator | `{ student_ids }` assigns normal students to a standard group and seats them (Req 30) |

**Schedules, swaps and slot changes**

| Method | Route | Who | What it does |
|---|---|---|---|
| GET | `/api/schedule/me` | Student | The weekly schedule with days off and registered courses (Req 31–33) |
| POST | `/api/schedule/swaps` / `/api/schedule/swaps/:id/complete` | Normal student | Request a whole-schedule swap / complete someone's open request atomically (Req 35, 37) |
| POST | `/api/schedule/slot-changes` | Advising student | Ask to change one lecture, tutorial or lab slot (Req 40) |
| POST | `/api/slot-change-requests/:id/decision` | Advisor, Coordinator | `{ decision, replacementSlotId, note }` approve or reject (Req 48) |
| GET | `/api/calendar/google` | Student | Starts the Google OAuth sign-in to sync the processed schedule (Req 116) |

**Advising: drafts, requests and plans**

| Method | Route | Who | What it does |
|---|---|---|---|
| GET | `/api/advising/students/:studentId/summary` | Advisor, Coordinator, Admin | Reasons, allowance, status, bachelor eligibility (Req 59) |
| POST | `/api/draft-schedules/:studentRef/courses` | Advisor, Coordinator | Adds an eligible course to the draft (Req 71) |
| PUT | `/api/draft-schedules/:studentRef/courses/:courseCode/slots` | Advisor, Coordinator | Assigns slots with clash and seat checks in one transaction (Req 76) |
| POST | `/api/draft-schedules/:studentRef/process` | assigned Advisor, Coordinator | Processes a valid schedule; refused while anything is unresolved (Req 81) |
| POST | `/api/extra-hours/student/:studentRef` | Advisor | `{ courseCodes, reason }` requests extra hours, priced on the server (Req 83) |
| POST | `/api/extra-hours/:id/decision` | Coordinator | `{ decision: 'APPROVE' \| 'REJECT', note }` (Req 87) |
| POST | `/api/extra-hours/me/:id/pay/wallet` / `…/pay/gateway` / `…/defer` | Advising student | Settle an approved request (Req 90–92) |
| POST | `/api/graduation-plans/:id/submit` / `/:id/decision` | Advisor / Coordinator | Submit a finished plan / accept or reject it (Req 107, 113) |

**Coordinator and finance**

| Method | Route | Who | What it does |
|---|---|---|---|
| GET | `/api/dashboard/pending-work` | Coordinator | Every student's status and requests awaiting action, grouped (Req 122) |
| GET | `/api/schedule-activity` / `/api/schedule-activity/export` | Coordinator, Admin | Process and reopen history, filterable, as CSV (Req 123–126) |
| GET | `/api/extra-hours-finance/records` / `…/records/export` | Coordinator, Admin | Financial records with search, filters and CSV export (Req 98–101, 127) |
| POST | `/api/extra-hours-finance/records/:recordId/reverse` | Coordinator, Admin | `{ reason }` refunds a paid charge to the wallet or cancels a deferred charge, once (Req 102) |
| GET / PUT | `/api/study-partners/me` | Advising student | Own visibility `{ visible, course_code, note }` and current courses; `course_code` (one of the student's current courses) is required to turn it on (Sprint 3, Feature 4) |
| GET | `/api/study-partners?course=` | Advising student (visible) | Other visible advising students looking for partners in the viewer's current courses, most shared courses first (Sprint 3, Feature 4) |
| GET | `/api/conflict-requests/alternatives?slot_id=&date=` | Student | Other groups that week that do not clash (Sprint 3, Feature 5) |
| POST | `/api/conflict-requests` | Student | One-time conflict request for one class on one date, with the proof file (Sprint 3, Feature 5) |
| GET / POST | `/api/conflict-requests`, `/api/conflict-requests/:id/decision` | Advisor (own students), Coordinator | List and `{ decision: APPROVE \| REJECT, note }` (Sprint 3, Feature 5) |

Example:

```bash
curl -c cookies.txt -H "Content-Type: application/json" \
  -d '{"email":"coordinator@guc.edu.eg","password":"Password123!"}' http://localhost:5050/api/auth/login
curl -b cookies.txt "http://localhost:5050/api/students?studentType=ADVISING&workflowStatus=Pending%20Approval"
```

---

## Tests

The project has **510 automated tests in 43 files** (Node's `node:test`). API tests run the real Express app with
`supertest` against a throwaway MongoDB replica set from `mongodb-memory-server`, so nothing touches your database.
External services (Google, SMTP) are replaced by fakes.

```bash
npm test                                         # everything
node --test tests/extraHours.api.test.js         # one file
npm run test:offerings                           # a group (also: test:catalogue, test:records, test:finance, test:extra-hours, test:graduation)
```

| Area | Files (tests) |
|---|---|
| Offerings, templates, assignments (Req 22–30) | `offerings.api` (37), `offerings.unit` (34), `offerings.page` (13), `offerings.regressions` (11) |
| Advising rules, drafts, processing (Req 59–82) | `advisingRules.unit` (29), `draftSchedules.api` (9), `draftSlots.api` (7), `draftProcessing.api` (7), `draftScheduleRules.unit` (7) |
| Slot changes, swaps, schedules (Req 31–48) | `slotChangeRequests.api` (28), `schedule.api` (15), `slotChangeFlow.api` (4) |
| Extra hours and finance (Req 83–102, 127) | `extraHours.api` (23), `extraHours.rules.unit` (11), `extraHoursFinance.api` (16), `wallet.api` (8) |
| Records, graduation, exit exams (Req 54–56, 103–115) | `records.api` (19), `academicHistory.unit` (16), `graduationPlans.api` (18), `graduationRules.unit` (9), `exitExams.api` (15) |
| Auth, users, advisors, catalogue (Req 1–21, 128) | `auth` (15), `advisors.api` (17), `students` (11), `catalogue.unit` (13), `catalogue.api` (11), … |
| Calendar sync (Req 116) | `calendar` (17) |
| AI Schedule Builder and Study Coach (Sprint 3) | `scheduleBuilderRules.unit` (7), `scheduleBuilder.api` (6), `studyCoachRules.unit` (6), `studyCoach.api` (5) |

**Example tests**

1. **Two clicks process a schedule once** (`tests/draftProcessing.api.test.js`, Req 81)

```js
test('Req 81: two clicks at the same moment process the schedule once', async () => {
  const results = await Promise.all([processIt(u.adv, '57-1010', { version: 0 }), processIt(u.coord, '57-1010', { version: 0 })]);
  assert.deepStrictEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.strictEqual(await ScheduleActivity.countDocuments({ student_id: u.twice._id }), 1);
});
```

2. **A refund credits the wallet exactly once** (`tests/extraHoursFinance.api.test.js`, Req 102)

```js
const results = await Promise.all([
  reverse(u.coord, rec.paid._id, 'Request cancelled by the student'),
  reverse(u.admin, rec.paid._id, 'Request cancelled by the student'),
]);
assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
assert.equal(wallet.balance, before + 460000);
```

3. **Extra-hours rules reject invalid requests** (`tests/extraHours.api.test.js`, Req 83)

```js
let r = await post(u.adv, '/student/55-3003', { courseCodes: ['EXT 105'] }).expect(409);
assert.match(r.body.message, /Probation students cannot receive extra hours/);
r = await post(u.adv, '/student/53-1001', { courseCodes: ['EXT 101'] }).expect(409);
assert.match(r.body.message, /EXT 101 has already been passed/);
```

4. **Bachelor eligibility matches record codes with spaces** (`tests/advisingRules.unit.test.js`, Req 59)

```js
const spaced = passedAll.map((x) => ({ ...x, code: x.code.replace(/^([A-Za-z]+)(\d)/, '$1 $2') })); // "MATH 103"
const r = A.bachelorEligibility(student({ transcript: spaced }), curriculum);
assert.equal(r.eligible, true);
```

5. **The Google callback works with only the cookies a browser sends** (`tests/calendar.test.js`, Req 116)

```js
const res = await callback({ state: params.get('state'), code: 'auth-code-789' }, cookie).expect(302);
assert.equal(res.headers.location, '/schedule?calendar=synced');
assert.equal(createHash('sha256').update(sent.get('code_verifier')).digest('base64url'), params.get('code_challenge'));
```

6. **A course cannot be offered outside its season** (`tests/offerings.api.test.js`, Req 22)

```js
const r = await as(admin).post('/api/offerings', { term_id: term._id, course_code: 'CSEN 202', /* … */ }).expect(409);
assert.match(r.body.message, /CSEN 202 is a Spring course in the catalogue, so it cannot be offered in Winter 2026\/2027/);
```

---

## How to use

After `npm run seed:all`, every account's password is **`Password123!`**.

| Role | Email | Good for trying |
|---|---|---|
| Administrator | `admin@guc.edu.eg` | Users, terms, catalogue, offerings, financial records |
| Coordinator | `coordinator@guc.edu.eg` | Pending work, approvals, advisors, standard schedules, activity history |
| Advisor | `amr.hassan@guc.edu.eg` (also `salma.fathy`, `karim.nabil`, `mona.adel`, `youssef.samir`) | Draft schedules, requests, graduation plans |
| Advising student | `hana.mostafa@student.guc.edu.eg` (Ready for Student Review), `malak.sherif@…` (Pending Approval), `ziad.hossam@…` (Awaiting Payment Choice) | Review, slot changes, preferences, paying for extra hours |
| Normal student | `rana.yasser@student.guc.edu.eg`, `mazen.ashraf@student.guc.edu.eg` | Weekly schedule, whole-schedule swaps, calendar sync |

The seed gives one advising student per workflow status (Not Started → Draft → Ready for Student Review → Change
Request Pending → Pending Approval → Awaiting Payment Choice → Deferred → Ready to Process → Processed → Reopened),
each backed by matching requests, payments and history.

---

## Contribute

We welcome fixes and improvements, and there is plenty to do (see the **Known issues** list above).

1. Pick or open an issue, and say which requirement (Req number) it touches.
2. Create a branch **per feature**, not per person: `git switch -c fix/short-description` from an up-to-date `main`.
3. Commit small, meaningful steps, with the requirement in the message (e.g. `Req 81: block processing while …`).
4. Add or update tests, and run `npm test` before pushing.
5. Open a pull request into `main` and ask a teammate to review it. Merge with a regular merge: **no rebasing and no
   force-pushing** on shared branches.
6. Merge a few days before a deadline, not minutes before.

Good first contributions: a styled confirmation dialog to replace `confirm()`, a "disconnect Google Calendar" button,
a hard block for publishing incomplete standard schedules, CI that runs `npm test` on every pull request, and a linter
configuration matching the code style above.

---

## Credits

- Course material: the Advanced Computer Lab (CSEN 704 / DMET 706) project description, the
  `University_Schedule_Management_System.xlsx` requirements, the MET and DMET curriculum sheet and the CMS lab guides
  (Git/GitHub setup) by the course instructor and TAs.
- Official documentation:
  [MongoDB](https://www.mongodb.com/docs/manual/) (replica sets and transactions), [Mongoose](https://mongoosejs.com/docs/),
  [Express](https://expressjs.com/), [React](https://react.dev/), [React Router](https://reactrouter.com/),
  [Vite](https://vite.dev/guide/), [Tailwind CSS](https://tailwindcss.com/docs),
  [Node.js test runner](https://nodejs.org/api/test.html), [Supertest](https://github.com/ladjs/supertest),
  [mongodb-memory-server](https://github.com/typegoose/mongodb-memory-server),
  [Nodemailer](https://nodemailer.com/), [PDFKit](https://pdfkit.org/), [jsonwebtoken](https://github.com/auth0/node-jsonwebtoken),
  [Helmet](https://helmetjs.github.io/), [Google Calendar API](https://developers.google.com/calendar/api/guides/overview)
  and [OAuth 2.0 for web server apps](https://developers.google.com/identity/protocols/oauth2/web-server).
- [Postman](https://www.postman.com/) for manual API testing.
- AI assistance: Claude Code (Anthropic) helped with auditing requirements in the browser, bug fixes, tests and this
  README. Those commits are marked `Co-Authored-By: Claude`, and the chat logs are submitted with the course's AI-chatlog deliverable.
- Team: everyone who committed to this repository. See the
  [contributors page](https://github.com/Advanced-Computer-Lab-2026/3ala-allah/graphs/contributors).

---

## License

This is an academic project for the German University in Cairo. The source code is **not** released under an
open-source license; all rights are reserved by the team members.

The project uses these third-party packages under their own licenses:

| Package | License |
|---|---|
| express, mongoose, react, react-dom, react-router-dom, axios, vite, @vitejs/plugin-react, tailwindcss, jsonwebtoken, helmet, express-rate-limit, pdfkit, supertest, mongodb-memory-server, mingo, jsdom | MIT |
| bcryptjs | BSD-3-Clause |
| nodemailer | MIT-0 |

The **Google Calendar API** is used under the [Google APIs Terms of Service](https://developers.google.com/terms).
**MongoDB** server itself is not bundled with this project; it is licensed separately (Server Side Public License).
No payment provider is integrated: the payment gateway is an in-app sandbox, so no payment-provider license (such as
Stripe's Apache 2.0) applies.
