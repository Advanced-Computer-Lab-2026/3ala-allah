# Extra hours: Person 8, Sprint 2 (Req 83-88, 90-93, 95, 96)

API at `/api/extra-hours`. Person 9's financial records stay at `/api/extra-hours-finance`. Everything below is covered by
`npm run test:extra-hours` (11 rule tests + 23 API tests). Demo data: `npm run seed:extra-hours` (also part of `seed:all`).

## Flow
Advisor requests (83) -> Coordinator approves / rejects with a note (87) -> **Awaiting Payment Choice** -> the student picks
(90) and confirms: wallet or sandbox gateway (91, retry 93) -> **Paid**, or next installment (92) -> **Deferred**.
Only a payment or a confirmed deferral activates the hours (`extra_hours_active`) and adds the courses to the schedule.
Withdraw (96) is possible only while the request is still pending. History (95) is `history[]` on the request.

## Decisions worth knowing (please review)
* **Hours of a request = catalogue credit hours** of the chosen courses. Price is worked out on the server: a course the student
  already failed or passed is *repeated* (EGP 1,000/h), otherwise *new* (EGP 800/h). The client never sends prices.
* **"Graduating within one year" = the student has an ACCEPTED graduation plan** (Person 7). Otherwise at most 3 h above the
  standard allowance; nobody above 34 h; probation students get none. Standard allowance comes from `graduationRules.standardAllowance`.
  If Person 3 publishes a different allowance helper, change `eligibilityFor()` in `services/extraHours.js` (one place).
* **Term**: defaults to the term whose advising deadline has not passed (Spring on 15 Nov 2026); the Advisor can pick another.
  Deadlines are *not* enforced on requests or payments (the seeded Winter advising deadline already passed).
* **One open request per student per term** (partial unique index `one_open_request_per_student_term`).
* **Payment safety**: a conditional "payment lock" update, so a double click / two tabs / wallet vs gateway can never charge twice;
  a crashed attempt reuses its wallet debit (looked up by `related_id`) and its financial record (unique reference).
* **Sandbox gateway** (`/gateway/:requestId/:sessionId`): has no card fields at all; the outcome is reported by the student's browser.
  A real gateway would call a signed webhook instead: replace `completeGateway()` only. No card data exists anywhere in the models.
* A failed or cancelled gateway attempt keeps the request open (status FAILED / CANCELLED) so Req 93's retry works; the student can
  also switch to the wallet or defer. Person 9's CANCELLED (deferred charge cancelled) is told apart by `is_open === false`.

## What I touch outside my own files (for Person 10's review)
| File | Change |
|---|---|
| `models/ExtraHoursRequest.js` | Person 9's model extended; every Person 9 field keeps its name. New: `decision`, `eligibility`, `payment_choice`, `settlement_option`, `payment_method`, `installment`, `gateway_sessions`, `is_open`, `payment_lock`, `workflow_restore`, `reason` |
| `app.js` | one line mounting `/api/extra-hours` |
| `seed/seedAll.js` | runs `seedExtraHours.js` |
| `seed/seedFinancialRecords.js` | Person 9's demo requests now carry `settlement_option` (needed for the Req 86 filter) |
| `frontend/src/App.jsx` | 3 nav entries + the hidden gateway route (`hidden: true` pages are not shown in the menu) |
| `frontend/src/pages/StaffPages.jsx` | an "Extra hours" tab for the Advisor on an opened student |
| `package.json` | `seed:extra-hours`, `test:extra-hours` |
`workflowStatus.js` is **not** edited: I record existing actions (`STUDENT_ACCEPTED` -> Pending Approval, `SCHEDULE_APPROVED` -> Awaiting
Payment Choice, `PAYMENT_CHOSEN` -> Ready to Process, `PAYMENT_DEFERRED` -> Deferred). A rejection / withdrawal restores the previous status.

## For the other Sprint 2 features (all exported from `services/extraHours.js`)
* **Person 3 / 4 (allowance, draft schedule)**: `activeExtraHoursFor(studentId, termId)` = extra hours usable now (Req 73);
  `activeExtraCourses(studentId, termId)` = the courses to include when the draft is built. If a schedule already exists the courses
  are pushed into `AdvisingSchedule.entries` (no slots) on activation; if not, read them with this helper.
* **Person 5 (processing, Req 81)**: `openRequestFor(studentId, termId?)` is the request still waiting for an approval or payment choice.
* **Person 6 (notifications)**: my code calls `createNotification` in one place (`notify()` in `services/extraHours.js`); swap it for `notify(user, type, message)`.
* **Person 9**: after every settlement I call `recordPayment` / `recordDeferredCharge`; a refund or cancellation through your flow works
  on my requests (tested: wallet credited, status REFUNDED, hours revoked, schedule entry removed).
