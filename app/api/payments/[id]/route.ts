import { NextRequest, NextResponse } from "next/server";
import { getActorFromRequest, serviceResultToResponse } from "@/lib/api-helpers";
import { getPayment, refundPayment, retryPayment } from "@/lib/services/payments";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const logInspect = req.nextUrl.searchParams.get("audit") === "1";
  const actor = logInspect ? getActorFromRequest(req) : undefined;
  const payment = await getPayment(id, actor);
  if (!payment) {
    return NextResponse.json({ error: `Payment ${id} not found` }, { status: 404 });
  }
  return NextResponse.json(payment);
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const body = (await req.json().catch(() => ({}))) as { action?: string };
  const actor = getActorFromRequest(req);

  if (body.action === "retry") {
    const result = await retryPayment(id, actor);
    return serviceResultToResponse(result);
  }
  if (body.action === "refund") {
    const result = await refundPayment(id, actor);
    return serviceResultToResponse(result);
  }

  return NextResponse.json({ error: "Invalid action. Expected 'retry' or 'refund'." }, { status: 400 });
}
