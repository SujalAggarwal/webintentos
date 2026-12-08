import { NextRequest, NextResponse } from "next/server";
import { interpretIntent } from "@/lib/intent/interpreter";
import { AppContext, AppContextSchema } from "@/lib/intent/schema";
import { listProducts } from "@/lib/services/products";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    text?: string;
    appContext?: AppContext;
  };

  if (typeof body.text !== "string") {
    return NextResponse.json({ error: "Field 'text' is required" }, { status: 400 });
  }

  const parsedContext = AppContextSchema.parse(body.appContext ?? {});
  if (!parsedContext.knownProducts || parsedContext.knownProducts.length === 0) {
    const { products } = await listProducts();
    parsedContext.knownProducts = products.map((p) => ({
      id: p.id,
      sku: p.sku,
      name: p.name,
      category: p.category,
    }));
  }

  const result = await interpretIntent(body.text, parsedContext);
  return NextResponse.json(result);
}
