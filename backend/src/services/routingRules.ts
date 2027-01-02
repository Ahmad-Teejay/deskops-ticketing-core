// Routing rules: ticket dekh kar sahi team chunna.
// Design doc FR-2.07: rules priority order me check hote hain,
// pehla match hone wala rule team aur strategy chunta hai.
// Koi match na ho to ticket unassigned rehta hai (dispatcher dekhega).

export type RoutingField = 'propertyId' | 'category' | 'priority';

export interface RoutingCondition {
  field: RoutingField;
  operator: 'equals';
  value: string;
}

export interface RoutingRule {
  id: string;
  name: string;
  enabled: boolean;
  priority: number; // chhota number = pehle check
  conditions: RoutingCondition[]; // sab conditions match honi chahiye
  teamId: string;
  assignmentStrategy: 'LEAST_LOADED' | 'MANUAL';
  requiredSkills: string[];
}

export interface TicketForRouting {
  propertyId: string;
  category: string | null;
  priority: string | null;
}

export interface RoutingDecision {
  teamId: string | null;
  assignmentStrategy: 'LEAST_LOADED' | 'MANUAL';
  requiredSkills: string[];
  matchedRuleId: string | null;
  reason: string;
}

const ALLOWED_FIELDS: RoutingField[] = ['propertyId', 'category', 'priority'];

function conditionMatches(
  condition: RoutingCondition,
  ticket: TicketForRouting,
): boolean {
  if (!ALLOWED_FIELDS.includes(condition.field)) return false;
  if (condition.operator !== 'equals') return false;
  return ticket[condition.field] === condition.value;
}

export function evaluateRoutingRules(
  rules: RoutingRule[],
  ticket: TicketForRouting,
): RoutingDecision {
  // Sirf enabled rules, priority order me (chhota pehle),
  // barabar priority ho to rule id se order fix.
  const ordered = rules
    .filter((rule) => rule.enabled)
    .sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));

  for (const rule of ordered) {
    const allMatch = rule.conditions.every((condition) =>
      conditionMatches(condition, ticket),
    );
    if (allMatch) {
      return {
        teamId: rule.teamId,
        assignmentStrategy: rule.assignmentStrategy,
        requiredSkills: rule.requiredSkills,
        matchedRuleId: rule.id,
        reason: `Rule "${rule.name}" matched, ticket routed to team ${rule.teamId}.`,
      };
    }
  }

  // Koi rule match nahi hua: ticket unassigned, dispatcher triage karega.
  return {
    teamId: null,
    assignmentStrategy: 'MANUAL',
    requiredSkills: [],
    matchedRuleId: null,
    reason: 'No routing rule matched, ticket left unassigned for dispatcher triage.',
  };
}
