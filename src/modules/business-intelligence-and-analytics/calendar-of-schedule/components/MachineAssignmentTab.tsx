"use client";

import React from "react";
import { Cpu } from "lucide-react";
import type { ScheduledRun, WorkCenterOption } from "../types";

interface MachineAssignmentTabProps {
    runs: ScheduledRun[];
    workCenters: WorkCenterOption[];
    onReassignMachine: (runId: string, workCenterId: number) => void;
}

export function MachineAssignmentTab({
    runs,
    workCenters,
    onReassignMachine
}: MachineAssignmentTabProps) {
    return (
        <div className="space-y-4">
            {/* Work-Center Load Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {workCenters.map((wc) => {
                    const wcRuns = runs.filter((r) => r.workCenterId === wc.id);
                    const totalHours = Number(
                        wcRuns.reduce((sum, r) => sum + r.plannedHours, 0).toFixed(1)
                    );
                    return (
                        <div key={wc.id} className="rounded-xl border bg-card p-4 shadow-xs space-y-1">
                            <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                                <Cpu className="h-3.5 w-3.5 text-primary shrink-0" />
                                <span className="truncate">{wc.name}</span>
                            </div>
                            <div className="flex items-baseline justify-between pt-1">
                                <span className="text-lg font-extrabold text-foreground">
                                    {totalHours} <span className="text-xs font-medium text-muted-foreground">hrs</span>
                                </span>
                                <span className="text-xs font-semibold text-muted-foreground">
                                    {wcRuns.length} {wcRuns.length === 1 ? "run" : "runs"}
                                </span>
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* Run Table with Inline Machine Dropdown */}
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
                                <tr key={run.id} className="hover:bg-muted/10">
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
                                    <td className="px-4 py-3">
                                        <select
                                            value={run.workCenterId}
                                            onChange={(e) => onReassignMachine(run.id, Number(e.target.value))}
                                            className="w-full max-w-xs rounded-lg border bg-background px-2.5 py-1.5 text-xs font-medium"
                                        >
                                            {workCenters.map((wc) => (
                                                <option key={wc.id} value={wc.id}>
                                                    {wc.name}
                                                </option>
                                            ))}
                                        </select>
                                    </td>
                                </tr>
                            ))
                        )}
                    </tbody>
                </table>
            </div>
        </div>
    );
}
