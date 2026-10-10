# Person 4: Advisor Management & Academic Records

## 📌 Project Overview
This module implements the advisor-student lifecycle and academic record management for the University Scheduling System. It is designed as a plug-and-play module for the main project, adhering to the Unified Database Schema to prevent integration conflicts.

## 🛠️ Technical Stack
- **Backend**: Node.js, Express, MongoDB (Mongoose)
- **Auth**: Role-Based Access Control (RBAC)
- **Frontend**: React (Components provided in `/components`)

## ✅ Requirements Implementation Matrix

| Req # | Feature | Implementation Detail |
| :--- | :--- | :--- |
| **11** | Add Advisor | Finds existing GUC user and promotes them to 'ADVISOR'. Validates `@guc.edu.eg` domain. |
| **12** | Remove Advisor | Removes advisor by GUC email. Updates role to prevent advising access without deleting account. |
| **13** | Notifications | Triggers emails on advisor addition/removal via `notificationService`. |
| **14** | Assign Advisor | Validates that student is 'ADVISING' type. Closes previous assignments (`removed_at`) before assigning new. |
| **15** | View Advisor | Endpoint for students to view their current assigned advisor's name and email. |
| **57** | Academic History | Provides a sorted list of completed/failed courses for a student. |
| **58** | Transcript | Generates a summary of courses and grades for a specific academic year. |
| **60** | Preferences (Save) | Allows students to input preferences. Integrated with `assertBeforeDeadline`. |
| **61** | Preferences (View) | Allows Advisors/Coordinators to view student preferences during scheduling. |

## 📂 Project Structure
- `/models`: Mongoose schemas (using UUID strings for IDs to match P1, P3, P5).
- `/controllers`: Core business logic and validation.
- `/routes`: API endpoints.
- `/services`: Notification and email handling.
- `/components`: React UI for the management screens.

## 🚀 Integration Guide for Person 9
1. **Dependencies**: Run `npm install` to install required packages.
2. **Environment**: Add `MONGO_URI` to the main `.env` file.
3. **Merging**: Import `advisorRoutes` and `academicRoutes` into the main `app.js` using:
   ```javascript
   app.use('/api/advisors', advisorRoutes);
   app.use('/api/academic', academicRoutes);
   ```
4. **Security**: Ensure the `x-user-role` header is passed from the auth middleware to the controllers.
