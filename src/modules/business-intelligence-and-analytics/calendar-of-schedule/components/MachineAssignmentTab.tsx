"use client";

import React, { useState } from "react";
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

export function MachineAssignmentTab({
    runs,
    productMap,
    workCenters,
    onSaveRouteAssignments
}: MachineAssignmentTabProps) {
    const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
    const workCenterMap = new Map(workCenters.map((wc) => [wc.id, wc.name]));
    const selectedRun = selectedRunId ? runs.find((r) => r.id === selectedRunId) ?? null : null;

    return (
        <div className="space-y-4">
            {/* Scheduled Runs Table (click row to view Routes & Work Center modal) */}
            <div className="rounded-xl border bg-card overflow-x-auto">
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
                        {runs.length === 0 ? (
                            <tr>
                                <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                                    No scheduled runs available for machine assignment.
                                </td>
                            </tr>
                        ) : (
                            runs.map((run) => (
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
