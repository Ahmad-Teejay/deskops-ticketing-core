# DeskOps Phase 2 Design Document Addendum (Draft)

**Status:** Draft for mentor review  
**Project:** DeskOps - Phase 2: SLA Engine and Routing  
**Based on:** DeskOps Phase 1 Technical Design Document, version 1.0  
**Date:** 9 Dec 2026

> Add these sections to the team's existing technical design document after mentor review. This is a proposal, not an approved implementation contract. Confirm the assumptions at the end with the mentor.

## 15. SLA model

### 15.1 Business-hour counting

1. First-response and resolution targets count only minutes inside the property's configured working schedule, using the property's IANA time zone and holiday calendar.
2. Time outside scheduled business hours, including weekends and configured holidays, does not count toward either target.
3. The SLA clock pauses while a ticket is `ON_HOLD`; it resumes from the remaining business time when the ticket leaves `ON_HOLD`, and the system recalculates its warning and breach deadlines.

### 15.2 Policy and clock data

An SLA policy is selected using the ticket's organisation, property, category, and priority. The initial policy fields are:

| Field | Meaning |
| --- | --- |
| `organisationId` | Tenant that owns the policy |
| `propertyId` | Property to which the policy applies |
| `category` | Ticket category; support an explicit default policy |
| `priority` | Ticket priority |
| `firstResponseTargetMinutes` | Business minutes allowed until the first staff public response |
| `resolutionTargetMinutes` | Business minutes allowed until the ticket is resolved |
| `calendarId` | Working schedule, time zone, and holiday calendar to use |
| `active` | Whether this policy can be selected for new or recalculated tickets |

Each ticket's SLA clock records its policy, target deadlines, accumulated business minutes, pause start (if on hold), and a monotonically increasing `scheduleVersion`. A qualifying first response is the first staff-authored public comment; an internal note does not count. The resolution clock stops on `RESOLVED`; reopening starts a new resolution cycle while preserving the previous cycle in audit history.

Holiday records are scoped to an organisation and property and store the holiday date and name. The `(organisationId, propertyId, date)` combination is unique, so rerunning the sample seed updates the existing `SAMPLE` entries instead of creating duplicates.

### 15.3 Warning and breach thresholds

For each active clock, schedule a warning when 75% of its target business minutes have elapsed and a breach escalation when 100% have elapsed. The business-hours calendar determines the corresponding real timestamps. When a clock pauses, resumes, changes policy, receives a qualifying response, resolves, or reopens, cancel or replace its pending jobs and increment `scheduleVersion`. Before acting, a worker must reload the ticket and clock, confirm the tenant, current status, policy and version, and confirm the threshold is still due; stale jobs exit without sending an alert.

## 16. Delayed job list

Jobs are stored in BullMQ backed by Redis. Queue payloads contain identifiers and a schedule version, not a trusted snapshot of ticket state. Workers retry transient failures with backoff; exhausted jobs go to the dead-letter queue for admin review and replay.

| Job | Trigger time | Checks before acting |
| --- | --- | --- |
| `sla.first_response.warning` | 75% of first-response target in business time | Ticket and clock still exist in the same organisation; no qualifying staff public response; ticket is not terminal or on hold; schedule version matches; warning not already recorded. |
| `sla.first_response.breach` | 100% of first-response target in business time | Same checks as warning; target is actually due according to the current calendar; breach not already recorded. |
| `sla.resolution.warning` | 75% of resolution target in business time | Ticket and clock still exist in the same organisation; ticket is not resolved/closed or on hold; schedule version matches; warning not already recorded. |
| `sla.resolution.breach` | 100% of resolution target in business time | Same checks as resolution warning; target is actually due according to the current calendar; breach not already recorded. |
| `sla.recalculate` | Enqueued after a ticket, policy, calendar, or hold-state change | Reload current values, recalculate deadlines, increment/confirm schedule version, cancel obsolete delayed jobs, and enqueue the new warning and breach jobs if their clocks remain active. |

Warnings and breaches are persisted as idempotent SLA events before notification is sent. A unique key such as `(organisationId, ticketId, clockType, cycle, threshold)` prevents duplicate events when a worker retries. Notification delivery can be retried independently without creating a second breach event.

## 17. Routing rule JSON (proposal)

Rules are organisation-scoped, validated against a versioned schema, and evaluated by ascending `priority` (lower number first). The first enabled rule whose conditions all match selects the team and assignment strategy. If no rule matches, leave the ticket unassigned for dispatcher triage. The rule evaluator only selects a team and strategy; technician selection and load checks happen in the assignment service.

```json
{
  "schemaVersion": 1,
  "rules": [
    {
      "id": "conference-projector-urgent",
      "name": "Urgent conference venue equipment",
      "enabled": true,
      "priority": 10,
      "when": {
        "all": [
          { "field": "propertyId", "operator": "equals", "value": "conference-venue" },
          { "field": "category", "operator": "equals", "value": "EQUIPMENT" },
          { "field": "priority", "operator": "equals", "value": "HIGH" }
        ]
      },
      "then": {
        "teamId": "venue-maintenance",
        "assignmentStrategy": "LEAST_LOADED",
        "requiredSkills": ["AV_EQUIPMENT"],
        "setPriority": "HIGH"
      }
    }
  ],
  "default": {
    "teamId": null,
    "assignmentStrategy": "MANUAL"
  }
}
```

### Routing evaluation safeguards

- Only allowlisted fields and operators can be used; arbitrary code or database queries are never evaluated.
- Validate rule JSON when an administrator saves it and validate again before evaluation.
- Scope rules and referenced teams to the ticket's organisation.
- Evaluate enabled rules deterministically by priority, then rule ID as a stable tie-breaker; stop at the first match.
- Record the matched rule ID, rule version, and chosen strategy in the ticket event/audit history.
- If no eligible technician has the required skills, leave the ticket queued for dispatcher attention and record the reason.

## 18. Questions for mentor approval

1. Should property schedules and holidays be editable per property, and what default weekly schedule should sample data use?
2. Does a first response mean a staff-authored public comment, or should another action count?
3. When a resolved ticket is reopened, should the resolution SLA use a fresh target cycle (proposed) or continue the original clock?
4. Should a holiday calendar change recalculate already-open tickets (proposed: yes)?
5. Confirm whether the team's client-specific rule is the hotel group's blocking-ticket requirement from Phase 1, and whether Phase 2 adds a separate client rule.

## References

- **Source document:** DeskOps Phase 2 Requirements — SLA and Routing Addendum (sections 15-18)
- **Prepared by:** Agwanyang Daniel Victor
- **Programme:** LogicVeda Web Development Internship, Batch 1.1
- **Status:** Drafted for mentor confirmation; numbering is proposed

### Functional requirements

| ID | Requirement | Responsible module |
| --- | --- | --- |
| FR-2.01 | Count SLA targets only in working minutes based on the ticket property's schedule, IANA time zone, and holiday calendar. | SLA engine |
| FR-2.02 | Pause the SLA clock while a ticket is `ON_HOLD`; resume it with the remaining working time and recalculate warning and breach deadlines. | SLA engine |
| FR-2.03 | Select an SLA policy using the ticket's organisation, property, category, and priority. An explicit default policy must be available when no specific policy matches. | SLA engine |
| FR-2.04 | Count the first staff-authored public comment as the first response. Internal notes must not satisfy this clock. | SLA engine |
| FR-2.05 | Stop the resolution clock when a ticket reaches `RESOLVED`. Reopening must start a new resolution cycle and preserve the previous cycle in audit history. | SLA engine, audit history |
| FR-2.06 | Set a warning at 75% and a breach at 100% of each active clock's target. Replace pending jobs whenever the clock changes. | Job queue and workers |
| FR-2.07 | Evaluate routing rules from JSON and select the team and assignment strategy using the first matching rule. When no rule matches, leave the ticket unassigned for dispatcher triage. | Routing rule engine |
| FR-2.08 | Select a technician by required skills and workload. If no technician is eligible, leave the ticket for dispatcher triage and record the reason. | Assignment service |

### Non-functional requirements

| ID | Requirement | Responsible module |
| --- | --- | --- |
| NFR-01 | Scope policies, routing rules, teams, and jobs to the ticket's organisation. | All modules |
| NFR-02 | Reload the ticket and SLA clock before each worker action. Workers must verify the organisation, ticket status, policy, and schedule version. | Job queue and workers |
| NFR-03 | Exit stale jobs without sending an alert. | Job queue and workers |
| NFR-04 | Store only identifiers and a schedule version in queue payloads; do not copy ticket data into queue jobs. | Job queue and workers |
| NFR-05 | Retry transient job failures with exponential or otherwise bounded backoff. | Job queue and workers |
| NFR-06 | Move jobs that exhaust all retries to a dead-letter queue for administrator review and replay. | Job queue and workers |
| NFR-07 | Persist warnings and breaches as unique SLA events so retries cannot create duplicate events. | SLA events |
| NFR-08 | Retry notification delivery separately and ensure delivery retries never create additional breach events. | SLA events |
| NFR-09 | Use a versioned routing-rule schema and validate rules both when saved and immediately before use. | Routing rule engine |
| NFR-10 | Restrict routing rules to allowlisted fields and operators. Rules must not execute arbitrary code or run database queries. | Routing rule engine |
| NFR-11 | Evaluate routing rules in priority order and then by rule ID. Record the matched rule, its version, and the assignment strategy in audit history. | Routing rule engine, audit history |

### Acceptance criteria

| ID | Criterion |
| --- | --- |
| AC-2.1 | Nights, weekends, and holidays do not count toward an SLA target. |
| AC-2.2 | Setting a ticket to `ON_HOLD` pauses its clock; resuming recalculates warning and breach deadlines using the remaining working time. |
| AC-2.3 | A staff public comment stops the first-response clock, while an internal note does not. |
| AC-2.4 | A warning fires once at 75% and a breach once at 100%, including across worker retries. |
| AC-2.5 | The first matching routing rule assigns the ticket to its selected team. With no match or no eligible technician, the ticket remains unassigned for dispatcher review and records the reason. |

---

### Existing design references

- DeskOps Phase 2 Requirements Document, sections 3, 4.1 (FR-2.01 through FR-2.06), 7, and 11.
- DeskOps Phase 1 Technical Design Document, sections 6 through 8.