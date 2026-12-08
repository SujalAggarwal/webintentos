import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { interpretIntent } from "../lib/intent/interpreter";
import { AppContext, IntentGoal } from "../lib/intent/schema";

const SAMPLE_PRODUCTS = [
  { id: "p1", sku: "PRD-101", name: "IntentCore Edge Gateway X1", category: "Hardware" },
  { id: "p2", sku: "PRD-102", name: "IntentCore Edge Mini S2", category: "Hardware" },
  { id: "p3", sku: "PRD-103", name: "NeuralSwitch Pro 48P", category: "Hardware" },
  { id: "p6", sku: "PRD-106", name: "CloudMesh Compute Cluster", category: "Cloud" },
];

describe("Phase 3: Intent Interpreter (15+ phrasings, context resolution & clarification)", () => {
  it("maps 18 distinct clear phrasings to the expected goals and entities", async () => {
    const cases: Array<{
      label: string;
      text: string;
      context?: AppContext;
      expectedGoal: IntentGoal;
      assertEntities: (entities: Awaited<ReturnType<typeof interpretIntent>>["intent"]["entities"]) => void;
    }> = [
      // --- compare_products (6 phrasings) ---
      {
        label: "1. Deictic 'Compare these three products' with 3 selected items",
        text: "Compare these three products",
        context: { currentRoute: "/products", selectedProductIds: ["p1", "p2", "p3"], role: "analyst" },
        expectedGoal: "compare_products",
        assertEntities: (e) => assert.deepEqual(e.productIds, ["p1", "p2", "p3"]),
      },
      {
        label: "2. Deictic 'Compare the selected items side by side'",
        text: "Compare the selected items side by side",
        context: { currentRoute: "/products", selectedProductIds: ["p1", "p6"], role: "viewer" },
        expectedGoal: "compare_products",
        assertEntities: (e) => assert.deepEqual(e.productIds, ["p1", "p6"]),
      },
      {
        label: "3. Explicit SKUs 'Compare PRD-101, PRD-102, and PRD-103'",
        text: "Compare PRD-101, PRD-102, and PRD-103",
        expectedGoal: "compare_products",
        assertEntities: (e) => assert.deepEqual(e.productIds, ["PRD-101", "PRD-102", "PRD-103"]),
      },
      {
        label: "4. Versus phrasing 'PRD-101 vs PRD-106'",
        text: "PRD-101 vs PRD-106",
        expectedGoal: "compare_products",
        assertEntities: (e) => assert.deepEqual(e.productIds, ["PRD-101", "PRD-106"]),
      },
      {
        label: "5. Product names 'Difference between IntentCore Edge Gateway X1 and NeuralSwitch Pro 48P'",
        text: "What is the difference between IntentCore Edge Gateway X1 and NeuralSwitch Pro 48P?",
        context: { knownProducts: SAMPLE_PRODUCTS },
        expectedGoal: "compare_products",
        assertEntities: (e) => assert.deepEqual(e.productIds, ["PRD-101", "PRD-103"]),
      },
      {
        label: "6. Mixed 1 explicit SKU + 1 selected item in context",
        text: "Compare PRD-106 with this selected product",
        context: { selectedProductIds: ["PRD-101"] },
        expectedGoal: "compare_products",
        assertEntities: (e) => assert.deepEqual(e.productIds, ["PRD-106", "PRD-101"]),
      },

      // --- diagnose_payment (6 phrasings) ---
      {
        label: "7. Exact prompt 'Find why payment #P-1042 failed'",
        text: "Find why payment #P-1042 failed",
        expectedGoal: "diagnose_payment",
        assertEntities: (e) => assert.equal(e.paymentId, "P-1042"),
      },
      {
        label: "8. Without hash 'Why was P-1038 declined?'",
        text: "Why was P-1038 declined?",
        expectedGoal: "diagnose_payment",
        assertEntities: (e) => assert.equal(e.paymentId, "P-1038"),
      },
      {
        label: "9. Numeric shorthand 'Check payment 1034 failure reason'",
        text: "Check payment 1034 failure reason",
        expectedGoal: "diagnose_payment",
        assertEntities: (e) => assert.equal(e.paymentId, "P-1034"),
      },
      {
        label: "10. Retry request 'Diagnose and retry payment #P-1029'",
        text: "Diagnose and retry payment #P-1029",
        context: { role: "admin" },
        expectedGoal: "diagnose_payment",
        assertEntities: (e) => {
          assert.equal(e.paymentId, "P-1029");
          assert.equal(e.retryRequested, true);
        },
      },
      {
        label: "11. Deictic on /payments/P-1021 page",
        text: "Why did this payment fail?",
        context: { currentRoute: "/payments/P-1021", inspectedPaymentCode: "P-1021" },
        expectedGoal: "diagnose_payment",
        assertEntities: (e) => assert.equal(e.paymentId, "P-1021"),
      },
      {
        label: "12. Gateway check 'Inspect transaction P-1015'",
        text: "Inspect transaction P-1015",
        expectedGoal: "diagnose_payment",
        assertEntities: (e) => assert.equal(e.paymentId, "P-1015"),
      },

      // --- build_report (6 phrasings) ---
      {
        label: "13. Exact prompt 'Prepare a report using last month's data'",
        text: "Prepare a report using last month's data",
        expectedGoal: "build_report",
        assertEntities: (e) => {
          assert.equal(e.dateRange, "last_month");
          assert.equal(e.reportType, "revenue_summary");
        },
      },
      {
        label: "14. Payment failures last 90 days CSV",
        text: "Build a payment failures report for the last 90 days and export as CSV",
        expectedGoal: "build_report",
        assertEntities: (e) => {
          assert.equal(e.reportType, "payment_failures");
          assert.equal(e.dateRange, "last_90_days");
          assert.equal(e.exportFormat, "csv");
        },
      },
      {
        label: "15. Product performance last 30 days PDF",
        text: "Generate product performance report for last 30 days as PDF",
        expectedGoal: "build_report",
        assertEntities: (e) => {
          assert.equal(e.reportType, "product_performance");
          assert.equal(e.dateRange, "last_30_days");
          assert.equal(e.exportFormat, "pdf");
        },
      },
      {
        label: "16. Regional order volume this month",
        text: "Create an order volume report for EMEA this month",
        expectedGoal: "build_report",
        assertEntities: (e) => {
          assert.equal(e.reportType, "order_volume");
          assert.equal(e.dateRange, "this_month");
          assert.equal(e.region, "EMEA");
        },
      },
      {
        label: "17. Custom date range ISO dates",
        text: "Prepare revenue report from 2026-10-01 to 2026-11-15",
        expectedGoal: "build_report",
        assertEntities: (e) => {
          assert.equal(e.reportType, "revenue_summary");
          assert.equal(e.dateRange, "custom");
          assert.equal(e.dateRangeStart, "2026-10-01");
          assert.equal(e.dateRangeEnd, "2026-11-15");
        },
      },
      {
        label: "18. Category-filtered sales summary previous month",
        text: "Summarize Hardware sales for previous month",
        expectedGoal: "build_report",
        assertEntities: (e) => {
          assert.equal(e.reportType, "revenue_summary");
          assert.equal(e.dateRange, "last_month");
          assert.equal(e.category, "Hardware");
        },
      },
    ];

    for (const tc of cases) {
      const res = await interpretIntent(tc.text, tc.context ?? {}, { mode: "rule_only" });
      assert.equal(res.intent.goal, tc.expectedGoal, `Failed goal on: ${tc.label}`);
      assert.ok(res.intent.confidence >= 0.7, `Low confidence on: ${tc.label}`);
      assert.equal(res.intent.missingInfo.length, 0, `Unexpected missingInfo on: ${tc.label}`);
      assert.equal(res.needsClarification, false, `Unexpected clarification on: ${tc.label}`);
      tc.assertEntities(res.intent.entities);
    }
  });

  it("triggers clarification with quick-reply options for ambiguous or incomplete inputs", async () => {
    // 1. Compare without selection
    const cmpAmbiguous = await interpretIntent(
      "Compare these three products",
      { currentRoute: "/products", selectedProductIds: [] },
      { mode: "rule_only" }
    );
    assert.equal(cmpAmbiguous.intent.goal, "compare_products");
    assert.equal(cmpAmbiguous.needsClarification, true);
    assert.ok(cmpAmbiguous.intent.confidence < 0.7);
    assert.ok(cmpAmbiguous.intent.missingInfo.includes("productIds"));
    assert.ok((cmpAmbiguous.clarification?.options.length ?? 0) >= 2);

    // 2. Payment failure without paymentId
    const payAmbiguous = await interpretIntent(
      "Find why the payment failed",
      { currentRoute: "/payments" },
      { mode: "rule_only" }
    );
    assert.equal(payAmbiguous.intent.goal, "diagnose_payment");
    assert.equal(payAmbiguous.needsClarification, true);
    assert.ok(payAmbiguous.intent.missingInfo.includes("paymentId"));
    assert.ok(
      payAmbiguous.clarification?.options.some((o) => o.patchEntities?.paymentId === "P-1042")
    );

    // 3. Report without timeframe
    const repAmbiguous = await interpretIntent(
      "Prepare a report",
      { currentRoute: "/reports" },
      { mode: "rule_only" }
    );
    assert.equal(repAmbiguous.intent.goal, "build_report");
    assert.equal(repAmbiguous.needsClarification, true);
    assert.ok(repAmbiguous.intent.missingInfo.includes("dateRange"));
    assert.ok((repAmbiguous.clarification?.options.length ?? 0) >= 3);

    // 4. Unknown / gibberish input
    const unknown = await interpretIntent("hello what is the weather today", {}, { mode: "rule_only" });
    assert.equal(unknown.intent.goal, "unknown");
    assert.equal(unknown.needsClarification, true);
    assert.ok(unknown.intent.confidence < 0.7);
    assert.equal(unknown.clarification?.options.length, 3);
  });

  it("uses LLM structured output when available and falls back cleanly on network failure", async () => {
    const mockGeminiFetch = (async () => {
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      goal: "compare_products",
                      entities: { productIds: ["p1", "p2", "p3"] },
                      confidence: 0.95,
                      missingInfo: [],
                      reasoning: "Resolved 'these three' from selectedProductIds.",
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const llmRes = await interpretIntent(
      "Compare these three products",
      { selectedProductIds: ["p1", "p2", "p3"], currentRoute: "/products", role: "analyst" },
      { mode: "auto", geminiApiKey: "test-key", fetchFn: mockGeminiFetch }
    );
    assert.equal(llmRes.parserUsed, "llm_gemini");
    assert.equal(llmRes.intent.goal, "compare_products");
    assert.deepEqual(llmRes.intent.entities.productIds, ["p1", "p2", "p3"]);
    assert.equal(llmRes.needsClarification, false);

    // Simulate network failure -> deterministic fallback kicks in seamlessly
    const failingFetch = (async () => {
      throw new Error("Network offline");
    }) as unknown as typeof fetch;

    const fallbackRes = await interpretIntent(
      "Find why payment #P-1042 failed",
      {},
      { mode: "auto", geminiApiKey: "test-key", fetchFn: failingFetch }
    );
    assert.equal(fallbackRes.parserUsed, "rule_fallback");
    assert.equal(fallbackRes.intent.goal, "diagnose_payment");
    assert.equal(fallbackRes.intent.entities.paymentId, "P-1042");
    assert.equal(fallbackRes.needsClarification, false);
  });
});
