"use client";

import React, { useState } from "react";
import { CheckCircle2, Download, Lock, Send, X } from "lucide-react";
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
    onPostRun: (runId: string) => Promise<void> | void;
    onExportCsv: () => void;
}

export function CalendarSummaryTab({
    runs,
    productMap,
    workCenterMap,
    soMap,
    onPostRun,
    onExportCsv
}: CalendarSummaryTabProps) {
    const [confirmRunId, setConfirmRunId] = useState<string | null>(null);
    const [posting, setPosting] = useState(false);

    const totalOutput = runs.reduce((sum, r) => sum + r.targetQty, 0);
    const totalHours = Number(runs.reduce((sum, r) => sum + r.plannedHours, 0).toFixed(1));
    const peggedCount = runs.filter((r) => Boolean(r.linkedSoId)).length;
    const coveragePct = runs.length > 0 ? Math.round((peggedCount / runs.length) * 100) : 0;
    const postedCount = runs.filter((r) => r.status === "Released").length;

    const confirmRun = confirmRunId ? runs.find((r) => r.id === confirmRunId) ?? null : null;

    const handleConfirmPost = async () => {
        if (!confirmRun) return;
        setPosting(true);
        try {
            await onPostRun(confirmRun.id);
            setConfirmRunId(null);
        } finally {
            setPosting(false);
        }
    };

    return (
        <div className="space-y-4">
            {/* Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-xl border bg-card p-4 shadow-xs">
                    <span className="text-[11px] font-semibold uppercase text-muted-foreground">
                        Planned Output
                    </span>
                    <p className="mt-1 text-xl font-extrabold text-foreground">
                        {totalOutput.toLocaleString()}{" "}
                        <span className="text-xs font-medium text-muted-foreground">units</span>
                    </p>
                </div>
                <div className="rounded-xl border bg-card p-4 shadow-xs">
                    <span className="text-[11px] font-semibold uppercase text-muted-foreground">
                        Scheduled Hours
                    </span>
                    <p className="mt-1 text-xl font-extrabold text-foreground">
                        {totalHours.toLocaleString()}{" "}
                        <span className="text-xs font-medium text-muted-foreground">hrs</span>
                    </p>
                </div>
                <div className="rounded-xl border bg-card p-4 shadow-xs">
                    <span className="text-[11px] font-semibold uppercase text-muted-foreground">
                        Sales Order Coverage
                    </span>
                    <p className="mt-1 text-xl font-extrabold text-foreground">
                        {coveragePct}%{" "}
                        <span className="text-xs font-medium text-muted-foreground">
                            ({peggedCount}/{runs.length} runs)
                        </span>
                    </p>
                </div>
                <div className="rounded-xl border bg-card p-4 shadow-xs flex items-center justify-between gap-2">
                    <div>
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase text-emerald-600">
                            <CheckCircle2 className="h-3.5 w-3.5" /> {postedCount}/{runs.length} Posted
                        </span>
                        <p className="mt-1 text-[11px] text-muted-foreground">
                            Post runs to lock and deduct planning stock.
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
                            <th className="px-4 py-3 font-bold">Material</th>
                            <th className="px-4 py-3 font-bold">Linked SO</th>
                            <th className="px-4 py-3 font-bold">Status</th>
                            <th className="px-4 py-3 font-bold text-right">Action</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y">
                        {runs.length === 0 ? (
                            <tr>
                                <td colSpan={10} className="px-4 py-8 text-center text-muted-foreground">
                                    No scheduled runs in the summary.
                                </td>
                            </tr>
                        ) : (
                            runs.map((run) => {
                                const alloc = getRunAllocationStatus(run, productMap.get(run.productId));
                                const wcName =
                                    workCenterMap.get(run.workCenterId)?.name ?? `Line #${run.workCenterId}`;
                                const linkedSo = run.linkedSoId ? soMap.get(run.linkedSoId) : null;
                                const isPosted = run.status === "Released";

                                return (
                                    <tr key={run.id} className="hover:bg-muted/10">
                                        <td className="px-4 py-3 font-medium whitespace-nowrap">{run.date}</td>
                                        <td className="px-4 py-3 font-bold text-foreground whitespace-nowrap">
                                            {run.productCode}
                                        </td>
                                        <td className="px-4 py-3 text-foreground">{run.productName}</td>
                                        <td className="px-4 py-3 text-right font-semibold">
                                            {run.targetQty.toLocaleString()}
                                        </td>
                                        <td className="px-4 py-3 text-right font-semibold">{run.plannedHours}h</td>
                                        <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">
                                            {wcName}
                                        </td>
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
                                        <td className="px-4 py-3 whitespace-nowrap">
                                            {isPosted ? (
                                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-bold text-emerald-600 border border-emerald-500/20">
                                                    <Lock className="h-3 w-3" />
                                                    Posted
                                                </span>
                                            ) : (
                                                <span className="inline-flex rounded-full bg-sky-500/10 px-2.5 py-0.5 text-[10px] font-bold text-sky-600 border border-sky-500/20">
                                                    Active
                                                </span>
                                            )}
                                        </td>
                                        <td className="px-4 py-3 text-right whitespace-nowrap">
                                            {isPosted ? (
                                                <span className="text-[11px] font-medium text-muted-foreground">
                                                    Locked
                                                </span>
                                            ) : (
                                                <button
                                                    type="button"
                                                    onClick={() => setConfirmRunId(run.id)}
                                                    className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground hover:bg-primary/90"
                                                >
                                                    <Send className="h-3 w-3" />
                                                    Post
                                                </button>
                                            )}
                                        </td>
                                    </tr>
                                );
                            })
                        )}
                    </tbody>
                </table>
            </div>

            {/* Post Confirmation Modal */}
            {confirmRun && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
                    <div className="w-full max-w-md rounded-xl border bg-card shadow-xl overflow-hidden">
                        <div className="flex items-center justify-between border-b px-5 py-4">
                            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                                <Lock className="h-4 w-4 text-primary" />
                                Confirm Post Schedule Run
                            </h3>
                            <button
                                type="button"
                                onClick={() => setConfirmRunId(null)}
                                className="rounded-md p-1 text-muted-foreground hover:bg-muted"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>
                        <div className="p-5 space-y-3 text-xs">
                            <p className="text-muted-foreground">
                                Posting this schedule run will <strong className="text-foreground">lock it from further edits</strong> and deduct its allocated materials from this planning module&apos;s available stock (real ERP inventory is unaffected).
                            </p>
                            <div className="rounded-lg border bg-muted/15 p-3 space-y-1">
                                <div className="font-bold text-foreground">
                                    {confirmRun.productCode} — {confirmRun.productName}
                                </div>
                                <div className="text-muted-foreground">
                                    Date: {confirmRun.date} · Target: {confirmRun.targetQty.toLocaleString()} units ·{" "}
                                    {confirmRun.plannedHours}h ({confirmRun.shift})
                                </div>
                                <div className="text-muted-foreground">
                                    Allocated Material: <strong className="text-foreground">{confirmRun.allocatedKg.toLocaleString()} kg</strong>
                                </div>
                            </div>
                        </div>
                        <div className="flex justify-end gap-2 border-t px-5 py-3.5 bg-muted/10">
                            <button
                                type="button"
                                onClick={() => setConfirmRunId(null)}
                                className="rounded-lg border px-4 py-2 text-xs font-semibold text-muted-foreground hover:bg-muted"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                disabled={posting}
                                onClick={handleConfirmPost}
                                className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                            >
                                {posting ? "Posting..." : "Confirm & Post"}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
