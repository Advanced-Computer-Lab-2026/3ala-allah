# Person 7 (Sprint 2): graduation plans and exit exams — Req 103–115

Six stacked feature branches, each built on the previous one (merge them in this order):

| # | Branch | Reqs |
|---|--------|------|
| 1 | `feature/p7-exit-exam-request` | 108 |
| 2 | `feature/p7-exit-exam-review` | 109 |
| 3 | `feature/p7-graduation-plan-create` | 103, 106 |
| 4 | `feature/p7-graduation-plan-manage` | 104, 105, 107 |
| 5 | `feature/p7-graduation-plan-review` | 110, 111, 112, 113 |
| 6 | `feature/p7-student-graduation-view` | 114, 115 |

The branches start from `feature-p9-financial-records`, because that branch has the React app shell and
`FRONTEND-STYLEGUIDE.md`. Until P9 is merged into `main`, a P7 pull request also shows P9's three commits.

## Where it is in the app

| Req | Who | Where | API |
|-----|-----|-------|-----|
| 108 | Advisor | Advising students → open a student → **Exit exam** tab; **Exit exams** page lists my requests | `GET/POST /api/exit-exams/student/:studentRef`, `GET /api/exit-exams/mine` |
| 109 | Coordinator | **Exit exams** page → row → Approve / Reject with a note | `GET /api/exit-exams?status=&q=`, `GET /api/exit-exams/:id`, `POST /api/exit-exams/:id/decision` |
| 103 | Advisor | **Graduation plans** → New plan → pick a student → term per course | `GET /api/graduation-plans/student/:ref`, `POST …/student/:ref/preview` |
| 106 | Advisor | **Save as draft** (private to the creating Advisor) | `POST /api/graduation-plans/student/:ref` |
| 104 | Advisor | open a draft → **Save changes** | `PUT /api/graduation-plans/:id` |
| 105 | Advisor | open a draft → **Delete draft** → confirm | `DELETE /api/graduation-plans/:id` |
| 107 | Advisor | **Submit plan** (enabled only when complete and valid) | `POST /api/graduation-plans/:id/submit` |
| 110 | Advisor / Coordinator | Advisor: Graduation plans → Submitted / Accepted chips. Coordinator: **Graduation plans** page | `GET /api/graduation-plans/mine`, `GET /api/graduation-plans` |
| 111 | Coordinator | status chips, Advisor, submitted from / to | `?status=&advisorId=&from=&to=`, `GET /api/graduation-plans/options` |
| 112 | Coordinator | search box | `?q=` (student ID, Advisor name or GUC email) |
| 113 | Coordinator | plan → **Accept plan** / **Reject and return** with a note | `POST /api/graduation-plans/:id/decision` `{ decision: ACCEPT\|REJECT, note }` |
| 114 | Advising Student | **Graduation plan** page | `GET /api/graduation-plans/me` |
| 115 | Advising Student | **Graduation plan** page → Exit-exam requests | `GET /api/exit-exams/me` |

## Data

* `exit_exam_requests` (`models/ExitExamRequest.js`): `PENDING → APPROVED | REJECTED`. `is_open` (pending or approved) has a
  partial unique index, so a student never has two open requests, even if two Advisors submit at the same moment.
* `graduation_plans` (`models/GraduationPlan.js`): `DRAFT → SUBMITTED → ACCEPTED`; a rejection sets it back to `DRAFT`
  with `decision.result = 'REJECTED'` (shown as "Returned draft"). One plan per Advisor per student (unique index);
  one submitted-or-accepted plan per student (`is_locked` partial unique index). Every state change is one conditional
  update, so double clicks and two Coordinators deciding at once cannot both succeed.

## The plan rules (`services/graduationRules.js`, pure functions, unit tested)

* **Terms**: the next Winter, Spring and Summer after the current term (`getCurrentTerm()` from P5, else today's date).
* **Remaining courses**: exactly what P8's Academic history shows (`services/academicHistory.js`).
* **Season**: `BOTH` = Winter or Spring. If the plan term exists and already has published offerings (P6), the course
  must be one of them (Req 27). Otherwise the catalogue's offering season decides.
* **Prerequisites**: a prerequisite that is itself a remaining course must be in an earlier plan term.
* **Credit hours**: Req 59 standard allowance for the semester the student will be in (34 / 30 / 28 / 24, probation
  25 % less rounded up; Summer does not count as a semester), plus Coordinator-approved extra hours for that term
  (`extra_hours_requests` with status `AWAITING_PAYMENT_CHOICE`, `PAID` or `DEFERRED`), max 34, none for probation.
* **Exit exam**: an approved request lets the plan leave that single failed course unassigned; a pending one does not.
* Drafts may be incomplete or have problems; submission needs zero issues.

## Notes for teammates

* **Person 3 (Req 59)**: `standardAllowance()` in `services/graduationRules.js` uses the Req 59 numbers. When your
  allowance service exists, call it from `termLimits()` so there is one source.
* **Person 6 (Req 117, 120)**: P7 already sends in-app notifications through `services/inAppNotifications.js`:
  Coordinators on a new exit-exam request or plan submission; Advisor and student on exit-exam decisions; Advisor on
  plan accept/reject; student on plan acceptance. Swap in your `notify()` helper if you add one.
* **Person 8 (Req 83–96)**: approved extra hours are read from `ExtraHoursRequest` (`student_id`, `term_id`, `status`,
  `total_hours`). Keep those field names.
* **Person 10 (merge)**: shared files touched: `app.js` (two `app.use` lines), `frontend/src/App.jsx` (imports + nav
  entries for Advisor, Coordinator and Advising Student), `frontend/src/pages/StaffPages.jsx` (Exit exam tab),
  `seed/seedAll.js` (runs `seedGraduation.js` last), `package.json` (`seed:graduation`, `test:graduation`),
  `services/httpError.js` (passes an optional `validation` field through; no change for other callers).

## Running and testing

```
npm run mongo          # separate window; MONGO_URI=...?replicaSet=testset in .env
npm run seed:all       # includes seed:graduation: Malak Sherif (54-1005) gets one failed course for the exit-exam demo
npm run seed:offerings # optional: Winter offerings from P6
npm run dev            # http://localhost:5050, password for every seeded user: Password123!
npm run test:graduation   # 40 P7 tests (exit exams, plan rules, plan API)
npm test                  # the whole suite
```

Demo accounts: Advisor `karim.nabil@guc.edu.eg` (Malak's advisor), Coordinator `coordinator@guc.edu.eg`,
Advising Students `malak.sherif@student.guc.edu.eg` and `jana.hesham@student.guc.edu.eg`.

## Known limitations

* The Summer term accepts only courses whose catalogue season is `SUMMER` (none in the seeded catalogue) unless the
  Administrator publishes Summer offerings, because the sheet says offering seasons must be respected.
* Plans are checked against the student's record when they are opened; if grades change after submission, the
  Coordinator sees a warning instead of the plan changing.
* No requirement covers withdrawing an exit-exam request, so a pending request can only be decided by the Coordinator.
