"use client";

import React from "react";
import type { PmComplianceRow } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/services/reports.helpers";

interface ReportsPmTabProps {
    rows: PmComplianceRow[];
}

export function ReportsPmTab({ rows }: ReportsPmTabProps) {
    const totals = rows.reduce(
        (acc, r) => ({
            scheduled: acc.scheduled + r.scheduled,
            completed: acc.completed + r.completed,
            onTime: acc.onTime + r.onTime,
            overdue: acc.overdue + r.overdue,
            skipped: acc.skipped + r.skipped,
            issues: acc.issues + r.issuesFound,
        }),
        { scheduled: 0, completed: 0, onTime: 0, overdue: 0, skipped: 0, issues: 0 }
    );
    const onTimePct =
        totals.completed > 0 ? Math.round((totals.onTime / totals.completed) * 100) : null;

    return (
        <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                <div className="rounded-xl border bg-card p-3.5">
                    <div className="text-[11px] text-muted-foreground">Scheduled</div>
                    <div className="mt-1 font-mono text-2xl font-semibold">{totals.scheduled}</div>
                </div>
                <div className="rounded-xl border bg-card p-3.5">
                    <div className="text-[11px] text-muted-foreground">Completed</div>
                    <div className="mt-1 font-mono text-2xl font-semibold text-emerald-700">
                        {totals.completed}
                    </div>
                </div>
                <div className="rounded-xl border bg-card p-3.5">
                    <div className="text-[11px] text-muted-foreground">On time</div>
                    <div className="mt-1 font-mono text-2xl font-semibold">
                        {onTimePct !== null ? `${onTimePct}%` : "—"}
                    </div>
                </div>
                <div className="rounded-xl border bg-card p-3.5">
                    <div className="text-[11px] text-muted-foreground">Overdue</div>
                    <div className="mt-1 font-mono text-2xl font-semibold text-red-600">
                        {totals.overdue}
                    </div>
                </div>
                <div className="rounded-xl border bg-card p-3.5">
                    <div className="text-[11px] text-muted-foreground">Skipped</div>
                    <div className="mt-1 font-mono text-2xl font-semibold">{totals.skipped}</div>
                </div>
                <div className="rounded-xl border bg-card p-3.5">
                    <div className="text-[11px] text-muted-foreground">Issues found</div>
                    <div className="mt-1 font-mono text-2xl font-semibold text-amber-700">
                        {totals.issues}
                    </div>
                </div>
            </div>

            {rows.length === 0 ? (
                <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
                    No PM plans or scheduled occurrences in this period.
                </div>
            ) : (
                <div className="overflow-x-auto rounded-xl border">
                    <table className="w-full text-left text-xs">
                        <thead className="border-b bg-muted/40 text-[11px] uppercase text-muted-foreground">
                            <tr>
                                <th className="px-3 py-2.5">Machine</th>
                                <th className="px-3 py-2.5 text-right">Active plans</th>
                                <th className="px-3 py-2.5 text-right">Scheduled</th>
                                <th className="px-3 py-2.5 text-right">Completed</th>
                                <th className="px-3 py-2.5 text-right">On time</th>
                                <th className="px-3 py-2.5 text-right">Overdue</th>
                                <th className="px-3 py-2.5 text-right">Skipped</th>
                                <th className="px-3 py-2.5 text-right">Issues</th>
                                <th className="px-3 py-2.5 text-right">Compliance</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y">
                            {rows.map((r) => (
                                <tr key={r.machine.id}>
                                    <td className="px-3 py-2">
                                        <div className="font-medium">{r.machine.name}</div>
                                        <div className="text-[11px] text-muted-foreground">
                                            {r.machine.departmentName}
                                        </div>
                                    </td>
                                    <td className="px-3 py-2 text-right font-mono">
                                        {r.activePlans}
                                    </td>
                                    <td className="px-3 py-2 text-right font-mono">
                                        {r.scheduled}
                                    </td>
                                    <td className="px-3 py-2 text-right font-mono text-emerald-700">
                                        {r.completed}
                                    </td>
                                    <td className="px-3 py-2 text-right font-mono">{r.onTime}</td>
                                    <td className="px-3 py-2 text-right font-mono text-red-600">
                                        {r.overdue}
                                    </td>
                                    <td className="px-3 py-2 text-right font-mono">{r.skipped}</td>
                                    <td className="px-3 py-2 text-right font-mono">
                                        {r.issuesFound}
                                    </td>
                                    <td className="px-3 py-2 text-right font-mono font-semibold">
                                        {r.compliancePct !== null ? `${r.compliancePct}%` : "—"}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}
