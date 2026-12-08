import {
  AppContext,
  ClarificationRequest,
  Intent,
  QuickReplyOption,
} from "@/lib/intent/schema";

export function buildClarification(
  intent: Intent,
  appContext: AppContext
): ClarificationRequest | null {
  const needsClarification = intent.confidence < 0.7 || intent.missingInfo.length > 0;
  if (!needsClarification) {
    return null;
  }

  if (intent.goal === "compare_products") {
    const selectedCount = appContext.selectedProductIds?.length ?? 0;
    const categoryHint = intent.entities.category;
    const prompt =
      selectedCount === 1
        ? "You currently have 1 product selected. Pick a comparison set or add at least one more product:"
        : "Which products would you like to compare side-by-side?";

    const options: QuickReplyOption[] = [
      {
        id: "cmp_hw_3",
        label: "Compare 3 Hardware products (PRD-101, PRD-102, PRD-103)",
        patchedPrompt: "Compare PRD-101, PRD-102, and PRD-103",
        goal: "compare_products",
        patchEntities: { productIds: ["PRD-101", "PRD-102", "PRD-103"], category: "Hardware" },
      },
      {
        id: "cmp_cloud_3",
        label: "Compare 3 Cloud products (PRD-106, PRD-108, PRD-109)",
        patchedPrompt: "Compare PRD-106, PRD-108, and PRD-109",
        goal: "compare_products",
        patchEntities: { productIds: ["PRD-106", "PRD-108", "PRD-109"], category: "Cloud" },
      },
      {
        id: "cmp_sec_3",
        label: "Compare 3 Security products (PRD-111, PRD-112, PRD-113)",
        patchedPrompt: "Compare PRD-111, PRD-112, and PRD-113",
        goal: "compare_products",
        patchEntities: { productIds: ["PRD-111", "PRD-112", "PRD-113"], category: "Security" },
      },
    ];

    if (categoryHint === "Analytics") {
      options.unshift({
        id: "cmp_analytics_3",
        label: "Compare 3 Analytics products (PRD-116, PRD-117, PRD-119)",
        patchedPrompt: "Compare PRD-116, PRD-117, and PRD-119",
        goal: "compare_products",
        patchEntities: { productIds: ["PRD-116", "PRD-117", "PRD-119"], category: "Analytics" },
      });
    }

    return {
      needed: true,
      prompt,
      missingFields: intent.missingInfo.length > 0 ? intent.missingInfo : ["productIds"],
      options,
    };
  }

  if (intent.goal === "diagnose_payment") {
    const isRetry = Boolean(intent.entities.retryRequested);
    const verb = isRetry ? "Diagnose & retry" : "Diagnose";
    const promptPrefix = isRetry ? "Diagnose and retry payment" : "Find why payment";
    const promptSuffix = isRetry ? "" : " failed";

    const options: QuickReplyOption[] = [
      {
        id: "pay_1042",
        label: `${verb} #P-1042 (INSUFFICIENT_FUNDS)`,
        patchedPrompt: `${promptPrefix} #P-1042${promptSuffix}`,
        goal: "diagnose_payment",
        patchEntities: { paymentId: "P-1042", ...(isRetry ? { retryRequested: true } : {}) },
      },
      {
        id: "pay_1029",
        label: `${verb} #P-1029 (GATEWAY_TIMEOUT)`,
        patchedPrompt: `${promptPrefix} #P-1029${promptSuffix}`,
        goal: "diagnose_payment",
        patchEntities: { paymentId: "P-1029", ...(isRetry ? { retryRequested: true } : {}) },
      },
      {
        id: "pay_1038",
        label: `${verb} #P-1038 (CARD_EXPIRED)`,
        patchedPrompt: `${promptPrefix} #P-1038${promptSuffix}`,
        goal: "diagnose_payment",
        patchEntities: { paymentId: "P-1038", ...(isRetry ? { retryRequested: true } : {}) },
      },
      {
        id: "pay_1034",
        label: `${verb} #P-1034 (FRAUD_SUSPECTED)`,
        patchedPrompt: `${promptPrefix} #P-1034${promptSuffix}`,
        goal: "diagnose_payment",
        patchEntities: { paymentId: "P-1034", ...(isRetry ? { retryRequested: true } : {}) },
      },
    ];

    return {
      needed: true,
      prompt: isRetry
        ? "Multiple failed payments found. Which payment would you like to diagnose and retry?"
        : "Which payment ID would you like to diagnose?",
      missingFields: intent.missingInfo.length > 0 ? intent.missingInfo : ["paymentId"],
      options,
    };
  }

  if (intent.goal === "build_report") {
    const formatSuffix = intent.entities.exportFormat
      ? ` and export as ${intent.entities.exportFormat.toUpperCase()}`
      : "";
    const options: QuickReplyOption[] = [
      {
        id: "rep_rev_last_month",
        label: "Revenue summary — Last month",
        patchedPrompt: `Prepare a revenue summary report using last month's data${formatSuffix}`,
        goal: "build_report",
        patchEntities: {
          reportType: "revenue_summary",
          dateRange: "last_month",
          exportFormat: intent.entities.exportFormat,
        },
      },
      {
        id: "rep_fail_90",
        label: "Payment failures — Last 90 days",
        patchedPrompt: `Prepare a payment failures report for the last 90 days${formatSuffix}`,
        goal: "build_report",
        patchEntities: {
          reportType: "payment_failures",
          dateRange: "last_90_days",
          exportFormat: intent.entities.exportFormat,
        },
      },
      {
        id: "rep_prod_30",
        label: "Product performance — Last 30 days",
        patchedPrompt: `Prepare a product performance report for the last 30 days${formatSuffix}`,
        goal: "build_report",
        patchEntities: {
          reportType: "product_performance",
          dateRange: "last_30_days",
          exportFormat: intent.entities.exportFormat,
        },
      },
      {
        id: "rep_orders_month",
        label: "Order volume by region — This month",
        patchedPrompt: `Prepare an order volume report for this month${formatSuffix}`,
        goal: "build_report",
        patchEntities: {
          reportType: "order_volume",
          dateRange: "this_month",
          exportFormat: intent.entities.exportFormat,
        },
      },
    ];

    return {
      needed: true,
      prompt: "Choose the report type and timeframe you want to generate:",
      missingFields: intent.missingInfo.length > 0 ? intent.missingInfo : ["dateRange", "reportType"],
      options,
    };
  }

  // unknown goal
  return {
    needed: true,
    prompt: "I wasn't sure which workflow you meant. Pick one of these goals:",
    missingFields: ["goal"],
    options: [
      {
        id: "goal_compare",
        label: "Compare 3 products side-by-side",
        patchedPrompt: "Compare PRD-101, PRD-102, and PRD-103",
        goal: "compare_products",
        patchEntities: { productIds: ["PRD-101", "PRD-102", "PRD-103"] },
      },
      {
        id: "goal_payment",
        label: "Find why payment #P-1042 failed",
        patchedPrompt: "Find why payment #P-1042 failed",
        goal: "diagnose_payment",
        patchEntities: { paymentId: "P-1042" },
      },
      {
        id: "goal_report",
        label: "Prepare a report using last month's data",
        patchedPrompt: "Prepare a report using last month's data",
        goal: "build_report",
        patchEntities: { reportType: "revenue_summary", dateRange: "last_month" },
      },
    ],
  };
}
