import { getAction } from "@/lib/actions/registry";
import { Check } from "@/lib/actions/types";
import {
  PlannedStep,
  RawPlanStep,
  StepPlanStatus,
} from "@/lib/planner/types";
import { authorize } from "@/lib/security/authorize";
import { UiStateSnapshot } from "@/lib/store/store-core";
import { DEMO_USERS } from "@/lib/types";

export interface ValidationResult {
  valid: boolean;
  steps: PlannedStep[];
  rejectedHallucinations: string[];
  overallStatus: StepPlanStatus | "empty";
}

/**
 * Projects expected UI state forward during dry-run so downstream steps
 * (like products.compare after products.select, or reports.export after reports.build)
 * accurately evaluate their preconditions.
 */
function projectStateAfterStep(
  state: UiStateSnapshot,
  step: RawPlanStep
): UiStateSnapshot {
  const next: UiStateSnapshot = {
    ...state,
    productFilters: { ...state.productFilters },
    paymentFilters: { ...state.paymentFilters },
    selectedProductIds: [...state.selectedProductIds],
    reportDraft: { ...state.reportDraft },
  };

  if (step.actionId === "ui.navigate" && typeof step.input.route === "string") {
    const r = step.input.route.trim();
    next.currentRoute = r.startsWith("/") ? r : `/${r}`;
  } else if (step.actionId === "products.select" && Array.isArray(step.input.productIds)) {
    const ids = step.input.productIds.map(String);
    if (step.input.mode === "add") {
      next.selectedProductIds = Array.from(new Set([...next.selectedProductIds, ...ids])).slice(0, 5);
    } else if (step.input.mode === "remove") {
      next.selectedProductIds = next.selectedProductIds.filter((id) => !ids.includes(id));
    } else {
      next.selectedProductIds = ids.slice(0, 5);
    }
  } else if (step.actionId === "reports.build") {
    next.activeReportId = next.activeReportId ?? "__projected_report_id__";
  } else if (
    (step.actionId === "payments.getDetails" || step.actionId === "payments.getFailureReason") &&
    typeof step.input.paymentId === "string"
  ) {
    next.inspectedPaymentCode = step.input.paymentId.replace(/^#/, "").toUpperCase();
  }

  return next;
}

export function validateAndDryRunPlan(
  rawSteps: RawPlanStep[],
  initialState: UiStateSnapshot
): ValidationResult {
  const rejectedHallucinations: string[] = [];
  const plannedSteps: PlannedStep[] = [];
  let simulatedState = { ...initialState };
  const stepStatusById = new Map<string, StepPlanStatus>();

  for (const raw of rawSteps) {
    const action = getAction(raw.actionId);
    if (!action) {
      rejectedHallucinations.push(raw.actionId);
      continue;
    }

    // Check dependency statuses first
    const blockedDep = raw.dependsOn.find((depId) => {
      const st = stepStatusById.get(depId);
      return st && st !== "ready";
    });

    // 1. Central authorization pre-check (role + resource-level rules)
    const user = DEMO_USERS[initialState.role] ?? { role: initialState.role };
    const authDecision = authorize(user, action, raw.input ?? {});

    // 2. Schema validation
    const parsed = action.inputSchema.safeParse(raw.input ?? {});

    // 3. Preconditions check
    let checks: Check[] = [];
    if (parsed.success) {
      checks = action.preconditions(simulatedState, parsed.data);
    }
    const failedChecks = checks.filter((c) => !c.passed);

    let status: StepPlanStatus = "ready";
    let statusReason: string | undefined;

    if (!authDecision.allowed) {
      status = "blocked_permission";
      statusReason = authDecision.reason;
    } else if (!parsed.success) {
      status = "needs_input";
      statusReason = parsed.error.issues
        .map((i) => `${i.path.join(".") || "input"}: ${i.message}`)
        .join("; ");
    } else if (failedChecks.length > 0) {
      status = "needs_input";
      statusReason = failedChecks.map((c) => c.message).join("; ");
    } else if (blockedDep) {
      const depStatus = stepStatusById.get(blockedDep)!;
      status = depStatus;
      statusReason = `Blocked by upstream step '${blockedDep}' (${depStatus})`;
    }

    stepStatusById.set(raw.stepId, status);

    plannedSteps.push({
      stepId: raw.stepId,
      actionId: action.id,
      description: action.description,
      input: raw.input,
      dependsOn: raw.dependsOn,
      requiredPermission: action.requiredPermission,
      reversible: Boolean(action.reversible),
      status,
      statusReason,
      checks,
      authorization: authDecision,
    });

    if (status === "ready") {
      simulatedState = projectStateAfterStep(simulatedState, raw);
    }
  }

  let overallStatus: ValidationResult["overallStatus"] = "empty";
  if (plannedSteps.length > 0) {
    if (plannedSteps.some((s) => s.status === "blocked_permission")) {
      overallStatus = "blocked_permission";
    } else if (plannedSteps.some((s) => s.status === "needs_input")) {
      overallStatus = "needs_input";
    } else {
      overallStatus = "ready";
    }
  }

  return {
    valid: rejectedHallucinations.length === 0,
    steps: plannedSteps,
    rejectedHallucinations,
    overallStatus,
  };
}
