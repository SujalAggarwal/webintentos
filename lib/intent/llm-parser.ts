import { AppContext, Intent, IntentSchema } from "@/lib/intent/schema";

const INTENT_JSON_SCHEMA = {
  type: "OBJECT",
  properties: {
    goal: {
      type: "STRING",
      enum: ["compare_products", "diagnose_payment", "build_report", "unknown"],
    },
    entities: {
      type: "OBJECT",
      properties: {
        productIds: { type: "ARRAY", items: { type: "STRING" } },
        category: { type: "STRING" },
        paymentId: { type: "STRING" },
        dateRange: {
          type: "STRING",
          enum: ["last_month", "this_month", "last_30_days", "last_90_days", "custom"],
        },
        dateRangeStart: { type: "STRING" },
        dateRangeEnd: { type: "STRING" },
        reportType: {
          type: "STRING",
          enum: ["revenue_summary", "payment_failures", "product_performance", "order_volume"],
        },
        exportFormat: { type: "STRING", enum: ["csv", "pdf", "json"] },
        region: { type: "STRING", enum: ["ALL", "NA", "EMEA", "APAC", "LATAM"] },
        metrics: { type: "ARRAY", items: { type: "STRING" } },
        retryRequested: { type: "BOOLEAN" },
      },
    },
    confidence: { type: "NUMBER" },
    missingInfo: { type: "ARRAY", items: { type: "STRING" } },
    reasoning: { type: "STRING" },
  },
  required: ["goal", "entities", "confidence", "missingInfo"],
};

function buildPrompt(text: string, appContext: AppContext): string {
  const contextBlock = {
    currentPage: appContext.currentRoute,
    selectedProductIds: appContext.selectedProductIds,
    inspectedPaymentCode: appContext.inspectedPaymentCode ?? null,
    activeReportId: appContext.activeReportId ?? null,
    userRole: appContext.role,
    sampleCatalogSkus: appContext.knownProducts?.slice(0, 20).map((p) => ({
      id: p.id,
      sku: p.sku,
      name: p.name,
      category: p.category,
    })),
  };

  return [
    "You are the intent interpreter for WebIntentOS, an intent-native business operations app.",
    "Convert the user's goal into the structured Intent JSON.",
    "Rules:",
    "- Use appContext.selectedProductIds when the user refers deictically to 'these', 'them', 'selected', or 'these three'.",
    "- Use appContext.inspectedPaymentCode or /payments/<ID> from currentPage when the user refers to 'this payment' or 'why did it fail'.",
    "- If goal is compare_products and fewer than 2 productIds are resolved, add 'productIds' to missingInfo and set confidence < 0.7.",
    "- If goal is diagnose_payment and no paymentId is resolved, add 'paymentId' to missingInfo and set confidence < 0.7.",
    "- If goal is build_report and dateRange is not specified, add 'dateRange' to missingInfo and set confidence < 0.7.",
    "- If goal is unclear or unrelated, return goal='unknown', confidence < 0.5, and missingInfo=['goal'].",
    "",
    `appContext: ${JSON.stringify(contextBlock)}`,
    `userGoal: ${JSON.stringify(text)}`,
  ].join("\n");
}

export async function parseIntentWithGemini(
  text: string,
  appContext: AppContext,
  apiKey: string,
  fetchFn: typeof fetch = fetch
): Promise<Intent | null> {
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetchFn(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: buildPrompt(text, appContext) }] }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: "application/json",
        responseSchema: INTENT_JSON_SCHEMA,
      },
    }),
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) return null;
  const payload = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) return null;

  const parsedJson = JSON.parse(rawText) as unknown;
  const validated = IntentSchema.safeParse(parsedJson);
  return validated.success ? validated.data : null;
}

export async function parseIntentWithClaude(
  text: string,
  appContext: AppContext,
  apiKey: string,
  fetchFn: typeof fetch = fetch
): Promise<Intent | null> {
  const model = process.env.ANTHROPIC_MODEL || "claude-3-5-haiku-latest";
  const res = await fetchFn("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: 512,
      temperature: 0.1,
      tools: [
        {
          name: "emit_intent",
          description: "Emit the structured Intent object for the user's goal.",
          input_schema: {
            type: "object",
            properties: {
              goal: {
                type: "string",
                enum: ["compare_products", "diagnose_payment", "build_report", "unknown"],
              },
              entities: {
                type: "object",
                properties: {
                  productIds: { type: "array", items: { type: "string" } },
                  category: { type: "string" },
                  paymentId: { type: "string" },
                  dateRange: {
                    type: "string",
                    enum: ["last_month", "this_month", "last_30_days", "last_90_days", "custom"],
                  },
                  dateRangeStart: { type: "string" },
                  dateRangeEnd: { type: "string" },
                  reportType: {
                    type: "string",
                    enum: [
                      "revenue_summary",
                      "payment_failures",
                      "product_performance",
                      "order_volume",
                    ],
                  },
                  exportFormat: { type: "string", enum: ["csv", "pdf", "json"] },
                  region: { type: "string", enum: ["ALL", "NA", "EMEA", "APAC", "LATAM"] },
                  metrics: { type: "array", items: { type: "string" } },
                  retryRequested: { type: "boolean" },
                },
              },
              confidence: { type: "number" },
              missingInfo: { type: "array", items: { type: "string" } },
              reasoning: { type: "string" },
            },
            required: ["goal", "entities", "confidence", "missingInfo"],
          },
        },
      ],
      tool_choice: { type: "tool", name: "emit_intent" },
      messages: [{ role: "user", content: buildPrompt(text, appContext) }],
    }),
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) return null;
  const payload = (await res.json()) as {
    content?: Array<{ type?: string; name?: string; input?: unknown }>;
  };
  const toolUse = payload.content?.find((c) => c.type === "tool_use" && c.name === "emit_intent");
  if (!toolUse?.input) return null;

  const validated = IntentSchema.safeParse(toolUse.input);
  return validated.success ? validated.data : null;
}
