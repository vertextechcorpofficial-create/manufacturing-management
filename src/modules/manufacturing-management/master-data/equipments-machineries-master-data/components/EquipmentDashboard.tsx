"use client";

import React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
    Activity,
    AlertTriangle,
    CheckCircle2,
    Clock,
    FileWarning,
    ShieldAlert,
    Wrench,
} from "lucide-react";
import { useEquipmentContext } from "../providers/EquipmentProvider";
import { STATUS_PRODUCTION_USE, type EquipmentStatus } from "../types/equipment.constants";

export function EquipmentDashboard() {
    const { summary, isLoading } = useEquipmentContext();

    if (isLoading && !summary) {
        return <div className="text-sm text-muted-foreground py-8 text-center">Loading dashboard summary...</div>;
    }

    if (!summary) {
        return <div className="text-sm text-muted-foreground py-8 text-center">No summary data available.</div>;
    }

    const kpis = [
        { label: "Total Equipment", value: summary.total, icon: Activity, tone: "text-indigo-700", bg: "bg-indigo-50", border: "border-l-indigo-500" },
        { label: "Available for Production", value: summary.availableForProduction, icon: CheckCircle2, tone: "text-emerald-700", bg: "bg-emerald-50", border: "border-l-emerald-500" },
        { label: "Maint. / Breakdown", value: summary.underMaintenanceOrBreakdown, icon: Wrench, tone: "text-amber-700", bg: "bg-amber-50", border: "border-l-amber-500" },
        { label: "Calibration Hold", value: summary.calibrationHold, icon: ShieldAlert, tone: "text-purple-700", bg: "bg-purple-50", border: "border-l-purple-500" },
        { label: "Critical Assets", value: summary.criticalAssets, icon: AlertTriangle, tone: "text-rose-700", bg: "bg-rose-50", border: "border-l-rose-500" },
        { label: "Pending Approval", value: summary.pendingApproval, icon: Clock, tone: "text-blue-700", bg: "bg-blue-50", border: "border-l-blue-500" },
        { label: "Maint. Due (30d)", value: summary.maintenanceDueSoon, icon: Wrench, tone: "text-orange-700", bg: "bg-orange-50", border: "border-l-orange-500" },
        { label: "Calib. Due (30d)", value: summary.calibrationDueSoon, icon: ShieldAlert, tone: "text-orange-700", bg: "bg-orange-50", border: "border-l-orange-500" },
        { label: "Expiring Docs", value: summary.expiringDocumentsSoon, icon: FileWarning, tone: "text-red-700", bg: "bg-red-50", border: "border-l-red-500" },
    ];

    return (
        <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {kpis.map((kpi) => {
                    const Icon = kpi.icon;
                    return (
                        <Card key={kpi.label} className={`border-l-4 ${kpi.border}`}>
                            <CardHeader className="flex flex-row items-center justify-between pb-2">
                                <CardTitle className="text-sm font-medium text-muted-foreground">
                                    {kpi.label}
                                </CardTitle>
                                <div className={`flex h-8 w-8 items-center justify-center rounded-md ${kpi.bg}`}>
                                    <Icon className={`h-4 w-4 ${kpi.tone}`} />
                                </div>
                            </CardHeader>
                            <CardContent>
                                <div className={`text-2xl font-bold ${kpi.tone}`}>{kpi.value}</div>
                            </CardContent>
                        </Card>
                    );
                })}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">Equipment by Status</CardTitle>
                    </CardHeader>
                    <CardContent>
                        {Object.keys(summary.byStatus).length === 0 ? (
                            <p className="text-sm text-muted-foreground">No equipment records yet.</p>
                        ) : (
                            <div className="space-y-2">
                                {Object.entries(summary.byStatus).map(([status, count]) => {
                                    const meta = STATUS_PRODUCTION_USE[status as EquipmentStatus];
                                    return (
                                        <div key={status} className="flex items-center justify-between border-b pb-2 last:border-b-0">
                                            <div className="flex items-center gap-2">
                                                <Badge variant={meta?.badgeVariant || "outline"}>{status}</Badge>
                                                <span className="text-xs text-muted-foreground">
                                                    {meta?.label || ""}
                                                </span>
                                            </div>
                                            <span className="font-semibold text-sm">{count}</span>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">Equipment by Class</CardTitle>
                    </CardHeader>
                    <CardContent>
                        {summary.byClass.length === 0 ? (
                            <p className="text-sm text-muted-foreground">No equipment records yet.</p>
                        ) : (
                            <div className="space-y-2">
                                {summary.byClass.map((item) => (
                                    <div key={item.class_id} className="flex items-center justify-between border-b pb-2 last:border-b-0">
                                        <span className="text-sm font-medium">{item.class_name}</span>
                                        <Badge variant="secondary">{item.count}</Badge>
                                    </div>
                                ))}
                            </div>
                        )}
                    </CardContent>
                </Card>
            </div>
        </div>
    );
}
