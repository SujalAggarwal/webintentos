import { Intent } from "@/lib/intent/schema";
import { RawPlanStep, SkippedStepInfo } from "@/lib/planner/types";
import { UiStateSnapshot } from "@/lib/store/store-core";

export interface TemplateBuildOutput {
  rawSteps: RawPlanStep[];
  skippedSteps: SkippedStepInfo[];
}

function sameSelection(a: string[], b: string[]): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  const setA = new Set(a.map((x) => x.toUpperCase()));
  return b.every((x) => setA.has(x.toUpperCase()));
}

export function buildTemplatePlan(
  intent: Intent,
  appState: UiStateSnapshot
): TemplateBuildOutput {
  const rawSteps: RawPlanStep[] = [];
  const skippedSteps: SkippedStepInfo[] = [];
  let seq = 1;
  const nextId = () => `step_${seq++}`;

  if (intent.goal === "compare_products") {
    const requestedIds = intent.entities.productIds ?? [];
    const alreadySelected =
      requestedIds.length >= 2
        ? sameSelection(requestedIds, appState.selectedProductIds) ||
          sameSelection(requestedIds, appState.selectedProductSkus ?? [])
        : appState.selectedProductIds.length >= 2;

    let selectStepId: string | null = null;
    if (requestedIds.length > 0 && !alreadySelected) {
      selectStepId = nextId();
      rawSteps.push({
        stepId: selectStepId,
        actionId: "products.select",
        input: { productIds: requestedIds, mode: "replace" },
        dependsOn: [],
      });
    } else if (alreadySelected) {
      skippedSteps.push({
        actionId: "products.select",
        reason: "Target products are already selected in UI state",
      });
    }

    const compareIds =
      requestedIds.length > 0 ? requestedIds : appState.selectedProductIds;
    const compareStepId = nextId();
    rawSteps.push({
      stepId: compareStepId,
      actionId: "products.compare",
      input: { productIds: compareIds },
      dependsOn: selectStepId ? [selectStepId] : [],
    });

    if (appState.currentRoute !== "/compare") {
      rawSteps.push({
        stepId: nextId(),
        actionId: "ui.navigate",
        input: { route: "/compare" },
        dependsOn: [compareStepId],
      });
    } else {
      skippedSteps.push({
        actionId: "ui.navigate",
        reason: "Already on /compare",
      });
    }

    return { rawSteps, skippedSteps };
  }

  if (intent.goal === "diagnose_payment") {
    const rawCode = intent.entities.paymentId ?? appState.inspectedPaymentCode ?? "";
    const paymentId = rawCode ? rawCode.replace(/^#/, "").toUpperCase() : "";
    const detailRoute = paymentId ? `/payments/${paymentId}` : "/payments";

    const onPaymentsList = appState.currentRoute === "/payments";
    const onTargetDetail = Boolean(paymentId && appState.currentRoute === detailRoute);

    let navListStepId: string | null = null;
    if (!onPaymentsList && !onTargetDetail) {
      navListStepId = nextId();
      rawSteps.push({
        stepId: navListStepId,
        actionId: "ui.navigate",
        input: { route: "/payments" },
        dependsOn: [],
      });
    } else {
      skippedSteps.push({
        actionId: "ui.navigate",
        reason: onTargetDetail
          ? `Already on ${detailRoute}`
          : "Already on /payments",
      });
    }

    let searchStepId: string | null = null;
    if (!onTargetDetail) {
      searchStepId = nextId();
      rawSteps.push({
        stepId: searchStepId,
        actionId: "payments.search",
        input: {
          status: "failed",
          ...(paymentId ? { search: paymentId } : {}),
          applyToUi: true,
        },
        dependsOn: navListStepId ? [navListStepId] : [],
      });
    } else {
      skippedSteps.push({
        actionId: "payments.search",
        reason: `Already viewing ${detailRoute}`,
      });
    }

    const detailsDeps = searchStepId
      ? [searchStepId]
      : navListStepId
        ? [navListStepId]
        : [];
    const detailsStepId = nextId();
    rawSteps.push({
      stepId: detailsStepId,
      actionId: "payments.getDetails",
      input: { paymentId },
      dependsOn: detailsDeps,
    });

    const diagStepId = nextId();
    rawSteps.push({
      stepId: diagStepId,
      actionId: "payments.getFailureReason",
      input: { paymentId },
      dependsOn: [detailsStepId],
    });

    if (paymentId && !onTargetDetail) {
      rawSteps.push({
        stepId: nextId(),
        actionId: "ui.navigate",
        input: { route: detailRoute },
        dependsOn: [diagStepId],
      });
    } else if (onTargetDetail) {
      skippedSteps.push({
        actionId: "ui.navigate",
        reason: `Already on ${detailRoute}`,
      });
    }

    if (intent.entities.retryRequested) {
      rawSteps.push({
        stepId: nextId(),
        actionId: "payments.retry",
        input: { paymentId, currentStatus: "failed" },
        dependsOn: [diagStepId],
      });
    }

    return { rawSteps, skippedSteps };
  }

  if (intent.goal === "build_report") {
    let navStepId: string | null = null;
    if (appState.currentRoute !== "/reports") {
      navStepId = nextId();
      rawSteps.push({
        stepId: navStepId,
        actionId: "ui.navigate",
        input: { route: "/reports" },
        dependsOn: [],
      });
    } else {
      skippedSteps.push({
        actionId: "ui.navigate",
        reason: "Already on /reports",
      });
    }

    const reportType = intent.entities.reportType ?? "revenue_summary";
    const buildStepId = nextId();
    rawSteps.push({
      stepId: buildStepId,
      actionId: "reports.build",
      input: {
        type: reportType,
        ...(intent.entities.dateRange ? { preset: intent.entities.dateRange } : {}),
        ...(intent.entities.dateRangeStart ? { dateRangeStart: intent.entities.dateRangeStart } : {}),
        ...(intent.entities.dateRangeEnd ? { dateRangeEnd: intent.entities.dateRangeEnd } : {}),
        ...(intent.entities.region ? { region: intent.entities.region } : {}),
        ...(intent.entities.category ? { category: intent.entities.category } : {}),
      },
      dependsOn: navStepId ? [navStepId] : [],
    });

    const exportFormat = intent.entities.exportFormat ?? "csv";
    rawSteps.push({
      stepId: nextId(),
      actionId: "reports.export",
      input: {
        format: exportFormat,
        reportType,
        containsPii: reportType === "payment_failures",
      },
      dependsOn: [buildStepId],
    });

    return { rawSteps, skippedSteps };
  }

  return { rawSteps: [], skippedSteps: [] };
}
