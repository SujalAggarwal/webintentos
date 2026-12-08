import { NextRequest, NextResponse } from "next/server";
import { getActorFromRequest, serviceResultToResponse } from "@/lib/api-helpers";
import { compareProducts } from "@/lib/services/products";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { productIds?: string[] };
  const actor = getActorFromRequest(req);
  if (!Array.isArray(body.productIds)) {
    return NextResponse.json({ error: "productIds array is required" }, { status: 400 });
  }
  const result = await compareProducts(body.productIds, actor);
  return serviceResultToResponse(result);
}
