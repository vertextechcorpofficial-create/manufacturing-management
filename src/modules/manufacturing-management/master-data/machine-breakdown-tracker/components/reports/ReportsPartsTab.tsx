"use client";

import React from "react";
import { formatPeso } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/services/breakdown.helpers";
import type { PartsReportSummary } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/services/reports.helpers";

interface ReportsPartsTabProps {
    summary: PartsReportSummary;
}

export function ReportsPartsTab({ summary }: ReportsPartsTabProps) {
    return (
        <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-xl border bg-card p-3.5">
                    <div className="text-[11px] text-muted-foreground">Total parts cost</div>
                    <div className="mt-1 font-mono text-2xl font-semibold">
                        {formatPeso(summary.totalCost)}
                    </div>
                </div>
                <div className="rounded-xl border bg-card p-3.5">
                    <div className="text-[11px] text-muted-foreground">Used on repairs</div>
                    <div className="mt-1 font-mono text-2xl font-semibold text-amber-700">
                        {formatPeso(summary.repairCost)}
                    </div>
                </div>
                <div className="rounded-xl border bg-card p-3.5">
                    <div className="text-[11px] text-muted-foreground">Used on PM</div>
                    <div className="mt-1 font-mono text-2xl font-semibold text-sky-700">
                        {formatPeso(summary.pmCost)}
                    </div>
                </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-xl border bg-card p-4">
                    <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
                        Cost by machine
                    </h3>
                    {summary.byMachine.length === 0 ? (
                        <p className="text-xs text-muted-foreground">No parts used in period.</p>
                    ) : (
                        <div className="divide-y text-xs">
                            {summary.byMachine.slice(0, 10).map((m) => (
                                <div key={m.assetId} className="flex justify-between py-1.5">
                                    <span className="truncate font-medium">{m.name}</span>
                                    <span className="font-mono">
                                        {formatPeso(m.repairCost + m.pmCost)}
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                <div className="rounded-xl border bg-card p-4">
                    <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
                        Cost by technician
                    </h3>
                    {summary.byTechnician.length === 0 ? (
                        <p className="text-xs text-muted-foreground">No parts used in period.</p>
                    ) : (
                        <div className="divide-y text-xs">
                            {summary.byTechnician.slice(0, 10).map((t) => (
                                <div key={t.technician} className="flex justify-between py-1.5">
                                    <span className="truncate font-medium">{t.technician}</span>
                                    <span className="font-mono">
                                        {formatPeso(t.repairCost + t.pmCost)}
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            <div className="overflow-x-auto rounded-xl border">
                <table className="w-full text-left text-xs">
                    <thead className="border-b bg-muted/40 text-[11px] uppercase text-muted-foreground">
                        <tr>
                            <th className="px-3 py-2.5">Item code</th>
                            <th className="px-3 py-2.5">Part name</th>
                            <th className="px-3 py-2.5 text-right">Repair qty</th>
                            <th className="px-3 py-2.5 text-right">PM qty</th>
                            <th className="px-3 py-2.5 text-right">Total cost</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y">
                        {summary.byPart.length === 0 ? (
                            <tr>
                                <td
                                    colSpan={5}
                                    className="px-3 py-8 text-center text-muted-foreground"
                                >
                                    No spare parts usage recorded in this period.
                                </td>
                            </tr>
                        ) : (
                            summary.byPart.map((p) => (
                                <tr key={p.partId}>
                                    <td className="px-3 py-2 font-mono text-muted-foreground">
                                        {p.itemCode}
                                    </td>
                                    <td className="px-3 py-2 font-medium">{p.name}</td>
                                    <td className="px-3 py-2 text-right font-mono">
                                        {p.repairQty} {p.unit}
                                    </td>
                                    <td className="px-3 py-2 text-right font-mono">
                                        {p.pmQty} {p.unit}
                                    </td>
                                    <td className="px-3 py-2 text-right font-mono font-semibold">
                                        {formatPeso(p.totalCost)}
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
