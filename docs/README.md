# DeskOps API summary

## Merge tickets

`POST /api/v1/tickets/:id/merge` merges the ticket in `:id` into the ticket
identified by the `originalId` in the request body.

```json
{
  "originalId": "ticket-uuid"
}
```

Only authenticated `ADMIN` and `DISPATCHER` users may merge tickets. An
optional `Idempotency-Key` header makes successful retries safe.

Successful merges close the duplicate, move its comments and watchers to the
original, preserve blocking status, and write audit events in the same
transaction.

Possible errors include `NOT_FOUND`, `FORBIDDEN`, `CANNOT_MERGE_SELF`,
`ALREADY_MERGED`, and `IDEMPOTENCY_KEY_REUSED`.
