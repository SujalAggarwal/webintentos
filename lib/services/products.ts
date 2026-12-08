import { prisma } from "@/lib/prisma";
import { recordAuditLog } from "@/lib/services/audit";
import {
  ActorContext,
  CompareProductsSchema,
  ProductDTO,
  ProductFilter,
  ProductFilterSchema,
  ProductSpecs,
  ServiceResult,
} from "@/lib/types";

function mapProduct(row: {
  id: string;
  sku: string;
  name: string;
  category: string;
  price: number;
  rating: number;
  stock: number;
  status: string;
  tier: string;
  warrantyMonths: number;
  description: string;
  specsJson: string;
  createdAt: Date;
}): ProductDTO {
  let specs: ProductSpecs = {};
  try {
    specs = JSON.parse(row.specsJson) as ProductSpecs;
  } catch {
    specs = {};
  }
  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    category: row.category,
    price: row.price,
    rating: row.rating,
    stock: row.stock,
    status: row.status,
    tier: row.tier,
    warrantyMonths: row.warrantyMonths,
    description: row.description,
    specs,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listProducts(rawFilter: ProductFilter = {}): Promise<{
  products: ProductDTO[];
  categories: string[];
  total: number;
}> {
  const filter = ProductFilterSchema.parse(rawFilter);

  const allCategoriesRows = await prisma.product.findMany({
    select: { category: true },
    distinct: ["category"],
    orderBy: { category: "asc" },
  });
  const categories = allCategoriesRows.map((c) => c.category);

  const orderBy =
    filter.sortBy === "price_asc"
      ? { price: "asc" as const }
      : filter.sortBy === "price_desc"
        ? { price: "desc" as const }
        : filter.sortBy === "rating"
          ? { rating: "desc" as const }
          : filter.sortBy === "stock"
            ? { stock: "desc" as const }
            : { name: "asc" as const };

  const rows = await prisma.product.findMany({
    where: {
      ...(filter.category && filter.category !== "all" ? { category: filter.category } : {}),
      ...(filter.status && filter.status !== "all" ? { status: filter.status } : {}),
      ...(filter.tier && filter.tier !== "all" ? { tier: filter.tier } : {}),
      ...(filter.minPrice !== undefined || filter.maxPrice !== undefined
        ? {
            price: {
              ...(filter.minPrice !== undefined ? { gte: filter.minPrice } : {}),
              ...(filter.maxPrice !== undefined ? { lte: filter.maxPrice } : {}),
            },
          }
        : {}),
      ...(filter.search
        ? {
            OR: [
              { name: { contains: filter.search } },
              { sku: { contains: filter.search } },
              { description: { contains: filter.search } },
              { category: { contains: filter.search } },
            ],
          }
        : {}),
    },
    orderBy,
  });

  const products = rows.map(mapProduct);
  return {
    products,
    categories,
    total: products.length,
  };
}

export async function getProduct(idOrSku: string): Promise<ProductDTO | null> {
  const normalized = idOrSku.trim();
  const row = await prisma.product.findFirst({
    where: {
      OR: [{ id: normalized }, { sku: normalized.toUpperCase() }],
    },
  });
  return row ? mapProduct(row) : null;
}

export interface ComparisonMatrix {
  products: ProductDTO[];
  highlights: {
    lowestPriceId: string;
    highestRatingId: string;
    longestWarrantyId: string;
    highestStockId: string;
  };
  specKeys: string[];
}

export async function compareProducts(
  productIds: string[],
  actor?: ActorContext
): Promise<ServiceResult<ComparisonMatrix>> {
  const parsed = CompareProductsSchema.safeParse({ productIds });
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message ?? "Invalid product selection",
    };
  }

  const rows = await prisma.product.findMany({
    where: {
      OR: [
        { id: { in: parsed.data.productIds } },
        { sku: { in: parsed.data.productIds.map((s) => s.toUpperCase()) } },
      ],
    },
  });

  if (rows.length < 2) {
    return {
      ok: false,
      code: "NOT_FOUND",
      error: "At least 2 matching products are required for comparison.",
    };
  }

  // Preserve requested order when possible
  const byKey = new Map<string, (typeof rows)[number]>();
  for (const r of rows) {
    byKey.set(r.id, r);
    byKey.set(r.sku.toUpperCase(), r);
  }
  const ordered: ProductDTO[] = [];
  const seen = new Set<string>();
  for (const key of parsed.data.productIds) {
    const match = byKey.get(key) ?? byKey.get(key.toUpperCase());
    if (match && !seen.has(match.id)) {
      seen.add(match.id);
      ordered.push(mapProduct(match));
    }
  }
  for (const r of rows) {
    if (!seen.has(r.id)) {
      seen.add(r.id);
      ordered.push(mapProduct(r));
    }
  }

  const lowestPrice = ordered.reduce((a, b) => (b.price < a.price ? b : a), ordered[0]);
  const highestRating = ordered.reduce((a, b) => (b.rating > a.rating ? b : a), ordered[0]);
  const longestWarranty = ordered.reduce(
    (a, b) => (b.warrantyMonths > a.warrantyMonths ? b : a),
    ordered[0]
  );
  const highestStock = ordered.reduce((a, b) => (b.stock > a.stock ? b : a), ordered[0]);

  const specKeySet = new Set<string>();
  for (const p of ordered) {
    Object.keys(p.specs).forEach((k) => specKeySet.add(k));
  }

  if (actor) {
    await recordAuditLog({
      actorId: actor.userId,
      actorRole: actor.role,
      source: actor.source,
      action: "product.compare",
      resourceType: "Product",
      resourceId: ordered.map((p) => p.sku).join(","),
      status: "success",
      details: {
        comparedCount: ordered.length,
        skus: ordered.map((p) => p.sku),
      },
    });
  }

  return {
    ok: true,
    data: {
      products: ordered,
      highlights: {
        lowestPriceId: lowestPrice.id,
        highestRatingId: highestRating.id,
        longestWarrantyId: longestWarranty.id,
        highestStockId: highestStock.id,
      },
      specKeys: Array.from(specKeySet),
    },
  };
}
