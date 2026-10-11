# Schema additions Person 8 needs (tell Person 9 / owners BEFORE merging)

Everything follows `sprint1_unified_schema.txt` (snake_case fields, same collection names).
Only these additions were necessary:

| Collection | Field | Why |
|---|---|---|
| `student_profiles` | `advising_reasons` (array: PROBATION, FAILED_COURSES, UNATTENDED_COURSES, UNDECLARED_MAJOR, TRANSFER) | Req 52 filter "advising reason" (reasons come from Req 59) |
| `student_profiles` | `pending_request_types` (array: SLOT_CHANGE, EXTRA_HOURS, MANDATORY_COURSE_REMOVAL) | Req 52 filter "pending-request type". Empty in Sprint 1; Sprint 2 request features keep it up to date |
| `student_profiles` | `workflow_updated_at` (Date) | Req 50 "last update time" |
| `academic_history` | `sitting` (REGULAR, FIRST_MAKEUP, SECOND_MAKEUP) | Req 55 transcript shows first/second makeup results |
| `academic_history` | status value `IN_PROGRESS` | Req 54 "current courses" |
| `academic_history` | `semester_taken` holds WINTER / SPRING / SUMMER; `academic_year` like `2025-2026` | Req 55 groups by season |
| `course_catalogue` | `prerequisites` (array of course codes) | Req 54 remaining courses show prerequisites (also needed by Person 5, Req 18/19) |
| `course_catalogue` | `faculty` holds `ALL` / `CSEN` / `DMET` | Req 54 decides which courses are "remaining" for a major |

Other conventions to agree on:
* In MongoDB `student_profiles._id` is the SAME ObjectId as `users._id` (the schema's "student_id PK, FK -> users.user_id").
* `credit_hours` in the seed = the "Total Hours" column of the curriculum sheet (the sheet has no separate credit-hour column).
* Grades use the GUC scale (A+ = 0.7 ... D = 4.0, F = 5.0; lower is better). It lives in `backend/src/config/grades.js`.
