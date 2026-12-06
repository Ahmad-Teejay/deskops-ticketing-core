# ADR 005: Merge as an audited special action

- Status: Accepted
- Date: 2026-12-03

## Context

Merging a duplicate ticket changes ownership of comments and watchers, closes
the duplicate, and may propagate its blocking flag. It is not a normal
status transition and must not be added to the ticket transition map.

## Decision

Implement merge as a dedicated service operation and API endpoint. The service
locks both tenant-scoped ticket rows in sorted ID order and performs the ticket,
comment, watcher, and audit-event changes in one database transaction.

Only `ADMIN` and `DISPATCHER` roles may merge tickets. A successful merge
closes the duplicate, points `mergedIntoId` at the original, and appends a
`MERGED_INTO` event. If blocking status is inherited, the service also appends
a `BLOCKING_FLAG_CHANGED` event with the payload reason `merge`.

The optional `Idempotency-Key` header is persisted per organisation and actor.
Repeating a successful request with the same key and ticket pair replays the
successful result; reusing the key for a different pair returns
`IDEMPOTENCY_KEY_REUSED`.

## Consequences

- A merged duplicate cannot be reopened.
- Comments and watchers remain available on the original ticket.
- Every merge and blocking-flag change is auditable.
- A failed database operation rolls back all merge changes.
