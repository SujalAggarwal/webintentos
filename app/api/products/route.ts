import { NextRequest, NextResponse } from "next/server";
import { listProducts } from "@/lib/services/products";

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const minPrice = sp.get("minPrice");
  const maxPrice = sp.get("maxPrice");
  const sortBy = sp.get("sortBy");

  const data = await listProducts({
    search: sp.get("search") ?? undefined,
    category: sp.get("category") ?? undefined,
    status: sp.get("status") ?? undefined,
    tier: sp.get("tier") ?? undefined,
    minPrice: minPrice ? Number(minPrice) : undefined,
    maxPrice: maxPrice ? Number(maxPrice) : undefined,
    sortBy:
      sortBy === "name" ||
      sortBy === "price_asc" ||
      sortBy === "price_desc" ||
      sortBy === "rating" ||
      sortBy === "stock"
        ? sortBy
        : undefined,
  });

  return NextResponse.json(data);
}
