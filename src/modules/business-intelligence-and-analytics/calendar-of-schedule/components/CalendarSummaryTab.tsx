"use client";

import React from "react";
import { CheckCircle2, Download } from "lucide-react";
import type {
    FinishedGoodOption,
    SalesOrderOption,
    ScheduledRun,
    WorkCenterOption
} from "../types";
import { getRunAllocationStatus } from "../utils/calculations";

interface CalendarSummaryTabProps {
    runs: ScheduledRun[];
    productMap: Map<number, FinishedGoodOption>;
    workCenterMap: Map<number, WorkCenterOption>;
    soMap: Map<string, SalesOrderOption>;
    onExportCsv: () => void;
}

export function CalendarSummaryTab({
    runs,
    productMap,
    workCenterMap,
    soMap,
    onExportCsv
}: CalendarSummaryTabProps) {
    const totalOutput = runs.reduce((sum, r) => sum + r.targetQty, 0);
    const totalHours = Number(runs.reduce((sum, r) => sum + r.plannedHours, 0).toFixed(1));
    const peggedCount = runs.filter((r) => Boolean(r.linkedSoId)).length;
    const coveragePct = runs.length > 0 ? Math.round((peggedCount / runs.length) * 100) : 0;

    return (
        <div className="space-y-4">
            {/* Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-xl border bg-card p-4 shadow-xs">
                    <span className="text-[11px] font-semibold uppercase text-muted-foreground">
                        Planned Output
                    </span>
                    <p className="mt-1 text-xl font-extrabold text-foreground">
                        {totalOutput.toLocaleString()} <span className="text-xs font-medium text-muted-foreground">units</span>
                    </p>
                </div>
                <div className="rounded-xl border bg-card p-4 shadow-xs">
                    <span className="text-[11px] font-semibold uppercase text-muted-foreground">
                        Scheduled Hours
                    </span>
                    <p className="mt-1 text-xl font-extrabold text-foreground">
                        {totalHours.toLocaleString()} <span className="text-xs font-medium text-muted-foreground">hrs</span>
                    </p>
                </div>
                <div className="rounded-xl border bg-card p-4 shadow-xs">
                    <span className="text-[11px] font-semibold uppercase text-muted-foreground">
                        Sales Order Coverage
                    </span>
                    <p className="mt-1 text-xl font-extrabold text-foreground">
                        {coveragePct}% <span className="text-xs font-medium text-muted-foreground">({peggedCount}/{runs.length} runs)</span>
                    </p>
                </div>
                <div className="rounded-xl border bg-card p-4 shadow-xs flex items-center justify-between gap-2">
                    <div>
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase text-emerald-600">
                            <CheckCircle2 className="h-3.5 w-3.5" /> Active Plan
                        </span>
                        <p className="mt-1 text-[11px] text-muted-foreground">
                            Ready for Job Order release review.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onExportCsv}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90 shrink-0"
                    >
                        <Download className="h-3.5 w-3.5" />
                        Export CSV
                    </button>
                </div>
            </div>

            {/* Consolidated Summary Table */}
            <div className="rounded-xl border bg-card overflow-x-auto">
                <table className="w-full text-left text-xs">
                    <thead className="border-b bg-muted/20 text-[11px] uppercase text-muted-foreground">
                        <tr>
                            <th className="px-4 py-3 font-bold">Date</th>
                            <th className="px-4 py-3 font-bold">Product Code</th>
                            <th className="px-4 py-3 font-bold">Product Name</th>
                            <th className="px-4 py-3 font-bold text-right">Target Qty</th>
                            <th className="px-4 py-3 font-bold text-right">Target Hours</th>
                            <th className="px-4 py-3 font-bold">Machine Line</th>
                            <th className="px-4 py-3 font-bold">Shift</th>
                            <th className="px-4 py-3 font-bold">Material</th>
                            <th className="px-4 py-3 font-bold">Linked SO</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y">
                        {runs.length === 0 ? (
                            <tr>
                                <td colSpan={9} className="px-4 py-8 text-center text-muted-foreground">
                                    No scheduled runs in the summary.
                                </td>
                            </tr>
                        ) : (
                            runs.map((run) => {
                                const alloc = getRunAllocationStatus(run, productMap.get(run.productId));
                                const wcName = workCenterMap.get(run.workCenterId)?.name ?? `Line #${run.workCenterId}`;
                                const linkedSo = run.linkedSoId ? soMap.get(run.linkedSoId) : null;

                                return (
                                    <tr key={run.id} className="hover:bg-muted/10">
                                        <td className="px-4 py-3 font-medium whitespace-nowrap">{run.date}</td>
                                        <td className="px-4 py-3 font-bold text-foreground whitespace-nowrap">{run.productCode}</td>
                                        <td className="px-4 py-3 text-foreground">{run.productName}</td>
                                        <td className="px-4 py-3 text-right font-semibold">{run.targetQty.toLocaleString()}</td>
                                        <td className="px-4 py-3 text-right font-semibold">{run.plannedHours}h</td>
                                        <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">{wcName}</td>
                                        <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">{run.shift}</td>
                                        <td className="px-4 py-3 whitespace-nowrap">
                                            <span
                                                className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold border ${
                                                    alloc.isFullyAllocated
                                                        ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/20"
                                                        : "bg-amber-500/10 text-amber-600 border-amber-500/20"
                                                }`}
                                            >
                                                {alloc.summaryLabel}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3 whitespace-nowrap">
                                            {linkedSo ? (
                                                <span className="font-semibold text-primary">{linkedSo.orderNo}</span>
                                            ) : (
                                                <span className="text-muted-foreground">Buffer Stock</span>
                                            )}
                                        </td>
                                    </tr>
                                );
                            })
                        )}
                    </tbody>
                </table>
            </div>
        </div>
    );
}
