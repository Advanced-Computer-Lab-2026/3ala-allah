# Person 4, Sprint 2: draft schedule building (Req 62, 71-74, 79, 80)

An Advisor or Coordinator builds an advising student's schedule for one term as a draft, checks it, and marks it
**Ready for Student Review**. Mounted at `/api/draft-schedules`. Advisor and Coordinator only.

| Req | What | Route |
| --- | --- | --- |
| 62 | Create an open draft. The student's scheduling preferences are shown while it is created (optional, never block it). | `GET /:studentRef`, `POST /:studentRef` |
| 71 | Add an eligible non-mandatory course. | `GET /:studentRef/eligible-courses`, `POST /:studentRef/courses` `{ courseCode \| offeringId, version? }` |
| 72 | Remove a non-mandatory course. Its slots give their seats back (transaction). | `DELETE /:studentRef/courses/:courseCode?version=` |
| 73 | Selected, allowed, extra and remaining credit hours. | `GET /:studentRef/credit-hours` (also inside `GET /:studentRef`) |
| 74 | Save the incomplete draft (with notes) and continue later. | `PUT /:studentRef` `{ notes?, version? }` |
| 79 | All validation issues. | `GET /:studentRef/validation` |
| 80 | Mark a complete, valid draft Ready for Student Review. | `POST /:studentRef/ready-for-review` `{ version? }` |

`:studentRef` = the student's id or GUC student ID (`55-1001`). Every route takes `?termId=`; without it the term whose
advising is open is used (the same choice as extra hours). Any Advisor can **read** any advising student (the Req 50-53 rule);
only the student's **assigned Advisor** or a **Coordinator** can **change** the draft.

Frontend: a **Draft schedule** tab on the opened student (Advisor: Advising students; Coordinator: Students), in
`frontend/src/pages/DraftSchedulePages.jsx`.

## Rules (the PM may ask)
- **Status.** A draft can change only while the workflow status is `Draft` or `Reopened`. Creating one records `DRAFT_CREATED`
  (when the student was `Not Started`); Ready for Student Review records `SENT_FOR_STUDENT_REVIEW` and notifies the student.
  Statuses are never written by hand: `recordWorkflowAction` as everywhere else.
- **Eligible course (Req 71):** published offering in the term, part of the student's major, not later than their semester,
  not passed, not in progress, prerequisites passed, not already in the draft, not mandatory, and the hours fit what is left.
- **Credit hours (Req 73):** allowed = Req 59 allowance (34 / 30 / 28 / 24 by semester; probation 25% less, rounded up).
  Extra = paid or deferred extra-hours requests of the term (Person 8). Probation students never get extra.
  Remaining = allowed + extra - selected.
- **Validation (Req 79):** missing mandatory courses, missing (or deleted) lecture / tutorial / lab slots, too many slots of one
  kind, prerequisites, unpublished or deleted offerings, timetable clashes, over capacity, over the credit-hour limit. All of these
  **block** Ready for Student Review. A class on a day the student asked to keep free or avoid is only a **warning**.
- **Two people at once (Req 74):** the draft has a `version`. Send back the version you loaded; if someone changed it since, you get 409.
- A course added through paid extra hours cannot be removed here (it leaves through Person 9's refund / cancellation).

## For teammates
- **Person 5 (Req 75-78, 81, 82):** same document, `models/AdvisingSchedule.js`. Assign slots by setting `entries[].slot_ids`
  and moving seats with `withSchedulingTransaction` + `changeSeats` (as Req 72 does). `services/draftSchedules.js` exports
  `loadContext`, `issuesOf`, `requireDraft`, `assertCanEdit`, `checkVersion` and `writeDraft`, so Req 81 can refuse to process
  while `issuesOf(ctx)` has a blocking issue, and Req 82 only needs `recordWorkflowAction(..., 'SCHEDULE_REOPENED')` to make the draft editable again.
- **Person 3 (Req 59, 63, 69, 70):** a mandatory course is an entry with `mandatory: true` (Req 63 pushes it). Req 61 failed or
  unattended courses without `removal_approved` are treated as mandatory too. Req 70 can reuse `rules.ineligibleReason` from
  `services/draftScheduleRules.js` with `remainingHours: null`, so "eligible" means the same thing in both places.
- **Person 1:** after Req 80 the student sees the schedule at `GET /api/schedule/me` (Person 7's view), and slot-change requests can start.

## Changes to shared files (for the merge)
- `models/AdvisingSchedule.js`: new fields `entries[].mandatory`, `entries[].added_by`, `entries[].added_at`, `notes`,
  `last_saved_at`, `last_saved_by`, `version`. All have defaults, so existing documents and the extra-hours code keep working.
- `app.js`: mounts `/api/draft-schedules`.
- `frontend/src/pages/StaffPages.jsx`: the new **Draft schedule** tab.

## Files
`services/draftScheduleRules.js` (pure rules), `services/draftSchedules.js`, `controllers/draftScheduleController.js`,
`routes/draftScheduleRoutes.js`, `frontend/src/pages/DraftSchedulePages.jsx`,
tests `tests/draftScheduleRules.unit.test.js` (6) and `tests/draftSchedules.api.test.js` (8).

```
node --test tests/draftScheduleRules.unit.test.js tests/draftSchedules.api.test.js
```
