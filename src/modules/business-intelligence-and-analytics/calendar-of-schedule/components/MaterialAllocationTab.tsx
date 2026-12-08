"use client";

import React, { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Sparkles } from "lucide-react";
import type { FinishedGoodOption, ScheduledRun, WorkCenterOption } from "../types";
import {
    calculateAllocationReadiness,
    getRunAllocationStatus
} from "../utils/calculations";
import { MaterialAllocationModal } from "./MaterialAllocationModal";

interface MaterialAllocationTabProps {
    runs: ScheduledRun[];
    productMap: Map<number, FinishedGoodOption>;
    workCenterMap: Map<number, WorkCenterOption>;
    onAutoAllocateAll: () => void;
    onUpdateAllocation: (runId: string, allocatedKg: number) => void;
    onSaveIngredientAllocations: (
        runId: string,
        allocations: { materialProductId: number; allocatedQty: number }[]
    ) => Promise<void> | void;
}

const PAGE_SIZE_OPTIONS = [10, 25, 50];

export function MaterialAllocationTab({
    runs,
    productMap,
    workCenterMap,
    onAutoAllocateAll,
    onSaveIngredientAllocations
}: MaterialAllocationTabProps) {
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);
    const [selectedRunId, setSelectedRunId] = useState<string | null>(null);

    const totalAllocatedKg = runs.reduce((sum, r) => sum + Math.max(0, Math.round(r.allocatedKg || 0)), 0);
    const readinessPct = calculateAllocationReadiness(runs, productMap);

    const totalPages = Math.max(1, Math.ceil(runs.length / pageSize));
    const safePage = Math.min(page, totalPages);

    const paginatedRuns = useMemo(() => {
        const start = (safePage - 1) * pageSize;
        return runs.slice(start, start + pageSize);
    }, [runs, safePage, pageSize]);

    const rangeStart = runs.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
    const rangeEnd = Math.min(safePage * pageSize, runs.length);

    const selectedRun = selectedRunId ? runs.find((r) => r.id === selectedRunId) ?? null : null;

    return (
        <div className="space-y-4">
            {/* KPI Cards + Auto Allocate */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-xl border bg-card p-4 shadow-xs">
                    <span className="text-[11px] font-semibold uppercase text-muted-foreground">
                        Scheduled Runs
                    </span>
                    <p className="mt-1 text-xl font-extrabold text-foreground">{runs.length}</p>
                </div>
                <div className="rounded-xl border bg-card p-4 shadow-xs">
                    <span className="text-[11px] font-semibold uppercase text-muted-foreground">
                        Total Allocated Material
                    </span>
                    <p className="mt-1 text-xl font-extrabold text-foreground">
                        {totalAllocatedKg.toLocaleString()} <span className="text-xs font-medium text-muted-foreground">kg</span>
                    </p>
                </div>
                <div className="rounded-xl border bg-card p-4 shadow-xs flex items-center justify-between gap-2">
                    <div>
                        <span className="text-[11px] font-semibold uppercase text-muted-foreground">
                            Allocation Readiness
                        </span>
                        <p className={`mt-1 text-xl font-extrabold ${readinessPct === 100 ? "text-emerald-600" : "text-amber-600"}`}>
                            {readinessPct}%
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onAutoAllocateAll}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
                    >
                        <Sparkles className="h-3.5 w-3.5" />
                        Auto Allocate
                    </button>
                </div>
            </div>

            {/* Allocation Table (click row to open BOM Ingredients Modal) */}
            <div className="rounded-xl border bg-card overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                        <thead className="border-b bg-muted/20 text-[11px] uppercase text-muted-foreground">
                            <tr>
                                <th className="px-4 py-3 font-bold">Date</th>
                                <th className="px-4 py-3 font-bold">Finished Good</th>
                                <th className="px-4 py-3 font-bold">BOM Ingredients</th>
                                <th className="px-4 py-3 font-bold text-right">Required (kg)</th>
                                <th className="px-4 py-3 font-bold text-right">Available Stock</th>
                                <th className="px-4 py-3 font-bold text-right">Allocated</th>
                                <th className="px-4 py-3 font-bold">Status</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y">
                            {paginatedRuns.length === 0 ? (
                                <tr>
                                    <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">
                                        No scheduled runs available for material allocation.
                                    </td>
                                </tr>
                            ) : (
                                paginatedRuns.map((run) => {
                                    const prod = productMap.get(run.productId);
                                    const alloc = getRunAllocationStatus(run, prod);
                                    const availableKg = Math.max(0, Math.round(prod?.availableStockKg ?? 0));

                                    return (
                                        <tr
                                            key={run.id}
                                            onClick={() => setSelectedRunId(run.id)}
                                            className="cursor-pointer hover:bg-primary/5 transition-colors"
                                            title="Click to allocate BOM ingredients"
                                        >
                                            <td className="px-4 py-3 font-medium whitespace-nowrap">{run.date}</td>
                                            <td className="px-4 py-3">
                                                <div className="font-bold text-foreground">{run.productCode}</div>
                                                <div className="text-[11px] text-muted-foreground">{run.productName}</div>
                                            </td>
                                            <td className="px-4 py-3 text-primary font-medium">
                                                {prod?.materialName ?? "View BOM Ingredients"}
                                            </td>
                                            <td className="px-4 py-3 text-right font-semibold">
                                                {alloc.requiredKg.toLocaleString()}
                                            </td>
                                            <td className="px-4 py-3 text-right text-muted-foreground">
                                                {availableKg.toLocaleString()}
                                            </td>
                                            <td className="px-4 py-3 text-right font-bold text-foreground">
                                                {alloc.allocatedKg.toLocaleString()}
                                            </td>
                                            <td className="px-4 py-3 whitespace-nowrap">
                                                {alloc.isFullyAllocated ? (
                                                    <span className="inline-flex rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-bold text-emerald-600 border border-emerald-500/20">
                                                        Fully Allocated
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex rounded-full bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-bold text-amber-600 border border-amber-500/20">
                                                        Partial (-{alloc.shortfallKg.toLocaleString()} kg)
                                                    </span>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>

                {/* Pagination Bar */}
                {runs.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-muted/10 px-4 py-3 text-xs">
                        <div className="text-muted-foreground">
                            Showing <span className="font-semibold text-foreground">{rangeStart}–{rangeEnd}</span> of{" "}
                            <span className="font-semibold text-foreground">{runs.length}</span> runs
                        </div>

                        <div className="flex items-center gap-3">
                            <label className="inline-flex items-center gap-1.5 text-muted-foreground">
                                <span>Rows:</span>
                                <select
                                    value={pageSize}
                                    onChange={(e) => {
                                        setPageSize(Number(e.target.value));
                                        setPage(1);
                                    }}
                                    className="rounded-md border bg-background px-2 py-1 text-xs font-medium text-foreground"
                                >
                                    {PAGE_SIZE_OPTIONS.map((size) => (
                                        <option key={size} value={size}>
                                            {size}
                                        </option>
                                    ))}
                                </select>
                            </label>

                            <div className="flex items-center gap-1">
                                <button
                                    type="button"
                                    disabled={safePage <= 1}
                                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                                    className="inline-flex items-center gap-1 rounded-md border px-2 py-1 font-semibold text-muted-foreground hover:bg-muted disabled:opacity-40"
                                >
                                    <ChevronLeft className="h-3.5 w-3.5" />
                                    Prev
                                </button>
                                <span className="px-2 font-semibold text-foreground">
                                    Page {safePage} of {totalPages}
                                </span>
                                <button
                                    type="button"
                                    disabled={safePage >= totalPages}
                                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                                    className="inline-flex items-center gap-1 rounded-md border px-2 py-1 font-semibold text-muted-foreground hover:bg-muted disabled:opacity-40"
                                >
                                    Next
                                    <ChevronRight className="h-3.5 w-3.5" />
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {selectedRun && (
                <MaterialAllocationModal
                    key={selectedRun.id}
                    run={selectedRun}
                    product={productMap.get(selectedRun.productId)}
                    workCenterName={
                        workCenterMap.get(selectedRun.workCenterId)?.name ??
                        `Work Center #${selectedRun.workCenterId}`
                    }
                    onClose={() => setSelectedRunId(null)}
                    onSave={onSaveIngredientAllocations}
                />
            )}
        </div>
    );
}
