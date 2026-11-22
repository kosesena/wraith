# Requirements: Invoice reminders

Each morning the studio gets a list of emails to send and invoices to chase by phone. The system only plans; the customer's mail tool sends.

Terms. *Days overdue* = whole calendar days from an invoice's due date to today (due date itself = 0). *Open invoice* = status `open`. *Catch-up window* = the Saturday and Sunday immediately before a Monday run.

Assumptions (confirm with customer): no reminder history is stored, so a stage fires on its threshold day, or on the Monday after when the threshold day was a Saturday or Sunday. Calls are also held over the weekend. A client with invoices at several stages gets one email at the firmest stage.

### Requirement 1: Friendly first reminder

**User story:** As the studio, I want a friendly nudge once an invoice is a week late.

1.1. WHEN an open invoice is exactly 7 days overdue on a weekday, THE SYSTEM SHALL include it in a first-reminder (friendly) email to the client.
1.2. WHEN an open invoice is 6 or fewer days overdue, or not yet due, THE SYSTEM SHALL NOT include it in any email or call.
1.3. THE SYSTEM SHALL NOT copy the account manager on an email that contains only first-reminder invoices.

### Requirement 2: Firmer second reminder

**User story:** As the studio, I want a firmer message at 21 days with the account manager informed.

2.1. WHEN an open invoice is exactly 21 days overdue on a weekday, THE SYSTEM SHALL include it in a second-reminder (firm) email to the client.
2.2. WHEN an email contains a second-reminder invoice, THE SYSTEM SHALL copy the account manager of that invoice on the email.
2.3. WHEN an open invoice is 8 to 20 days or 22 to 44 days overdue on a weekday and is not within a catch-up (Requirement 6), THE SYSTEM SHALL NOT include it in any email or call.

### Requirement 3: Phone call at 45 days

**User story:** As the studio, I want to stop emailing at 45 days and phone instead.

3.1. WHEN an open invoice is exactly 45 days overdue on a weekday, THE SYSTEM SHALL add a call flag for that invoice.
3.2. WHEN an open invoice is 45 or more days overdue, THE SYSTEM SHALL NOT include it in any email.
3.3. WHEN an open invoice is 45 or more days overdue and is not at its 45-day trigger, THE SYSTEM SHALL NOT add a call flag for it (the call is flagged once).

### Requirement 4: Paid and disputed invoices

**User story:** As the studio, I never want to chase a client who paid or who disputes the invoice.

4.1. IF an invoice has status `paid`, THEN THE SYSTEM SHALL NOT include it in any email or call, at any days overdue.
4.2. IF an invoice has status `disputed`, THEN THE SYSTEM SHALL NOT include it in any email or call, at any days overdue.
4.3. WHEN a client has both a disputed or paid invoice and an eligible open invoice, THE SYSTEM SHALL still remind about the eligible one and SHALL NOT mention the other.

### Requirement 5: One email per client per day

**User story:** As the studio, I want each client to get at most one email a day.

5.1. THE SYSTEM SHALL produce at most one email per client per run.
5.2. WHEN a client has several invoices due a reminder on the same run, THE SYSTEM SHALL combine them in one email listing every such invoice.
5.3. WHEN the combined invoices are at different stages, THE SYSTEM SHALL use the firmest stage for the email and SHALL copy the account manager if any invoice is second-stage.
5.4. WHEN a client has an invoice due a call flag and another due an email, THE SYSTEM SHALL emit the email for the one and the call flag for the other.

### Requirement 6: Weekends

**User story:** As the studio, I want nothing sent on Saturday or Sunday, and Monday to catch up.

6.1. WHEN today is a Saturday or Sunday, THE SYSTEM SHALL return no emails and no calls.
6.2. WHEN today is a Monday and an open invoice reached a threshold (7, 21 or 45 days) on the preceding Saturday or Sunday, THE SYSTEM SHALL treat that invoice as due its stage on that Monday.
6.3. WHEN today is a Monday, THE SYSTEM SHALL treat an invoice that reached a threshold on the preceding Friday or earlier as not due (it was handled on its own day).
6.4. WHEN an invoice reaches a threshold on a weekday, THE SYSTEM SHALL treat it as due only on that day and not on the following Monday.

### Requirement 7: Output for the mail tool

**User story:** As the studio, I want a plain list I can feed to my mail tool.

7.1. THE SYSTEM SHALL return a result with an `emails` list and a `calls` list, both empty when nothing is due.
7.2. THE SYSTEM SHALL give each email: client id, recipient address, stage, cc list, and the ids of its invoices.
7.3. THE SYSTEM SHALL give each call: invoice id, client id and days overdue.
7.4. THE SYSTEM SHALL order emails by client id and calls by invoice id, and invoice ids inside an email in ascending order, so identical input gives identical output.
7.5. THE SYSTEM SHALL NOT modify its input.

### Requirement 8: Invalid input

**User story:** As the studio, I want bad data to be reported instead of silently skipped.

8.1. IF an invoice has a due date or today that is not a valid `YYYY-MM-DD` calendar date, THEN THE SYSTEM SHALL throw an error naming the invoice id (or "today").
8.2. IF two invoices share an id, THEN THE SYSTEM SHALL throw an error naming the id.
