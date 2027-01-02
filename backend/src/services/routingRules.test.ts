import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { evaluateRoutingRules, type RoutingRule } from './routingRules';

const rules: RoutingRule[] = [
  {
    id: 'urgent-equipment',
    name: 'Urgent conference venue equipment',
    enabled: true,
    priority: 10,
    conditions: [
      { field: 'propertyId', operator: 'equals', value: 'conference-venue' },
      { field: 'category', operator: 'equals', value: 'EQUIPMENT' },
      { field: 'priority', operator: 'equals', value: 'HIGH' },
    ],
    teamId: 'venue-maintenance',
    assignmentStrategy: 'LEAST_LOADED',
    requiredSkills: ['AV_EQUIPMENT'],
  },
  {
    id: 'plumbing-default',
    name: 'All plumbing tickets',
    enabled: true,
    priority: 20,
    conditions: [{ field: 'category', operator: 'equals', value: 'PLUMBING' }],
    teamId: 'plumbing-team',
    assignmentStrategy: 'LEAST_LOADED',
    requiredSkills: ['PLUMBING'],
  },
];

describe('routing rules', () => {
  it('routes a matching ticket to the rule team with a reason', () => {
    const decision = evaluateRoutingRules(rules, {
      propertyId: 'conference-venue',
      category: 'EQUIPMENT',
      priority: 'HIGH',
    });
    assert.equal(decision.teamId, 'venue-maintenance');
    assert.equal(decision.matchedRuleId, 'urgent-equipment');
    assert.match(decision.reason, /venue-maintenance/);
  });

  it('checks rules in priority order and takes the first match', () => {
    const decision = evaluateRoutingRules(rules, {
      propertyId: 'tower-a',
      category: 'PLUMBING',
      priority: 'LOW',
    });
    assert.equal(decision.teamId, 'plumbing-team');
  });

  it('leaves the ticket unassigned when no rule matches', () => {
    const decision = evaluateRoutingRules(rules, {
      propertyId: 'tower-a',
      category: 'CLEANING',
      priority: 'LOW',
    });
    assert.equal(decision.teamId, null);
    assert.equal(decision.assignmentStrategy, 'MANUAL');
    assert.match(decision.reason, /dispatcher/);
  });

  it('ignores disabled rules', () => {
    const disabled = rules.map((rule) => ({ ...rule, enabled: false }));
    const decision = evaluateRoutingRules(disabled, {
      propertyId: 'conference-venue',
      category: 'EQUIPMENT',
      priority: 'HIGH',
    });
    assert.equal(decision.teamId, null);
  });
});
