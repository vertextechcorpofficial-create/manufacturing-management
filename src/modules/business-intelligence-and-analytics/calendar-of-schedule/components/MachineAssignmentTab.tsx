"use client";

import React, { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { FinishedGoodOption, ScheduledRun, WorkCenterOption } from "../types";
import { MachineAssignmentModal } from "./MachineAssignmentModal";

interface MachineAssignmentTabProps {
    runs: ScheduledRun[];
    productMap: Map<number, FinishedGoodOption>;
    workCenters: WorkCenterOption[];
    onSaveRouteAssignments: (
        runId: string,
        assignments: { routeId: number; workCenterId: number }[]
    ) => Promise<void> | void;
}

const PAGE_SIZE_OPTIONS = [10, 25, 50];

export function MachineAssignmentTab({
    runs,
    productMap,
    workCenters,
    onSaveRouteAssignments
}: MachineAssignmentTabProps) {
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);
    const [selectedRunId, setSelectedRunId] = useState<string | null>(null);

    const workCenterMap = new Map(workCenters.map((wc) => [wc.id, wc.name]));
    const selectedRun = selectedRunId ? runs.find((r) => r.id === selectedRunId) ?? null : null;

    const totalPages = Math.max(1, Math.ceil(runs.length / pageSize));
    const safePage = Math.min(page, totalPages);

    const paginatedRuns = useMemo(() => {
        const start = (safePage - 1) * pageSize;
        return runs.slice(start, start + pageSize);
    }, [runs, safePage, pageSize]);

    const rangeStart = runs.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
    const rangeEnd = Math.min(safePage * pageSize, runs.length);

    return (
        <div className="space-y-4">
            {/* Scheduled Runs Table (click row to view Routes & Work Center modal) */}
            <div className="rounded-xl border bg-card overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                        <thead className="border-b bg-muted/20 text-[11px] uppercase text-muted-foreground">
                            <tr>
                                <th className="px-4 py-3 font-bold">Date</th>
                                <th className="px-4 py-3 font-bold">Finished Good</th>
                                <th className="px-4 py-3 font-bold text-right">Target Qty</th>
                                <th className="px-4 py-3 font-bold text-right">Planned Hours</th>
                                <th className="px-4 py-3 font-bold">Shift</th>
                                <th className="px-4 py-3 font-bold">Assigned Work Center</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y">
                            {paginatedRuns.length === 0 ? (
                                <tr>
                                    <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                                        No scheduled runs available for machine assignment.
                                    </td>
                                </tr>
                            ) : (
                                paginatedRuns.map((run) => (
                                    <tr
                                        key={run.id}
                                        onClick={() => setSelectedRunId(run.id)}
                                        className="cursor-pointer hover:bg-primary/5 transition-colors"
                                        title="Click to configure routes and work center assignments"
                                    >
                                        <td className="px-4 py-3 font-medium whitespace-nowrap">{run.date}</td>
                                        <td className="px-4 py-3">
                                            <div className="font-bold text-foreground">{run.productCode}</div>
                                            <div className="text-[11px] text-muted-foreground">{run.productName}</div>
                                        </td>
                                        <td className="px-4 py-3 text-right font-semibold">
                                            {run.targetQty.toLocaleString()}
                                        </td>
                                        <td className="px-4 py-3 text-right font-semibold">
                                            {run.plannedHours}h
                                        </td>
                                        <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">
                                            {run.shift}
                                        </td>
                                        <td className="px-4 py-3 font-semibold text-primary whitespace-nowrap">
                                            {workCenterMap.get(run.workCenterId) ?? `Work Center #${run.workCenterId}`}
                                        </td>
                                    </tr>
                                ))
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
                <MachineAssignmentModal
                    key={selectedRun.id}
                    run={selectedRun}
                    product={productMap.get(selectedRun.productId)}
                    workCenters={workCenters}
                    onClose={() => setSelectedRunId(null)}
                    onSaveRouteAssignments={onSaveRouteAssignments}
                />
            )}
        </div>
    );
}
