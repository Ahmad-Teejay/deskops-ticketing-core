import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  canRoleMergeTickets,
  canRolePerformAction,
  getNextState,
} from './ticketTransitions';

describe('ticket transitions', () => {
  it('returns the next state for an allowed action', () => {
    assert.equal(getNextState('NEW', 'triage'), 'TRIAGED');
  });

  it('returns null for an action that is not allowed from the current state', () => {
    assert.equal(getNextState('NEW', 'close'), null);
  });

  it('allows a dispatcher to triage a ticket', () => {
    assert.equal(canRolePerformAction('DISPATCHER', 'triage'), true);
  });

  it('denies a resident permission to triage a ticket', () => {
    assert.equal(canRolePerformAction('RESIDENT', 'triage'), false);
  });

  it('allows a resident to reopen a ticket', () => {
    assert.equal(canRolePerformAction('RESIDENT', 'reopen'), true);
  });

  it('allows admins only the actions specified by the permission matrix', () => {
    const allowedActions = ['triage', 'assign', 'hold', 'resolve', 'close'];
    const deniedActions = ['unassign', 'start', 'resume', 'reopen'];

    for (const action of allowedActions) {
      assert.equal(canRolePerformAction('ADMIN', action), true);
    }

    for (const action of deniedActions) {
      assert.equal(canRolePerformAction('ADMIN', action), false);
    }
  });

  it('allows only admins and dispatchers to merge tickets', () => {
    assert.equal(canRoleMergeTickets('ADMIN'), true);
    assert.equal(canRoleMergeTickets('DISPATCHER'), true);
    assert.equal(canRoleMergeTickets('TECHNICIAN'), false);
    assert.equal(canRoleMergeTickets('RESIDENT'), false);
  });
});
 
