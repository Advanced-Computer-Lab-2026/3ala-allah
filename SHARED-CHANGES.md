# Two small edits P4 needs in shared files

P4's files are self-contained, but they plug into the project's shared code. Make these two edits in the
project (they are already applied in the full `fix-p4` branch). P4 also needs the project's existing
`middleware/auth.js`, `services/httpError.js`, `services/termRules.js`, `models/User.js`, `models/StudentProfile.js`
(Persons 1, 3, 5), so copy this folder into a project that has them.

## 1. models/User.js — add one field inside the schema, after `account_status`
```js
    // Req 11-12 (Person 4): whether an ADVISOR is currently part of the advising system.
    advising_active: { type: Boolean, default: true },
```

## 2. app.js — three small edits
At the top, next to the other requires:
```js
const { createAdvisorMailer } = require('./services/notificationService');
```
In the `createApp({ ... })` parameter list, after `sendResetEmail = createResetMailer()`:
```js
  sendAdvisorEmail = createAdvisorMailer()
```
After the line `app.locals.auth = { ... };`:
```js
  app.locals.advising = { sendAdvisorEmail }; // Req 13 (Person 4)
```
After `app.use('/api/students', require('./routes/studentRoutes'));`:
```js
  app.use('/api/advisors', require('./routes/advisorRoutes'));
  app.use('/api/academic', require('./routes/academicRoutes'));
```
Then run `npm test`; P4's tests are in `tests/advisors.api.test.js`.
