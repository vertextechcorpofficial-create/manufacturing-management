"use client";

import React from "react";
import { AlertCircle, AlertTriangle, Info } from "lucide-react";
import type {
    SupplierKpiAlert,
    SupplierKpiDataException
} from "@/modules/business-intelligence-and-analytics/supplier-kpi/types";

interface AlertsExceptionsPanelProps {
    alerts: SupplierKpiAlert[];
    exceptions: SupplierKpiDataException[];
    onSelectSupplier: (supplierId: number) => void;
}

export function AlertsExceptionsPanel({
    alerts,
    exceptions,
    onSelectSupplier
}: AlertsExceptionsPanelProps) {
    return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Operational Alerts */}
            <div className="rounded-xl border bg-card shadow-2xs overflow-hidden">
                <div className="border-b px-4 py-3">
                    <h3 className="text-sm font-semibold text-foreground">
                        Operational KPI Alerts ({alerts.length})
                    </h3>
                    <p className="text-xs text-muted-foreground">
                        Lead-time breaches, low fulfillment, declining tendency, origin concentration, and overdue POs
                    </p>
                </div>
                <div className="divide-y max-h-[420px] overflow-y-auto">
                    {alerts.length === 0 ? (
                        <div className="p-8 text-center text-xs text-muted-foreground">
                            No active KPI alerts for the selected filters.
                        </div>
                    ) : (
                        alerts.map((alert) => (
                            <div
                                key={alert.id}
                                onClick={() => {
                                    if (alert.supplierId !== null) onSelectSupplier(alert.supplierId);
                                }}
                                className={`flex items-start gap-3 px-4 py-3 text-xs ${
                                    alert.supplierId !== null ? "cursor-pointer hover:bg-muted/40" : ""
                                }`}
                            >
                                {alert.severity === "critical" ? (
                                    <AlertCircle className="h-4 w-4 text-destructive shrink-0 mt-0.5" />
                                ) : alert.severity === "warning" ? (
                                    <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                                ) : (
                                    <Info className="h-4 w-4 text-blue-500 shrink-0 mt-0.5" />
                                )}
                                <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <span className="font-semibold text-foreground">
                                            {alert.type} — {alert.supplierName}
                                        </span>
                                        <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-foreground">
                                            {alert.metricValue}
                                        </span>
                                    </div>
                                    <p className="text-muted-foreground mt-0.5">{alert.description}</p>
                                    <p className="text-[10px] text-muted-foreground mt-1">
                                        Notify: {alert.recipient}
                                    </p>
                                </div>
                            </div>
                        ))
                    )}
                </div>
            </div>

            {/* Data Quality Exceptions */}
            <div className="rounded-xl border bg-card shadow-2xs overflow-hidden">
                <div className="border-b px-4 py-3">
                    <h3 className="text-sm font-semibold text-foreground">
                        Data Quality Exceptions ({exceptions.length})
                    </h3>
                    <p className="text-xs text-muted-foreground">
                        Missing dates, receipts earlier than PO approval, and unverified supplier origins
                    </p>
                </div>
                <div className="divide-y max-h-[420px] overflow-y-auto">
                    {exceptions.length === 0 ? (
                        <div className="p-8 text-center text-xs text-muted-foreground">
                            No data quality exceptions detected.
                        </div>
                    ) : (
                        exceptions.map((ex) => (
                            <div
                                key={ex.id}
                                onClick={() => onSelectSupplier(ex.supplierId)}
                                className="flex items-start gap-3 px-4 py-3 text-xs cursor-pointer hover:bg-muted/40"
                            >
                                {ex.severity === "critical" ? (
                                    <AlertCircle className="h-4 w-4 text-destructive shrink-0 mt-0.5" />
                                ) : (
                                    <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                                )}
                                <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <span className="font-semibold text-foreground">
                                            {ex.category} — {ex.supplierName}
                                        </span>
                                        {ex.poNo && (
                                            <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-foreground">
                                                {ex.poNo}
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-muted-foreground mt-0.5">{ex.message}</p>
                                </div>
                            </div>
                        ))
                    )}
                </div>
            </div>
        </div>
    );
}
