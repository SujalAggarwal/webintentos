import { z } from "zod";
import { RoleSchema } from "@/lib/types";

export const IntentGoalSchema = z.enum([
  "compare_products",
  "diagnose_payment",
  "build_report",
  "unknown",
]);
export type IntentGoal = z.infer<typeof IntentGoalSchema>;

export const DateRangePresetSchema = z.enum([
  "last_month",
  "this_month",
  "last_30_days",
  "last_90_days",
  "custom",
]);
export type DateRangePreset = z.infer<typeof DateRangePresetSchema>;

export const IntentEntitiesSchema = z.object({
  productIds: z.array(z.string()).optional(),
  category: z.string().optional(),
  paymentId: z.string().optional(),
  dateRange: DateRangePresetSchema.optional(),
  dateRangeStart: z.string().optional(),
  dateRangeEnd: z.string().optional(),
  reportType: z
    .enum(["revenue_summary", "payment_failures", "product_performance", "order_volume"])
    .optional(),
  exportFormat: z.enum(["csv", "pdf", "json"]).optional(),
  region: z.enum(["ALL", "NA", "EMEA", "APAC", "LATAM"]).optional(),
  metrics: z.array(z.string()).optional(),
  retryRequested: z.boolean().optional(),
});
export type IntentEntities = z.infer<typeof IntentEntitiesSchema>;

export const IntentSchema = z.object({
  goal: IntentGoalSchema,
  entities: IntentEntitiesSchema,
  confidence: z.number().min(0).max(1),
  missingInfo: z.array(z.string()),
  reasoning: z.string().optional(),
});
export type Intent = z.infer<typeof IntentSchema>;

export const AppContextSchema = z.object({
  currentRoute: z.string().default("/"),
  selectedProductIds: z.array(z.string()).default([]),
  inspectedPaymentCode: z.string().nullable().optional(),
  activeReportId: z.string().nullable().optional(),
  role: RoleSchema.default("analyst"),
  knownProducts: z
    .array(
      z.object({
        id: z.string(),
        sku: z.string(),
        name: z.string(),
        category: z.string(),
      })
    )
    .optional(),
});
export type AppContext = z.input<typeof AppContextSchema>;

export const QuickReplyOptionSchema = z.object({
  id: z.string(),
  label: stringOrThrow(),
  patchedPrompt: z.string(),
  goal: IntentGoalSchema.optional(),
  patchEntities: IntentEntitiesSchema.optional(),
});

function stringOrThrow() {
  return z.string().min(1);
}

export type QuickReplyOption = z.infer<typeof QuickReplyOptionSchema>;

export const ClarificationRequestSchema = z.object({
  needed: z.boolean(),
  prompt: z.string(),
  missingFields: z.array(z.string()),
  options: z.array(QuickReplyOptionSchema),
});
export type ClarificationRequest = z.infer<typeof ClarificationRequestSchema>;

export interface InterpretResult {
  intent: Intent;
  needsClarification: boolean;
  clarification: ClarificationRequest | null;
  parserUsed: "llm_gemini" | "llm_claude" | "rule_fallback";
}
