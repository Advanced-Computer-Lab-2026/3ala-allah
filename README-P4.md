# Person 4 — Advisor management and scheduling preferences (Req 11–15, 57, 58, 61)

Built on `main`: login and roles come from `middleware/auth.js` (Person 1), users and students from
`models/User.js` / `models/StudentProfile.js` (UUID string ids), the advising deadline from
`services/termRules.js` (Person 5). Run `npm test` — the tests for this module are in `tests/advisors.api.test.js`.

Every route needs a login (`Authorization: Bearer <token>` or the login cookie). Roles are checked on the server;
a student's own id always comes from the login, never from the URL.

| Req | Who | Route | What it does |
| --- | --- | --- | --- |
| 11 | Coordinator | `POST /api/advisors/add` `{guc_email}` | Finds the existing advisor account by `@guc.edu.eg` email, puts them into the advising system and returns their full name. Already in the system → 200 with `already_active`. |
| 12 | Coordinator | `DELETE /api/advisors/remove/:email` | Takes the advisor out of the advising system (`advising_active=false`). The account stays active (that is Req 10) and the activity history is kept. Their students are unassigned and their assignment rows are closed. |
| 13 | Advisor | (automatic) | An email goes to the advisor when added or removed. A mail failure is reported as `email_sent:false` and never undoes the change. |
| 14 | Coordinator | `POST /api/advisors/assign` `{studentId \| guc_student_id, advisorId \| advisor_email}` | Only Advising Students, only active advisors. Reassigning closes the old row in `advisor_assignments` and opens a new one, so the advisor history is preserved. |
| 15 | Advising Student | `GET /api/advisors/my-advisor` | Name and GUC email of the student's own advisor. |
| 57 | Advising Student | `PUT /api/academic/preferences` `{preferences:[{type,value,priority}]}` · `GET /api/academic/preferences` | Submits the whole list (replaces the previous one; `[]` clears). Several per type, ranked by priority. Blocked after the advising deadline. |
| 58 | Advisor (assigned students) / Coordinator | `GET /api/academic/preferences/:studentId` | Latest preferences in priority order with `last_updated`. A student with none returns an empty list. |
| 61 | Advisor (assigned students) / Coordinator | `GET /api/academic/failed-unattended/:studentId` | Failed and unattended courses, each `mandatory` unless `removal_approved`. |
| — | Coordinator | `GET /api/advisors` | Advisor list for the Coordinator screens. |

Preference types: `PREFERRED_DAY`, `AVOIDED_DAY`, `DAY_OFF` (day names), `PREFERRED_TIME_RANGE`, `AVOIDED_TIME_RANGE` (`09:00-12:00`),
`PREFERRED_GROUP`, `NOTE` (one, up to 500 characters). Up to 30 items.

## Changes to shared files (for the merge)
- `models/User.js`: new field `advising_active` (Boolean, default `true`).
- `app.js`: `createApp` takes an optional `sendAdvisorEmail`, and mounts `/api/advisors` and `/api/academic`.
- Req 61 reads `models/AcademicRecord.js` (`status` FAILED / UNATTENDED). Person 8's academic history should fill it, or share the model.
- SMTP uses the same `SMTP_*` variables as the password-reset mailer.

Academic history and transcripts (Req 54–56) are Person 8's and are no longer in this branch.
