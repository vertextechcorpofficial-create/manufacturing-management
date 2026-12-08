"use client";

import React, { useMemo, useState } from "react";
import { AlertTriangle, Package, Sparkles, X } from "lucide-react";
import type { FinishedGoodOption, ScheduledRun } from "../types";

interface MaterialAllocationModalProps {
    run: ScheduledRun;
    product: FinishedGoodOption | undefined;
    workCenterName: string;
    onClose: () => void;
    onSave: (
        runId: string,
        allocations: { materialProductId: number; allocatedQty: number }[]
    ) => Promise<void> | void;
}

export function MaterialAllocationModal({
    run,
    product,
    workCenterName,
    onClose,
    onSave
}: MaterialAllocationModalProps) {
    const baseQty = Math.max(0.0001, product?.baseQuantity ?? 1);
    const scale = run.targetQty / baseQty;
    const isPosted = run.status === "Released";

    // Deduplicate ingredients by materialProductId (summing required qty if used across multiple routes)
    const ingredients = useMemo(() => {
        const list = product?.bomIngredients ?? [];
        const byMat = new Map<
            number,
            {
                materialProductId: number;
                materialCode: string;
                materialName: string;
                uomLabel: string;
                requiredQty: number;
                availableStock: number;
            }
        >();

        for (const item of list) {
            const req = Math.round(
                item.quantityPerBase * scale * (1 + (item.wastageFactorPct || 0) / 100)
            );
            const existing = byMat.get(item.materialProductId);
            if (existing) {
                existing.requiredQty += req;
            } else {
                byMat.set(item.materialProductId, {
                    materialProductId: item.materialProductId,
                    materialCode: item.materialCode,
                    materialName: item.materialName,
                    uomLabel: item.uomLabel,
                    requiredQty: req,
                    availableStock: Math.max(0, Math.round(item.availableStock))
                });
            }
        }
        return Array.from(byMat.values());
    }, [product, scale]);

    const [values, setValues] = useState<Record<number, number>>(() => {
        const initial: Record<number, number> = {};
        for (const ing of ingredients) {
            const saved = run.ingredientAllocations?.[ing.materialProductId] ?? 0;
            initial[ing.materialProductId] = Math.min(ing.availableStock, Math.max(0, saved));
        }
        return initial;
    });
    const [saving, setSaving] = useState(false);

    const handleAutoFill = () => {
        const next: Record<number, number> = {};
        for (const ing of ingredients) {
            next[ing.materialProductId] = Math.min(ing.requiredQty, ing.availableStock);
        }
        setValues(next);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setSaving(true);
        try {
            const payload = ingredients.map((ing) => ({
                materialProductId: ing.materialProductId,
                allocatedQty: Math.min(
                    ing.availableStock,
                    Math.max(0, Math.round(values[ing.materialProductId] ?? 0))
                )
            }));
            await onSave(run.id, payload);
            onClose();
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-3xl rounded-xl border bg-card shadow-xl overflow-hidden flex flex-col max-h-[85vh]">
                <div className="flex items-center justify-between border-b px-5 py-4">
                    <div>
                        <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                            <Package className="h-4 w-4 text-primary" />
                            BOM Material Allocation — {run.productCode}
                        </h3>
                        <p className="text-xs text-muted-foreground">
                            {run.productName} · Schedule Date: {run.date} · Target: {run.targetQty.toLocaleString()} units
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                        aria-label="Close modal"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="flex flex-col min-h-0 flex-1">
                    <div className="p-5 overflow-y-auto space-y-4">
                        {/* Target Qty & Hours Record Header */}
                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 rounded-lg border bg-muted/15 p-3 text-xs">
                            <div>
                                <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                                    Schedule Date
                                </span>
                                <span className="font-bold text-foreground">{run.date}</span>
                            </div>
                            <div>
                                <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                                    Target Qty
                                </span>
                                <span className="font-bold text-foreground">
                                    {run.targetQty.toLocaleString()} units
                                </span>
                            </div>
                            <div>
                                <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                                    Planned Hours
                                </span>
                                <span className="font-bold text-foreground">{run.plannedHours}h</span>
                            </div>
                            <div>
                                <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                                    Shift
                                </span>
                                <span className="font-bold text-foreground">{run.shift}</span>
                            </div>
                            <div className="col-span-2 sm:col-span-1">
                                <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                                    Work Center
                                </span>
                                <span className="font-bold text-foreground truncate block" title={workCenterName}>
                                    {workCenterName}
                                </span>
                            </div>
                        </div>

                        <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-muted-foreground">
                                {ingredients.length} BOM Ingredient{ingredients.length === 1 ? "" : "s"}
                            </span>
                            {ingredients.length > 0 && !isPosted && (
                                <button
                                    type="button"
                                    onClick={handleAutoFill}
                                    className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/5"
                                >
                                    <Sparkles className="h-3.5 w-3.5" />
                                    Auto-Fill Within Stock
                                </button>
                            )}
                        </div>

                        {ingredients.length === 0 ? (
                            <div className="rounded-lg border border-dashed p-8 text-center text-xs text-muted-foreground">
                                No Active BOM ingredients found for this product in <code>manufacturing_routes_bom</code>.
                            </div>
                        ) : (
                            <div className="rounded-lg border overflow-x-auto">
                                <table className="w-full text-left text-xs">
                                    <thead className="border-b bg-muted/20 text-[11px] uppercase text-muted-foreground">
                                        <tr>
                                            <th className="px-3 py-2.5 font-bold">Ingredient</th>
                                            <th className="px-3 py-2.5 font-bold text-right">Required</th>
                                            <th className="px-3 py-2.5 font-bold text-right">Available Stock</th>
                                            <th className="px-3 py-2.5 font-bold text-right">Allocate</th>
                                            <th className="px-3 py-2.5 font-bold">Status</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y">
                                        {ingredients.map((ing) => {
                                            const allocated = Math.max(0, Math.round(values[ing.materialProductId] ?? 0));
                                            const shortfall = Math.max(0, ing.requiredQty - allocated);
                                            const isOutOfStock = ing.availableStock <= 0;
                                            const isFull = allocated >= ing.requiredQty;

                                            return (
                                                <tr
                                                    key={ing.materialProductId}
                                                    className={isOutOfStock ? "bg-destructive/5" : "hover:bg-muted/10"}
                                                >
                                                    <td className="px-3 py-2.5">
                                                        <div className="font-bold text-foreground">{ing.materialCode}</div>
                                                        <div className="text-[11px] text-muted-foreground">{ing.materialName}</div>
                                                    </td>
                                                    <td className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">
                                                        {ing.requiredQty.toLocaleString()} {ing.uomLabel}
                                                    </td>
                                                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                                                        {isOutOfStock ? (
                                                            <span className="inline-flex items-center gap-1 font-bold text-destructive">
                                                                <AlertTriangle className="h-3.5 w-3.5" />
                                                                0 {ing.uomLabel}
                                                            </span>
                                                        ) : (
                                                            <span className="text-muted-foreground">
                                                                {ing.availableStock.toLocaleString()} {ing.uomLabel}
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="px-3 py-2.5 text-right">
                                                        <input
                                                            type="number"
                                                            min={0}
                                                            max={ing.availableStock}
                                                            disabled={isOutOfStock || isPosted}
                                                            value={allocated}
                                                            onChange={(e) => {
                                                                const raw = Number(e.target.value) || 0;
                                                                const clamped = Math.min(
                                                                    ing.availableStock,
                                                                    Math.max(0, Math.round(raw))
                                                                );
                                                                setValues((prev) => ({
                                                                    ...prev,
                                                                    [ing.materialProductId]: clamped
                                                                }));
                                                            }}
                                                            className="w-24 rounded-md border bg-background px-2 py-1 text-right text-xs font-semibold disabled:opacity-50"
                                                        />
                                                    </td>
                                                    <td className="px-3 py-2.5 whitespace-nowrap">
                                                        {isOutOfStock ? (
                                                            <span className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2 py-0.5 text-[10px] font-bold text-destructive border border-destructive/20">
                                                                <AlertTriangle className="h-3 w-3" />
                                                                Out of Stock
                                                            </span>
                                                        ) : isFull ? (
                                                            <span className="inline-flex rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-600 border border-emerald-500/20">
                                                                Fully Allocated
                                                            </span>
                                                        ) : (
                                                            <span className="inline-flex rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-600 border border-amber-500/20">
                                                                Partial (-{shortfall.toLocaleString()})
                                                            </span>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>

                    <div className="flex justify-end gap-2 border-t px-5 py-3.5 bg-muted/10">
                        <button
                            type="button"
                            onClick={onClose}
                            className="rounded-lg border px-4 py-2 text-xs font-semibold text-muted-foreground hover:bg-muted"
                        >
                            Cancel
                        </button>
                        {!isPosted && (
                            <button
                                type="submit"
                                disabled={saving || ingredients.length === 0}
                                className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                            >
                                {saving ? "Saving..." : "Save Allocations"}
                            </button>
                        )}
                    </div>
                </form>
            </div>
        </div>
    );
}
