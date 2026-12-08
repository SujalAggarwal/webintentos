import { NextRequest, NextResponse } from "next/server";
import { IntentSchema } from "@/lib/intent/schema";
import { planWorkflow } from "@/lib/planner/planner";
import {
  defaultPaymentFilters,
  defaultProductFilters,
  defaultReportDraft,
  UiStateSnapshot,
} from "@/lib/store/store-core";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    intent?: unknown;
    appState?: Partial<UiStateSnapshot>;
  };

  const parsedIntent = IntentSchema.safeParse(body.intent);
  if (!parsedIntent.success) {
    return NextResponse.json(
      { error: "Valid Intent object is required", issues: parsedIntent.error.issues },
      { status: 400 }
    );
  }

  const state: UiStateSnapshot = {
    role: body.appState?.role ?? "analyst",
    currentRoute: body.appState?.currentRoute ?? "/",
    productFilters: body.appState?.productFilters ?? { ...defaultProductFilters },
    selectedProductIds: body.appState?.selectedProductIds ?? [],
    paymentFilters: body.appState?.paymentFilters ?? { ...defaultPaymentFilters },
    inspectedPaymentCode: body.appState?.inspectedPaymentCode ?? null,
    activeReportId: body.appState?.activeReportId ?? null,
    reportDraft: body.appState?.reportDraft ?? { ...defaultReportDraft },
  };

  const plan = await planWorkflow(parsedIntent.data, state);
  return NextResponse.json(plan);
}
