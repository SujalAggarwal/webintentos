import {
  AppContext,
  DateRangePreset,
  Intent,
  IntentEntities,
} from "@/lib/intent/schema";

const SKU_REGEX = /\bPRD-\d{3}\b/gi;
const PAYMENT_CODE_REGEX = /#?\bP-(\d{3,5})\b/i;
const PAYMENT_NUM_REGEX = /\bpayment\s+#?(\d{3,5})\b/i;
const ISO_DATE_REGEX = /\b\d{4}-\d{2}-\d{2}\b/g;

function extractCategory(lower: string): string | undefined {
  if (/\bhardware\b/.test(lower)) return "Hardware";
  if (/\bcloud\b/.test(lower)) return "Cloud";
  if (/\bsecurity\b/.test(lower)) return "Security";
  if (/\banalytics\b/.test(lower)) return "Analytics";
  return undefined;
}

function extractRegion(lower: string): IntentEntities["region"] | undefined {
  if (/\b(na|north america)\b/.test(lower)) return "NA";
  if (/\b(emea|europe)\b/.test(lower)) return "EMEA";
  if (/\b(apac|asia)\b/.test(lower)) return "APAC";
  if (/\b(latam|latin america)\b/.test(lower)) return "LATAM";
  return undefined;
}

function extractDateRange(lower: string, rawText: string): {
  dateRange?: DateRangePreset;
  dateRangeStart?: string;
  dateRangeEnd?: string;
} {
  const isoMatches = rawText.match(ISO_DATE_REGEX);
  if (isoMatches && isoMatches.length >= 2) {
    return {
      dateRange: "custom",
      dateRangeStart: isoMatches[0],
      dateRangeEnd: isoMatches[1],
    };
  }
  if (/\b(last\s+month|previous\s+month|prior\s+month|last\s+month's)\b/.test(lower)) {
    return { dateRange: "last_month" };
  }
  if (/\b(this\s+month|current\s+month|month\s+to\s+date|mtd)\b/.test(lower)) {
    return { dateRange: "this_month" };
  }
  if (/\b(last\s+90\s+days|past\s+90\s+days|90\s+days|last\s+3\s+months|past\s+3\s+months|quarter)\b/.test(lower)) {
    return { dateRange: "last_90_days" };
  }
  if (/\b(last\s+30\s+days|past\s+30\s+days|30\s+days|past\s+month)\b/.test(lower)) {
    return { dateRange: "last_30_days" };
  }
  return {};
}

function extractPaymentId(rawText: string, lower: string, appContext: AppContext): string | undefined {
  const codeMatch = rawText.match(PAYMENT_CODE_REGEX);
  if (codeMatch) {
    return `P-${codeMatch[1]}`;
  }
  const numMatch = rawText.match(PAYMENT_NUM_REGEX);
  if (numMatch) {
    return `P-${numMatch[1]}`;
  }

  // Deictic reference on a payment detail page or after inspecting a payment
  const isDeictic = /\b(this\s+payment|this\s+charge|this\s+transaction|this\s+fail|it\s+fail|current\s+payment)\b/.test(
    lower
  );
  if (isDeictic) {
    if (appContext.inspectedPaymentCode) {
      return appContext.inspectedPaymentCode;
    }
    const routeMatch = appContext.currentRoute?.match(/\/payments\/(P-\d+)/i);
    if (routeMatch) {
      return routeMatch[1].toUpperCase();
    }
  }
  return undefined;
}

function extractReportType(
  lower: string
): IntentEntities["reportType"] | undefined {
  if (/\b(fail|failed|failure|failures|decline|declined|pii)\b/.test(lower)) {
    return "payment_failures";
  }
  if (/\b(product|products|sku|skus|catalog|top\s+selling)\b/.test(lower)) {
    return "product_performance";
  }
  if (/\b(order\s+volume|orders\s+by\s+region|regional|region\s+volume|order\s+count)\b/.test(lower)) {
    return "order_volume";
  }
  if (/\b(revenue|sales|income|financial|earnings|turnover)\b/.test(lower)) {
    return "revenue_summary";
  }
  return undefined;
}

function extractMetrics(lower: string): string[] | undefined {
  const metrics: string[] = [];
  if (/\brevenue|sales\b/.test(lower)) metrics.push("revenue");
  if (/\border|orders|volume\b/.test(lower)) metrics.push("orders");
  if (/\bfail|failure|failures\b/.test(lower)) metrics.push("failures");
  if (/\bunit|units|quantity\b/.test(lower)) metrics.push("units");
  if (/\bavg|average|aov\b/.test(lower)) metrics.push("avgOrderValue");
  return metrics.length > 0 ? metrics : undefined;
}

function extractExportFormat(lower: string): IntentEntities["exportFormat"] | undefined {
  if (/\bcsv\b/.test(lower)) return "csv";
  if (/\bpdf\b/.test(lower)) return "pdf";
  if (/\bjson\b/.test(lower)) return "json";
  return undefined;
}

export function parseIntentWithRules(text: string, appContext: AppContext): Intent {
  const trimmed = text.slice(0, 2000).trim();
  const lower = trimmed.toLowerCase();

  if (!trimmed) {
    return {
      goal: "unknown",
      entities: {},
      confidence: 0,
      missingInfo: ["goal"],
      reasoning: "Empty input",
    };
  }

  // 1. Check explicit payment code or payment diagnosis signals
  const paymentId = extractPaymentId(trimmed, lower, appContext);
  const hasReportKeyword = /\b(report|summar\w*|export|csv|pdf|spreadsheet|breakdown)\b/.test(lower);
  const hasCompareKeyword = /\b(compare|comparison|side[\s-]by[\s-]side|versus|vs\.?|diff(erence)?)\b/.test(
    lower
  );
  const hasPaymentKeyword = /\b(payment|charge|transaction|settlement|declin\w*|fail\w*|retry|refund|gateway|reason)\b/.test(
    lower
  );

  // Payment diagnosis takes priority when a payment ID is present OR payment failure/retry is asked without report keywords
  if (
    (paymentId && !hasReportKeyword) ||
    (hasPaymentKeyword && !hasReportKeyword && !hasCompareKeyword)
  ) {
    const retryRequested = /\b(retry|reprocess|re-run|rerun|charge\s+again)\b/.test(lower)
      ? true
      : undefined;

    if (paymentId) {
      return {
        goal: "diagnose_payment",
        entities: {
          paymentId,
          ...(retryRequested ? { retryRequested } : {}),
        },
        confidence: 0.94,
        missingInfo: [],
        reasoning: `Resolved payment diagnosis for ${paymentId}.`,
      };
    }

    return {
      goal: "diagnose_payment",
      entities: {
        ...(retryRequested ? { retryRequested } : {}),
      },
      confidence: 0.58,
      missingInfo: ["paymentId"],
      reasoning: "Detected payment diagnosis intent, but no payment ID was specified or active in context.",
    };
  }

  // 2. Compare products
  if (hasCompareKeyword) {
    const explicitSkus = Array.from(
      new Set((trimmed.match(SKU_REGEX) ?? []).map((s) => s.toUpperCase()))
    );

    // Also match known product names if supplied in context
    const matchedNames: string[] = [];
    if (appContext.knownProducts) {
      for (const p of appContext.knownProducts) {
        if (lower.includes(p.name.toLowerCase()) && !explicitSkus.includes(p.sku.toUpperCase())) {
          matchedNames.push(p.sku);
        }
      }
    }

    const combinedExplicit = [...explicitSkus, ...matchedNames];
    const category = extractCategory(lower);

    const hasDeicticSelection = /\b(these|them|those|selected|current|picked|checked)\b/.test(lower);
    const contextSelected = appContext.selectedProductIds ?? [];

    let resolvedProductIds: string[] | undefined;
    if (combinedExplicit.length >= 2) {
      resolvedProductIds = combinedExplicit.slice(0, 5);
    } else if (hasDeicticSelection && contextSelected.length >= 2) {
      resolvedProductIds = contextSelected.slice(0, 5);
    } else if (combinedExplicit.length === 1 && contextSelected.length >= 1) {
      const merged = Array.from(new Set([...combinedExplicit, ...contextSelected]));
      if (merged.length >= 2) {
        resolvedProductIds = merged.slice(0, 5);
      }
    }

    if (resolvedProductIds && resolvedProductIds.length >= 2) {
      return {
        goal: "compare_products",
        entities: {
          productIds: resolvedProductIds,
          ...(category ? { category } : {}),
        },
        confidence: hasDeicticSelection ? 0.93 : 0.96,
        missingInfo: [],
        reasoning: `Resolved ${resolvedProductIds.length} products for comparison.`,
      };
    }

    return {
      goal: "compare_products",
      entities: {
        ...(combinedExplicit.length > 0
          ? { productIds: combinedExplicit }
          : contextSelected.length > 0
            ? { productIds: contextSelected }
            : {}),
        ...(category ? { category } : {}),
      },
      confidence: 0.54,
      missingInfo: ["productIds"],
      reasoning: "Compare intent detected, but fewer than 2 products are specified or selected.",
    };
  }

  // 3. Build report
  const hasBuildReportSignal =
    hasReportKeyword ||
    /\b(prepare|generate|build|compile|create)\b.*\b(data|metrics|orders|sales|revenue)\b/.test(
      lower
    );

  if (hasBuildReportSignal) {
    const { dateRange: extractedRange, dateRangeStart, dateRangeEnd } = extractDateRange(
      lower,
      trimmed
    );
    const explicitReportType = extractReportType(lower);
    const exportFormat = extractExportFormat(lower);
    const region = extractRegion(lower);
    const category = extractCategory(lower);
    const metrics = extractMetrics(lower);
    const hasPiiExportSignal = /\bpii\b/.test(lower) && /\bexport\b/.test(lower);
    const dateRange = extractedRange ?? (hasPiiExportSignal ? "last_90_days" : undefined);

    // If user specified a timeframe (e.g. "Prepare a report using last month's data") or PII export,
    // default reportType cleanly to revenue_summary when only timeframe was given.
    if (dateRange) {
      const reportType = explicitReportType ?? "revenue_summary";
      return {
        goal: "build_report",
        entities: {
          reportType,
          dateRange,
          ...(dateRangeStart ? { dateRangeStart } : {}),
          ...(dateRangeEnd ? { dateRangeEnd } : {}),
          ...(exportFormat ? { exportFormat } : hasPiiExportSignal ? { exportFormat: "csv" } : {}),
          ...(region ? { region } : {}),
          ...(category ? { category } : {}),
          ...(metrics ? { metrics } : {}),
        },
        confidence: explicitReportType ? 0.94 : 0.86,
        missingInfo: [],
        reasoning: `Build ${reportType} report for ${dateRange}.`,
      };
    }

    // Report type given without timeframe, or completely generic "prepare a report"
    const missingInfo = explicitReportType ? ["dateRange"] : ["dateRange", "reportType"];
    return {
      goal: "build_report",
      entities: {
        ...(explicitReportType ? { reportType: explicitReportType } : {}),
        ...(exportFormat ? { exportFormat } : {}),
        ...(region ? { region } : {}),
        ...(category ? { category } : {}),
        ...(metrics ? { metrics } : {}),
      },
      confidence: explicitReportType ? 0.62 : 0.52,
      missingInfo,
      reasoning: "Report intent detected, but timeframe/parameters need clarification.",
    };
  }

  // 4. Unknown / ambiguous
  return {
    goal: "unknown",
    entities: {},
    confidence: 0.25,
    missingInfo: ["goal"],
    reasoning: "Could not confidently map input to a supported WebIntentOS workflow.",
  };
}
