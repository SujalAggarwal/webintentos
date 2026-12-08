"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, GitCompareArrows, RotateCcw, Search, Star } from "lucide-react";
import { useAppStore } from "@/lib/store/app-store";
import { ProductDTO } from "@/lib/types";
import { formatCurrency } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";

export default function ProductsPage() {
  const router = useRouter();
  const productFilters = useAppStore((s) => s.productFilters);
  const setProductFilters = useAppStore((s) => s.setProductFilters);
  const resetProductFilters = useAppStore((s) => s.resetProductFilters);
  const selectedProductIds = useAppStore((s) => s.selectedProductIds);
  const toggleProductSelection = useAppStore((s) => s.toggleProductSelection);
  const clearSelectedProducts = useAppStore((s) => s.clearSelectedProducts);
  const agentChangedKeys = useAppStore((s) => s.agentChangedKeys);
  const filtersHighlighted = agentChangedKeys.includes("productFilters");
  const selectionHighlighted = agentChangedKeys.includes("selectedProductIds");

  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);

  const queryParams = new URLSearchParams();
  if (productFilters.search) queryParams.set("search", productFilters.search);
  if (productFilters.category !== "all") queryParams.set("category", productFilters.category);
  if (productFilters.status !== "all") queryParams.set("status", productFilters.status);
  if (productFilters.tier !== "all") queryParams.set("tier", productFilters.tier);
  if (productFilters.sortBy) queryParams.set("sortBy", productFilters.sortBy);
  const queryKey = queryParams.toString();
  const loading = loadedKey !== queryKey;

  useEffect(() => {
    let active = true;
    fetch(`/api/products?${queryKey}`)
      .then((res) => res.json())
      .then((data: { products: ProductDTO[]; categories: string[] }) => {
        if (active) {
          setProducts(data.products ?? []);
          setCategories(data.categories ?? []);
          setLoadedKey(queryKey);
        }
      })
      .catch(() => {
        if (active) setLoadedKey(queryKey);
      });

    return () => {
      active = false;
    };
  }, [queryKey]);

  const statusBadge = (status: string) => {
    if (status === "active") return <Badge variant="success">Active</Badge>;
    if (status === "low_stock") return <Badge variant="warning">Low Stock</Badge>;
    return <Badge variant="secondary">Discontinued</Badge>;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Product Catalog</h1>
          <p className="text-sm text-slate-500 mt-1">
            Filter hardware, cloud, security, and analytics SKUs. Select 2 to 5 products to compare side-by-side.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {selectedProductIds.length > 0 && (
            <Button variant="ghost" size="sm" onClick={clearSelectedProducts}>
              Clear ({selectedProductIds.length})
            </Button>
          )}
          <Button
            size="sm"
            disabled={selectedProductIds.length < 2}
            onClick={() => router.push("/compare")}
          >
            <GitCompareArrows className="h-4 w-4" />
            Compare Selected ({selectedProductIds.length})
          </Button>
        </div>
      </div>

      {/* Filters Bar */}
      <Card
        className={
          filtersHighlighted
            ? "ring-2 ring-indigo-500 bg-indigo-50/30 transition-all"
            : "transition-all"
        }
      >
        <CardContent className="pt-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="lg:col-span-2 relative">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
              <Input
                placeholder="Search SKU, name, description..."
                value={productFilters.search}
                onChange={(e) => setProductFilters({ search: e.target.value })}
                className="pl-9"
              />
            </div>

            <Select
              aria-label="Category filter"
              value={productFilters.category}
              onChange={(e) => setProductFilters({ category: e.target.value })}
            >
              <option value="all">All Categories</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </Select>

            <Select
              aria-label="Tier filter"
              value={productFilters.tier}
              onChange={(e) => setProductFilters({ tier: e.target.value })}
            >
              <option value="all">All Tiers</option>
              <option value="starter">Starter</option>
              <option value="standard">Standard</option>
              <option value="enterprise">Enterprise</option>
            </Select>

            <Select
              aria-label="Status filter"
              value={productFilters.status}
              onChange={(e) => setProductFilters({ status: e.target.value })}
            >
              <option value="all">All Statuses</option>
              <option value="active">Active</option>
              <option value="low_stock">Low Stock</option>
              <option value="discontinued">Discontinued</option>
            </Select>

            <div className="flex gap-2">
              <Select
                aria-label="Sort products"
                value={productFilters.sortBy}
                onChange={(e) =>
                  setProductFilters({
                    sortBy: e.target.value as typeof productFilters.sortBy,
                  })
                }
              >
                <option value="name">Sort: Name</option>
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
                <option value="rating">Highest Rating</option>
                <option value="stock">Stock Level</option>
              </Select>
              <Button
                variant="outline"
                size="icon"
                title="Reset filters"
                onClick={resetProductFilters}
              >
                <RotateCcw className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Product Table / Grid */}
      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3 pl-5 pr-3 w-10">Pick</th>
                  <th className="py-3 px-3">SKU</th>
                  <th className="py-3 px-3">Product</th>
                  <th className="py-3 px-3">Category</th>
                  <th className="py-3 px-3">Tier</th>
                  <th className="py-3 px-3">Price</th>
                  <th className="py-3 px-3">Rating</th>
                  <th className="py-3 px-3">Stock</th>
                  <th className="py-3 pl-3 pr-5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-slate-400">
                      Loading catalog...
                    </td>
                  </tr>
                ) : products.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-slate-500">
                      No products match the current filters.
                    </td>
                  </tr>
                ) : (
                  products.map((product) => {
                    const selected = selectedProductIds.includes(product.id);
                    return (
                      <tr
                        key={product.id}
                        onClick={() => toggleProductSelection(product.id)}
                        className={`cursor-pointer transition-colors ${
                          selected
                            ? selectionHighlighted
                              ? "bg-indigo-100/70 ring-1 ring-inset ring-indigo-400"
                              : "bg-slate-900/[0.04]"
                            : "hover:bg-slate-50"
                        }`}
                      >
                        <td className="py-3.5 pl-5 pr-3">
                          <button
                            type="button"
                            aria-label={`Select ${product.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleProductSelection(product.id);
                            }}
                            className={`h-5 w-5 rounded border flex items-center justify-center transition-colors ${
                              selected
                                ? "bg-slate-900 border-slate-900 text-white"
                                : "border-slate-300 bg-white"
                            }`}
                          >
                            {selected && <Check className="h-3.5 w-3.5" />}
                          </button>
                        </td>
                        <td className="py-3.5 px-3 font-mono text-xs text-slate-500 whitespace-nowrap">
                          {product.sku}
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="font-medium text-slate-900">{product.name}</div>
                          <div className="text-xs text-slate-500 line-clamp-1 max-w-md">
                            {product.description}
                          </div>
                        </td>
                        <td className="py-3.5 px-3">
                          <Badge variant="outline">{product.category}</Badge>
                        </td>
                        <td className="py-3.5 px-3 capitalize text-slate-700">{product.tier}</td>
                        <td className="py-3.5 px-3 font-semibold text-slate-900">
                          {formatCurrency(product.price)}
                        </td>
                        <td className="py-3.5 px-3">
                          <span className="inline-flex items-center gap-1 text-slate-700">
                            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                            {product.rating.toFixed(1)}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-slate-600">{product.stock}</td>
                        <td className="py-3.5 pl-3 pr-5">{statusBadge(product.status)}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
