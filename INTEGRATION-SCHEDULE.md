# Requirements 31-34, 49 and 89: schedule views and wallet (Person 7)

Built on `main` (Express 5, Mongoose, `protect` / `requireRole`, UUID string ids). Everything here is **read-only** except
`services/walletService.js`, which refund and payment features call. A normal student's schedule is not stored on its own:
it is built on read from `student_group_assignments` (Req 30) -> `schedule_templates` (Req 28) -> `course_offerings.groups` (Req 22),
so a changed room or time shows up at once and no second copy can go out of date.

| Req | What | Endpoint | Who |
|---|---|---|---|
| 31 | My weekly calendar (Saturday first, days off shown) | `GET /api/schedule/me` | `STUDENT` (normal) |
| 31 | A named student's schedule | `GET /api/schedule/student/:studentId` | `ADVISOR`, `COORDINATOR`, `ADMIN` |
| 32 | Registered courses, credit hours, total | `GET /api/schedule/me/courses` | `STUDENT` (normal) |
| 33 | One course with its lecture, tutorial and lab details | `GET /api/schedule/me/courses/:offeringId` | `STUDENT` (normal) |
| 34 | Groups I could swap into, with full weekly schedules | `GET /api/schedule/swap-groups` | `STUDENT` (normal) |
| 49 | Print page or CSV download | `GET /api/schedule/me/export?format=html\|csv` | `STUDENT` (normal) |
| 89 | Wallet balance and history | `GET /api/wallet` | `STUDENT` (advising) |

## Rules
- **Req 34 is a view.** It lists published groups of the **same term** whose set of course codes is **exactly** the student's, never the
  student's own group. Each group has its complete weekly calendar, `has_free_seats`, and the response says whether the swap deadline is open
  (`swap_open`). Submitting a swap (Req 35 and later) is not part of this requirement. When it is built, move seats with
  `withSchedulingTransaction` + `changeSeats` from P6 and call `assertBeforeDeadline('swap')`.
- **Advising students** have no stored schedule yet (drafts belong to the advising workflow), so the schedule routes answer 404
  with a clear message instead of showing someone else's data. Hook the advising draft in `controllers/scheduleController.js#scheduleOf` when it exists.
- **Export** escapes every value in the HTML page and neutralises leading `= + - @` in the CSV, because course and room names are typed by administrators.
- **Wallet** amounts are **whole piastres** (100 = 1 EGP). The history (type, amount, date, related request/payment, `balance_after`) lives inside the
  wallet document, so a balance change and its history row are one atomic write guarded by a `version` check.
  Other features change a wallet only like this:
  ```js
  const { creditWallet, debitWallet } = require('../services/walletService');
  await creditWallet(studentId, 25000, { related_type: 'REFUND_REQUEST', related_id: request._id, description: 'Dropped course' });
  await debitWallet(studentId, 12050, { related_type: 'PAYMENT', related_id: payment._id });   // 409 if the balance is too low
  ```

## Files
`services/scheduleService.js`, `services/scheduleExport.js`, `controllers/scheduleController.js`, `routes/scheduleRoutes.js`,
`models/Wallet.js`, `services/walletService.js`, `controllers/walletController.js`, `routes/walletRoutes.js` (both mounted in `app.js`),
wallet demo data in `seed/seedAll.js`, tests in `tests/schedule.api.test.js` and `tests/wallet.api.test.js`.

## Try it (PowerShell)
```
npm run mongo          # keep open (a replica set, needed by Req 30)
npm run seed:all
npm run seed:offerings # P6 demo offerings and standard schedules, then assign a normal student to a group (Coordinator page)
npm run dev
npm test
```
