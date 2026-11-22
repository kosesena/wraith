# Tasks: Invoice reminders

A task is done only when `npx wraith gate --req <its ids>` exits 0 (see steering).

- [x] 1. Define the types (`Invoice`, `EmailPlan`, `CallPlan`, `ReminderPlan`) and the `planReminders` signature in `src/planReminders.ts`. _Requirements: 7.1, 7.2, 7.3_
- [x] 2. Add date helpers: parse and validate `YYYY-MM-DD`, UTC day numbers, weekday. Throw on invalid dates. _Requirements: 8.1_
- [x] 3. Reject duplicate invoice ids. _Requirements: 8.2_
- [x] 4. Return an empty plan on Saturday and Sunday. _Requirements: 6.1_
- [x] 5. Ignore `paid` and `disputed` invoices. _Requirements: 4.1, 4.2, 4.3_
- [x] 6. Classify an open invoice against the 7 / 21 / 45 thresholds on weekdays. _Requirements: 1.1, 1.2, 2.1, 2.3, 3.1, 3.3_
- [x] 7. Add the Monday catch-up window (T, T+1, T+2) and make sure weekday triggers do not repeat on Monday. _Requirements: 6.2, 6.3, 6.4_
- [x] 8. Keep 45-day invoices out of emails. _Requirements: 3.2_
- [x] 9. Group email items per client into one email, with the firmest stage. _Requirements: 5.1, 5.2, 5.3_
- [x] 10. Fill cc for second-stage invoices only. _Requirements: 1.3, 2.2_
- [x] 11. Emit calls alongside the same client's email. _Requirements: 5.4, 3.1_
- [x] 12. Sort output and keep input unmodified. _Requirements: 7.4, 7.5_
- [x] 13. Boundary example tests (6/7/8, 20/21/22, 44/45/46, month, year and leap rollover). _Requirements: 1.1, 1.2, 2.1, 2.3, 3.1, 3.3_
- [x] 14. Property tests P1 to P13 with an independent reference. _Requirements: 1.1, 1.2, 1.3, 2.1, 2.2, 2.3, 3.1, 3.2, 3.3, 4.1, 4.2, 4.3, 5.1, 5.2, 5.3, 5.4, 6.1, 6.2, 6.3, 6.4, 7.1, 7.2, 7.3, 7.4, 7.5, 8.1, 8.2_
- [ ] 15. Run `npm test`, `npm run scan`, then `npx wraith gate` over all requirement IDs; strengthen tests for any Haunted verdict. Report the verdict table. _Requirements: all_
