# Requirements 31-34, 49 and 89: schedule viewing and wallet (Person 7)

Built on `main` with P6's data: `student_group_assignments` -> `schedule_templates` -> `course_offerings.groups`.
Everything here is **read only**. The student comes from the login (`req.user._id`), never from the URL.

| Req | What | Endpoint | Who |
|---|---|---|---|
| 31 | My weekly calendar (course, name, lecture/tutorial/lab times, rooms, days off) | `GET /api/schedule/me` | `STUDENT` |
| 31 | A student's schedule | `GET /api/schedule/student/:studentId` | `ADVISOR`, `COORDINATOR`, `ADMIN` |
| 32 | Registered courses, credit hours of each, total | `GET /api/schedule/me/courses` | `STUDENT` |
| 33 | One course with its lecture, tutorial and lab details | `GET /api/schedule/me/courses/:courseCode` | `STUDENT` |
| 34 | Eligible destination groups with full weekly schedules | `GET /api/schedule/me/swap-options` | Normal `STUDENT` |
| 49 | Print page / CSV download of my schedule | `GET /api/schedule/me/print`, `GET /api/schedule/me/download` | `STUDENT` |
| 89 | Wallet balance and history | `GET /api/wallet` | Advising `STUDENT` |

All schedule routes take an optional `?term_id=`. Without it the student's most recently changed assignment is used.

## Rules
- **Req 31:** a normal student sees their own processed standard schedule. A student with none, and an advising student
  (drafts are a later sprint), get `{ "schedule": null, "message": ... }`. The week always has six rows, Saturday to Thursday,
  and `is_day_off` is true for a day without slots. Seat counts and capacities are never sent to students.
- **Req 34:** a group is offered only if it is a **published** template of the **same term** whose set of course codes is
  **exactly** the student's own (no extra, no missing), excluding the student's own group. Executing a swap (Req 35-37) is Sprint 2.
- **Req 49:** `/print` is a plain page that prints well (Print / Save as PDF in the browser). `/download` is a CSV file.
  Both escape names and rooms, and the CSV neutralises spreadsheet formulas.
- **Req 89:** money is whole **piastres** (integers). The history lists refund credits and payment debits with amount, date,
  related request/payment and the balance after each row, newest first. A student can only view: there is no add or spend endpoint.

## For the features that move money (Req 87-91, Sprint 2)
```js
const { creditWallet, debitWallet } = require('../services/walletService');
await creditWallet(studentId, 150000, { kind: 'REFUND', related_ref: requestId });   // refund credit
await debitWallet(studentId, 40000, { kind: 'PAYMENT', related_ref: paymentId });    // payment debit; refused if the balance is too low
```
Each call changes the balance and appends the history row in one atomic update (retried if another change got in first).

## For whoever builds the swap (Req 35-37)
Use `services/studentSchedule.js#eligibleSwapGroups` to validate the destination, and move the student with P6's
`withSchedulingTransaction` and `controllers/templateController.js#changeSeats`, so seat counts stay correct.

## Files
`models/Wallet.js`, `services/walletService.js`, `services/studentSchedule.js`, `controllers/{schedule,wallet}Controller.js`,
`routes/{schedule,wallet}Routes.js` (mounted in `app.js`), tests `tests/schedule.api.test.js` and `tests/wallet.api.test.js`.
`npm run seed:all` also creates a demo wallet history for every advising student.
