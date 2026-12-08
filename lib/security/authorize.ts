import { hasPermission } from "@/lib/actions/permissions";
import { ActionDefinition, Permission } from "@/lib/actions/types";
import { DEMO_USERS, Role } from "@/lib/types";

export interface AuthorizableUser {
  id?: string;
  name?: string;
  role: Role;
  department?: string;
}

export type PolicyRuleViolation =
  | "ROLE_PERMISSION"
  | "RESOURCE_PII_POLICY"
  | "FRAUD_OVERRIDE_POLICY"
  | "UNKNOWN_ACTION";

export interface AuthorizationAlternative {
  strategy: "partial_execution" | "omit_pii_fields" | "switch_to_admin";
  description: string;
  ctaLabel: string;
  suggestedPatch?: Record<string, unknown>;
}

export interface AuthorizationDecision {
  allowed: boolean;
  role: Role;
  userName: string;
  actionId: string;
  requiredPermission: Permission;
  reason?: string;
  ruleViolated?: PolicyRuleViolation;
  requiresAdminApproval: boolean;
  alternative?: AuthorizationAlternative;
}

const PII_FIELD_NAMES = new Set([
  "customer",
  "customername",
  "email",
  "customeremail",
  "phone",
  "address",
  "ssn",
  "pii",
]);

function hasPiiFields(input: Record<string, unknown>): boolean {
  if (input.redactPii === true) {
    return false;
  }
  if (input.includePii === true || input.containsPii === true) {
    return true;
  }
  if (input.reportType === "payment_failures") {
    return true;
  }
  if (Array.isArray(input.fields)) {
    return input.fields.some((f) => PII_FIELD_NAMES.has(String(f).toLowerCase()));
  }
  return false;
}

/**
 * Central authorization gate shared by BOTH the workflow planner (dry-run pre-check)
 * and the action/workflow executor (runtime enforcement).
 */
export function authorize(
  user: AuthorizableUser | Role,
  action: Pick<ActionDefinition, "id" | "requiredPermission"> | null | undefined,
  rawInput: unknown = {}
): AuthorizationDecision {
  const role: Role = typeof user === "string" ? user : user.role;
  const userName =
    typeof user === "string"
      ? DEMO_USERS[role]?.name ?? role
      : user.name ?? DEMO_USERS[role]?.name ?? role;

  if (!action) {
    return {
      allowed: false,
      role,
      userName,
      actionId: "unknown",
      requiredPermission: "admin" as unknown as Permission,
      reason: "Action is not registered in the Action Registry.",
      ruleViolated: "UNKNOWN_ACTION",
      requiresAdminApproval: false,
    };
  }

  const input =
    rawInput && typeof rawInput === "object"
      ? (rawInput as Record<string, unknown>)
      : {};

  // 1. Coarse-grained role -> permission check
  if (!hasPermission(role, action.requiredPermission)) {
    return {
      allowed: false,
      role,
      userName,
      actionId: action.id,
      requiredPermission: action.requiredPermission,
      reason: `Role '${role}' lacks permission '${action.requiredPermission}' required for '${action.id}'.`,
      ruleViolated: "ROLE_PERMISSION",
      requiresAdminApproval: true,
      alternative: {
        strategy: "partial_execution",
        description:
          "Permitted steps were executed. Escalate this blocked step to an Admin to complete the workflow.",
        ctaLabel: "Request admin approval",
      },
    };
  }

  // 2. Resource-level rule: Analyst cannot export reports containing PII fields unless redacted or Admin
  if (action.id === "reports.export" && role !== "admin" && hasPiiFields(input)) {
    return {
      allowed: false,
      role,
      userName,
      actionId: action.id,
      requiredPermission: action.requiredPermission,
      reason:
        `Resource policy: Role '${role}' cannot export reports containing PII fields (Customer / Email). ` +
        "Enable PII redaction or request Admin approval.",
      ruleViolated: "RESOURCE_PII_POLICY",
      requiresAdminApproval: true,
      alternative: {
        strategy: "omit_pii_fields",
        description:
          "Export a PII-redacted version (Customer replaced with [REDACTED]) or request Admin approval for full PII export.",
        ctaLabel: "Request admin approval",
        suggestedPatch: { redactPii: true },
      },
    };
  }

  // 3. Resource-level rule: Fraud-flagged payments require explicit Admin override
  if (
    action.id === "payments.retry" &&
    input.failureCode === "FRAUD_SUSPECTED" &&
    role !== "admin"
  ) {
    return {
      allowed: false,
      role,
      userName,
      actionId: action.id,
      requiredPermission: action.requiredPermission,
      reason: "Payments flagged as FRAUD_SUSPECTED require Admin approval to override and retry.",
      ruleViolated: "FRAUD_OVERRIDE_POLICY",
      requiresAdminApproval: true,
      alternative: {
        strategy: "switch_to_admin",
        description: "Switch to Admin or submit an approval request for compliance review.",
        ctaLabel: "Request admin approval",
      },
    };
  }

  return {
    allowed: true,
    role,
    userName,
    actionId: action.id,
    requiredPermission: action.requiredPermission,
    requiresAdminApproval: false,
  };
}
