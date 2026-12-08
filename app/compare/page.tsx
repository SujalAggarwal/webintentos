"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Award, CheckCircle2, Plus, Star, Trash2 } from "lucide-react";
import { useAppStore } from "@/lib/store/app-store";
import { ProductDTO } from "@/lib/types";
import type { ComparisonMatrix } from "@/lib/services/products";
import { formatCurrency } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/input";

export default function ComparePage() {
  const role = useAppStore((s) => s.role);
  const selectedProductIds = useAppStore((s) => s.selectedProductIds);
  const setSelectedProductIds = useAppStore((s) => s.setSelectedProductIds);
  const toggleProductSelection = useAppStore((s) => s.toggleProductSelection);
  const agentChangedKeys = useAppStore((s) => s.agentChangedKeys);
  const compareHighlighted =
    agentChangedKeys.includes("selectedProductIds") || agentChangedKeys.includes("navigation");

  const [allProducts, setAllProducts] = useState<ProductDTO[]>([]);
  const [matrix, setMatrix] = useState<ComparisonMatrix | null>(null);
  const [addCandidate, setAddCandidate] = useState("");
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selectionKey =
    selectedProductIds.length >= 2 ? `${role}:${selectedProductIds.join(",")}` : "";
  const loading = Boolean(selectionKey) && loadedKey !== selectionKey;

  useEffect(() => {
    fetch("/api/products")
      .then((res) => res.json())
      .then((data: { products: ProductDTO[] }) => {
        setAllProducts(data.products ?? []);
      });
  }, []);

  useEffect(() => {
    if (!selectionKey) return;

    let active = true;
    fetch("/api/products/compare", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-actor-role": role,
        "x-actor-source": "manual_ui",
      },
      body: JSON.stringify({ productIds: selectedProductIds }),
    })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? "Failed to compare products");
        return json as ComparisonMatrix;
      })
      .then((data) => {
        if (active) {
          setMatrix(data);
          setError(null);
          setLoadedKey(selectionKey);
        }
      })
      .catch((err: Error) => {
        if (active) {
          setError(err.message);
          setLoadedKey(selectionKey);
        }
      });

    return () => {
      active = false;
    };
  }, [selectionKey, selectedProductIds, role]);

  const handleAddProduct = () => {
    if (!addCandidate) return;
    if (!selectedProductIds.includes(addCandidate) && selectedProductIds.length < 5) {
      setSelectedProductIds([...selectedProductIds, addCandidate]);
      setAddCandidate("");
    }
  };

  const loadSampleThree = () => {
    if (allProducts.length >= 3) {
      setSelectedProductIds(allProducts.slice(0, 3).map((p) => p.id));
    }
  };

  const availableToAdd = allProducts.filter((p) => !selectedProductIds.includes(p.id));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
            <Link href="/products" className="hover:text-slate-900 inline-flex items-center gap-1">
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Products
            </Link>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Product Comparison</h1>
          <p className="text-sm text-slate-500 mt-1">
            Side-by-side pricing, SLA, throughput, and specification analysis.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Select
            aria-label="Add product to compare"
            value={addCandidate}
            onChange={(e) => setAddCandidate(e.target.value)}
            className="w-60"
          >
            <option value="">Add product to comparison...</option>
            {availableToAdd.map((p) => (
              <option key={p.id} value={p.id}>
                {p.sku} — {p.name}
              </option>
            ))}
          </Select>
          <Button
            variant="outline"
            size="sm"
            disabled={!addCandidate || selectedProductIds.length >= 5}
            onClick={handleAddProduct}
          >
            <Plus className="h-4 w-4" />
            Add
          </Button>
        </div>
      </div>

      {selectedProductIds.length < 2 ? (
        <Card>
          <CardHeader>
            <CardTitle>Select at least 2 products to compare</CardTitle>
            <CardDescription>
              Pick products from the Product Catalog checkboxes, use the dropdown above, or load a sample trio.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <Link href="/products">
              <Button variant="outline">Go to Product Catalog</Button>
            </Link>
            <Button onClick={loadSampleThree} disabled={allProducts.length < 3}>
              Load 3 Sample Products
            </Button>
          </CardContent>
        </Card>
      ) : loading ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-slate-500">
            Building comparison matrix...
          </CardContent>
        </Card>
      ) : error ? (
        <Card>
          <CardContent className="py-8 text-sm text-rose-600">{error}</CardContent>
        </Card>
      ) : matrix ? (
        <Card
          className={
            compareHighlighted
              ? "ring-2 ring-indigo-500 bg-indigo-50/20 transition-all"
              : "transition-all"
          }
        >
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70">
                  <th className="py-4 px-5 text-left text-xs font-semibold uppercase tracking-wider text-slate-500 w-48">
                    Attribute
                  </th>
                  {matrix.products.map((p) => (
                    <th key={p.id} className="py-4 px-5 text-left min-w-[220px] align-top">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-mono text-xs text-slate-500">{p.sku}</div>
                          <div className="font-semibold text-slate-900 mt-0.5">{p.name}</div>
                        </div>
                        <button
                          type="button"
                          title="Remove from comparison"
                          onClick={() => toggleProductSelection(p.id)}
                          className="text-slate-400 hover:text-rose-600 p-1"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <td className="py-3.5 px-5 font-medium text-slate-600">Category & Tier</td>
                  {matrix.products.map((p) => (
                    <td key={p.id} className="py-3.5 px-5">
                      <div className="flex items-center gap-1.5">
                        <Badge variant="outline">{p.category}</Badge>
                        <Badge variant="secondary" className="capitalize">
                          {p.tier}
                        </Badge>
                      </div>
                    </td>
                  ))}
                </tr>

                <tr>
                  <td className="py-3.5 px-5 font-medium text-slate-600">Unit Price</td>
                  {matrix.products.map((p) => {
                    const isBest = p.id === matrix.highlights.lowestPriceId;
                    return (
                      <td key={p.id} className="py-3.5 px-5">
                        <div className="flex items-center gap-2">
                          <span className="text-base font-bold text-slate-900">
                            {formatCurrency(p.price)}
                          </span>
                          {isBest && (
                            <Badge variant="success" className="gap-1">
                              <Award className="h-3 w-3" /> Best Value
                            </Badge>
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>

                <tr>
                  <td className="py-3.5 px-5 font-medium text-slate-600">Customer Rating</td>
                  {matrix.products.map((p) => {
                    const isBest = p.id === matrix.highlights.highestRatingId;
                    return (
                      <td key={p.id} className="py-3.5 px-5">
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center gap-1 font-medium">
                            <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                            {p.rating.toFixed(1)} / 5.0
                          </span>
                          {isBest && <Badge variant="info">Top Rated</Badge>}
                        </div>
                      </td>
                    );
                  })}
                </tr>

                <tr>
                  <td className="py-3.5 px-5 font-medium text-slate-600">Warranty</td>
                  {matrix.products.map((p) => {
                    const isBest = p.id === matrix.highlights.longestWarrantyId;
                    return (
                      <td key={p.id} className="py-3.5 px-5">
                        <div className="flex items-center gap-2">
                          <span>{p.warrantyMonths} months</span>
                          {isBest && (
                            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>

                <tr>
                  <td className="py-3.5 px-5 font-medium text-slate-600">Available Stock</td>
                  {matrix.products.map((p) => (
                    <td key={p.id} className="py-3.5 px-5 text-slate-700">
                      {p.stock} units ({p.status})
                    </td>
                  ))}
                </tr>

                {matrix.specKeys.map((specKey) => (
                  <tr key={specKey}>
                    <td className="py-3.5 px-5 font-medium text-slate-600 capitalize">
                      {specKey}
                    </td>
                    {matrix.products.map((p) => (
                      <td key={p.id} className="py-3.5 px-5 text-slate-800">
                        {p.specs[specKey] ?? "—"}
                      </td>
                    ))}
                  </tr>
                ))}

                <tr>
                  <td className="py-3.5 px-5 font-medium text-slate-600 align-top">Summary</td>
                  {matrix.products.map((p) => (
                    <td key={p.id} className="py-3.5 px-5 text-xs text-slate-600 leading-relaxed">
                      {p.description}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
