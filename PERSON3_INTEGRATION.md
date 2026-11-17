# Person 3 – integration notes (do not need to be committed)

All files sit in the team's normal folders. **Nothing existing is modified by this branch.** Person 10 (or you, in a tiny follow-up commit) adds:

## app.js – after `app.use(express.json({ limit: '8kb' }));` (line 27), with the other mounts
```js
app.use('/api/advising', require('./routes/advisingRoutes')); // Person 3: Req 59, 60, 63-70
```

## frontend/src/App.jsx
```jsx
import { AdvisingWorkspaceHomePage, StudentAdvisingPage } from './pages/AdvisingWorkspacePages';
import { RemovalRequestsPage, RemovalRequestDetailsPage } from './pages/MandatoryRemovalPages';
```
Add to the **ADVISOR** list (and the same four entries with `role="COORDINATOR"` in the **COORDINATOR** list):
```jsx
{ path: '/advising-workspace', label: 'Advising workspace', element: <AdvisingWorkspaceHomePage role="ADVISOR" /> },
{ path: '/advising-workspace/:studentId', hidden: true, element: <StudentAdvisingPage role="ADVISOR" /> },
{ path: '/removal-requests', label: 'Removal requests', element: <RemovalRequestsPage role="ADVISOR" /> },
{ path: '/removal-requests/:id', hidden: true, element: <RemovalRequestDetailsPage role="ADVISOR" /> },
```
Optional for **ADMIN** (read-only overview, Req 59): `{ path: '/advising-workspace/:studentId', hidden: true, element: <StudentAdvisingPage role="ADMIN" /> }`.

In the header nav, hide the `hidden` entries (routes with `:params` must not be menu links):
```jsx
{pages.filter((p) => !p.hidden).map((p) => ( <NavLink ...> ))}
```
To open a student from the advisor directory (Req 53), link to `/advising-workspace/<guc_student_id>`.

## What was reused from the team's code (nothing duplicated)
`middleware/auth` (protect, requireRole), `services/httpError` (HttpError + handleErrors), `services/gpa`, `services/academicHistory`, `services/academicConfig`, `services/inAppNotifications`, `data/curriculum` (English codes), `frontend/src/ui.jsx` + `api/api.js` + Tailwind theme.

## Run my tests (no database needed)
`node --test tests/advisingRules.unit.test.js tests/advisingFlow.test.js`
(`npm test` also picks them up because it runs `tests/*.test.js`.)

## Assumptions to confirm with the PM
Probation = GPA ≥ 3.70, allowance −25% rounded up · allowance undefined below semester 3 · bachelor eligibility = all English done and ≤2 failed (not unattended) semester 1-6 courses missing · "restricted pair" = same CS/Math/Physics family and one is a prerequisite of the other (`extraRestrictedPairs` in `services/advisingConstants.js`) · `offering_season = BOTH` = Winter + Spring · response note required for approve and reject.

## Hand-off to Person 4
Bachelor placements (`bachelor_placements`) and mandatory selections (`mandatory_selections`) are stored in their own collections. The draft-schedule builder should read them. Req 69 already pulls an approved course out of unprocessed `AdvisingSchedule.entries`.
