# Person 9 — Extra-hours financial records (Req 94, 97–102, 127)

Branch `feature-p9-financial-records`, built on `sprint-1-frontend` (main + the React app served by Express).

| Req | Who | Where in the app | API |
|-----|-----|------------------|-----|
| 94  | Advising Student | Extra-hours payments → Receipt / Confirmation → Download PDF | `GET /api/extra-hours-finance/me/:id/receipt[?format=pdf]` |
| 97  | Advising Student | Extra-hours payments | `GET /api/extra-hours-finance/me` |
| 98  | Coordinator / Admin | Financial records | `GET /api/extra-hours-finance/records` |
| 99  | Coordinator / Admin | search box (student ID, request ID, transaction ref, deferred-charge ref) | `?q=` |
| 100 | Coordinator / Admin | From / To dates, settlement option, status | `?from=&to=&settlementOption=&status=` |
| 101 | Coordinator / Admin | click a row | `GET /api/extra-hours-finance/records/:id` |
| 102 | Coordinator / Admin | record → reason → Refund to wallet / Cancel deferred charge | `POST /api/extra-hours-finance/records/:id/reverse` `{ reason }` |
| 127 | Coordinator / Admin | Export CSV (uses the current search and filters) | `GET /api/extra-hours-finance/records/export` |

## For Person 8 (payment flow, Req 83–96)

Your branch did not exist yet, so I added `models/ExtraHoursRequest.js` with **only the fields the financial
records read**. Keep those names and add your own fields. Statuses follow Req 95:
`PENDING_APPROVAL, REJECTED, WITHDRAWN, AWAITING_PAYMENT_CHOICE, PAID, DEFERRED, FAILED, CANCELLED, REFUNDED`.

After each settlement event, call one function from `services/extraHoursFinance.js`:

```js
const finance = require('../services/extraHoursFinance');
// Req 91: paid (wallet: pass the wallet transaction id; gateway: the sandbox reference)
await finance.recordPayment({ requestId, method: 'WALLET' | 'GATEWAY', transactionReference, by: studentId });
// Req 93: a failed or cancelled gateway attempt (the student can retry; each attempt is its own record)
await finance.recordPayment({ requestId, method: 'GATEWAY', transactionReference, status: 'FAILED' | 'CANCELLED', failureReason, by });
// Req 92: "add it to my next installment" confirmed
await finance.recordDeferredCharge({ requestId, installment: { label: 'Spring 2027 installment', due_date }, by });
```

These write the financial record only. Updating the request status, setting `extra_hours_active`, and adding the
courses to the schedule (`courses[].schedule_addition = 'PENDING'`) stay in your code.

## What a refund / cancellation does (Req 102)

* Allowed only for a record that is still `PAID` (refund) or `DEFERRED` (cancel the charge), and whose request is
  still `PAID` / `DEFERRED`. Failed/cancelled attempts and records that were already reversed get 409.
* The record is claimed with one conditional update, so a double click or two Coordinators cannot refund twice.
  If the wallet credit then fails, the claim is undone.
* Refund: the amount is credited to the wallet through `walletService.creditWallet` (`related_type: EXTRA_HOURS_REFUND`).
  Deferred charge: removed from the installment; the wallet is not touched.
* Both: the request becomes `REFUNDED` / `CANCELLED`, `extra_hours_active = false`, every `PENDING` schedule addition is
  removed from the student's `advising_schedules` entry and marked `REVOKED`. `APPLIED` (already processed) courses are
  kept and listed so staff can reopen the schedule. The student gets an in-app notification.
* Nothing is deleted: the record keeps `reversal` and `history`, and the receipt still shows the reversal.

**Interpretation:** the sheet says "for an eligible cancelled request" but no Sprint 2 requirement cancels an
approved request, so the Coordinator's refund/cancel action is itself the cancellation and needs a reason.

## For Person 10 (merge)

Shared files touched: `app.js` (one `app.use` line), `frontend/src/App.jsx` (two imports + nav entries for Coordinator,
Admin and Advising Student), `package.json` (`seed:finance`, `test:finance`), `seed/seedAll.js` (runs
`seedFinancialRecords.js` last). Merge after Person 8; if Person 8 also created `ExtraHoursRequest`, keep theirs and
make sure the fields above exist.

## Running it

```
npm run mongo          # separate window; MONGO_URI=...?replicaSet=testset in .env
npm run seed:all       # includes 5 demo requests / 7 financial records
npm run dev            # http://localhost:5050  (password for every seeded user: Password123!)
npm run test:finance   # 14 API tests
```

Demo logins: `coordinator@guc.edu.eg`, `admin@guc.edu.eg`, students `farida.wael@…` (deferred),
`ali.tarek@…` (cancelled then paid), `jana.hesham@…` (failed then paid, processed), `youssef.ehab@…` (wallet),
`omar.khaled@…` (deferred) — all `@student.guc.edu.eg`.
