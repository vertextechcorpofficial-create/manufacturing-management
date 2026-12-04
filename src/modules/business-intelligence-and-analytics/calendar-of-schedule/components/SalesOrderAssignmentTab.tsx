"use client";

import React from "react";
import { Link2 } from "lucide-react";
import type { SalesOrderOption, ScheduledRun } from "../types";
import { isSalesOrderPegged } from "../utils/calculations";

interface SalesOrderAssignmentTabProps {
    runs: ScheduledRun[];
    salesOrders: SalesOrderOption[];
    soMap: Map<string, SalesOrderOption>;
    onAssignSalesOrder: (runId: string, soId: string | null) => void;
}

export function SalesOrderAssignmentTab({
    runs,
    salesOrders,
    soMap,
    onAssignSalesOrder
}: SalesOrderAssignmentTabProps) {
    return (
        <div className="space-y-4">
            {/* Open Sales Order Cards */}
            <div className="space-y-2">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
                    Open Sales Orders ({salesOrders.length})
                </h4>
                {salesOrders.length === 0 ? (
                    <div className="rounded-xl border border-dashed p-6 text-center text-xs text-muted-foreground">
                        No open sales orders found.
                    </div>
                ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        {salesOrders.slice(0, 12).map((so) => {
                            const pegged = isSalesOrderPegged(so.id, runs);
                            return (
                                <div key={so.id} className="rounded-xl border bg-card p-3.5 shadow-xs space-y-1.5 text-xs">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="font-bold text-foreground truncate">{so.orderNo}</span>
                                        <span
                                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold border ${
                                                pegged
                                                    ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/20"
                                                    : "bg-muted text-muted-foreground border-border"
                                            }`}
                                        >
                                            {pegged ? "Pegged to Run" : "Unassigned"}
                                        </span>
                                    </div>
                                    <div className="text-[11px] font-medium text-foreground truncate">
                                        {so.customerName}
                                    </div>
                                    <div className="flex justify-between text-[10px] text-muted-foreground pt-1 border-t">
                                        <span>{so.productCode} · {so.quantity.toLocaleString()} u</span>
                                        <span>Due: {so.dueDate}</span>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* Scheduled Runs Table with Change SO Action */}
            <div className="rounded-xl border bg-card overflow-x-auto">
                <table className="w-full text-left text-xs">
                    <thead className="border-b bg-muted/20 text-[11px] uppercase text-muted-foreground">
                        <tr>
                            <th className="px-4 py-3 font-bold">Date</th>
                            <th className="px-4 py-3 font-bold">Finished Good</th>
                            <th className="px-4 py-3 font-bold text-right">Target Qty</th>
                            <th className="px-4 py-3 font-bold">Current Link</th>
                            <th className="px-4 py-3 font-bold">Change SO</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y">
                        {runs.length === 0 ? (
                            <tr>
                                <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                                    No scheduled runs available for Sales Order assignment.
                                </td>
                            </tr>
                        ) : (
                            runs.map((run) => {
                                const linkedSo = run.linkedSoId ? soMap.get(run.linkedSoId) : null;
                                return (
                                    <tr key={run.id} className="hover:bg-muted/10">
                                        <td className="px-4 py-3 font-medium whitespace-nowrap">{run.date}</td>
                                        <td className="px-4 py-3">
                                            <div className="font-bold text-foreground">{run.productCode}</div>
                                            <div className="text-[11px] text-muted-foreground">{run.productName}</div>
                                        </td>
                                        <td className="px-4 py-3 text-right font-semibold">
                                            {run.targetQty.toLocaleString()}
                                        </td>
                                        <td className="px-4 py-3">
                                            {linkedSo ? (
                                                <div className="inline-flex items-center gap-1.5 text-emerald-600 font-semibold">
                                                    <Link2 className="h-3.5 w-3.5" />
                                                    <span>{linkedSo.orderNo} ({linkedSo.customerName})</span>
                                                </div>
                                            ) : (
                                                <span className="inline-flex rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
                                                    Buffer Stock
                                                </span>
                                            )}
                                        </td>
                                        <td className="px-4 py-3">
                                            <select
                                                value={run.linkedSoId ?? ""}
                                                onChange={(e) =>
                                                    onAssignSalesOrder(run.id, e.target.value || null)
                                                }
                                                className="w-full max-w-xs rounded-lg border bg-background px-2.5 py-1.5 text-xs font-medium"
                                            >
                                                <option value="">Buffer Stock</option>
                                                {salesOrders.map((so) => (
                                                    <option key={so.id} value={so.id}>
                                                        {so.orderNo} — {so.customerName}
                                                    </option>
                                                ))}
                                            </select>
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
