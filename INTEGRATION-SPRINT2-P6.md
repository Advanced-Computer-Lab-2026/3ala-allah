# Sprint 2 P6 — Yehia El Shayeb, 58-6588

Branch: `feature/yehia-p6-sprint2`. Base: team main `059594e`.
Scope: requirements 117, 120, 121 and 123–126 (24 marks).

## Delivered

- Reuse the existing P2 notifications page, ownership checks and read/unread API. It refreshes every minute while mounted.
- Normal-student swap creation alerts the requester and eligible anonymous partners only; completion alerts both participants. Stable event IDs prevent duplicate delivery.
- Existing P4/P2/P7/P8/P9 review, slot-decision, extra-hours, payment, deferral, refund and graduation/exit-exam notifications are retained. Add the missing student graduation rejection notice and coordinator mandatory-removal request notice.
- Typed `services/p6Notifications.js` helpers support student-type restrictions, active recipients, coordinator-only action alerts and idempotent event delivery.
- Hourly reminders for advising deadlines in the next seven days. One message per Cairo calendar day, recipient, student, term and deadline. Only active assigned advisors and active coordinators receive them. Processed schedules are excluded; reopening makes a schedule eligible again. Startup runs one sweep; later sweeps run hourly. Stop the process to stop the worker. There is no public endpoint to trigger reminders.
- Schedule processing/reopening history with immutable staff identity, student number, version, schedule ID, term, time and reason snapshots. No edits or deletions are exposed.
- Coordinator/admin global history at `/schedule-activity` and student-scoped history in their student details. Advisors/students cannot access either history API.
- Search by student number/staff name/email, action and Cairo date filters, paging, and CSV export of all matching rows (not merely the current page). CSV neutralizes spreadsheet formulas. Exports exceeding 50,000 entries ask for narrower filters rather than silently dropping data.
- Uses the shared React UI components and tokens, without introducing new colors or dependencies.

## P5 process/reopen integration — required before team evaluation

P5's process/reopen implementation is not present in base main. This branch does not implement P5's validation, slot assignment or processing endpoints.

The common `recordWorkflowAction` now automatically snapshots process/reopen actions and notifies the student. For one student with multiple schedules, pass the specific schedule ID:

```js
await recordWorkflowAction(studentId, 'SCHEDULE_PROCESSED', viewer._id, '', { scheduleId });
await recordWorkflowAction(studentId, 'SCHEDULE_REOPENED', viewer._id, reason, { scheduleId });
```

Use the existing `withSchedulingTransaction` around the complete validated P5 state change and the workflow call. Alternatively:

```js
const { commitScheduleTransition } = require('./services/scheduleActivity');
await commitScheduleTransition({ studentId, actionType: 'SCHEDULE_REOPENED',
  performedBy: viewer._id, note: reason, scheduleId }, async () => {
  // P5 validates access, current state, pending decisions and reason here.
  // Persist its new schedule/version here. All DB operations must be sequential.
});
```

Do not nest scheduling transactions. When already inside one, call `recordWorkflowAction` directly. A missing student, actor, schedule or reopening reason is rejected; do not log success before the actual mutation succeeds. Existing legacy workflow rows are not backfilled: they lack reliable historical version/staff snapshots.

## P9 financial-reversal requests

The current P9 module reverses financial records directly; it does not create a separate pending reversal request. When P9 adds that request action, call this after saving the request (inside its transaction where appropriate):

```js
const { notifyCoordinatorEvent } = require('./services/p6Notifications');
await notifyCoordinatorEvent({ type: 'FINANCIAL_REVERSAL_REQUESTED',
  eventId: reversalRequest._id, message: 'A financial reversal request requires your decision.' });
```

The helper is tested. No invented reversal-request endpoint is added to P9's module. Existing refund/cancellation student notices remain intact. Avoid adding calls to modules that already send the same event.

## API and run commands (PowerShell)

```powershell
$env:Path = "C:\Program Files\nodejs;C:\Git\cmd;" + $env:Path
npm.cmd ci
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run build
node --test tests/p6-sprint2.api.test.js
npm.cmd run demo
```

Open the printed address; sign in with the disposable demo coordinator or admin account. History is initially empty until genuine process/reopen events occur; no fabricated history is seeded into the team's database. Notifications are in-app, with no SMTP or third-party subscription required for P6. The demo database is disposable. For persistent operation use the existing replica-set/Atlas setup and `npm.cmd start`.

The reminders worker starts in both `server.js` and the disposable demo. Date windows and daily keys use `Africa/Cairo`. The seven-day window and daily frequency are explicit implementation choices because the supplied division does not specify exact reminder timing; confirm them with the team if the official specification is more precise.

## Shared-file changes for P10

Routes mounted in `app.js`; history navigation in `frontend/src/App.jsx` and student details; worker startup in `server.js`/`scripts/demo.js`; notification deduplication index; workflow context fields; transaction model initialization. No dependency, lockfile, .env or credential changes. `tests/draftSchedules.api.test.js` now creates a historical Winter schedule for its processed fixture; all original assertions remain.

Run the full suite serially with `node --test --test-concurrency=1 tests/*.test.js`. Test and browser results are in `P6-SPRINT2-VALIDATION.md`. Merge through P10 after reviewing these integration points.
