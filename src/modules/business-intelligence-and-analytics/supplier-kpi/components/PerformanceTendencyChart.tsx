"use client";

import React from "react";
import {
    Area,
    AreaChart,
    CartesianGrid,
    ReferenceLine,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis
} from "recharts";
import type {
    SupplierKpiPolicyConfig,
    SupplierMonthlyHistoryPoint,
    TrendMetric
} from "@/modules/business-intelligence-and-analytics/supplier-kpi/types";

interface PerformanceTendencyChartProps {
    data: SupplierMonthlyHistoryPoint[];
    metric: TrendMetric;
    policy: SupplierKpiPolicyConfig;
    onMetricChange: (metric: TrendMetric) => void;
}

const METRIC_META: Record<
    TrendMetric,
    { label: string; dataKey: keyof SupplierMonthlyHistoryPoint; unit: string; color: string }
> = {
    score: { label: "KPI Score", dataKey: "score", unit: " pts", color: "#10b981" },
    leadTime: { label: "Lead Time", dataKey: "leadTimeDays", unit: " days", color: "#3b82f6" },
    fulfillment: { label: "Fulfillment %", dataKey: "fulfillmentPct", unit: "%", color: "#0ea5e9" },
    otd: { label: "On-Time Delivery", dataKey: "otdPct", unit: "%", color: "#8b5cf6" }
};

export function PerformanceTendencyChart({
    data,
    metric,
    policy,
    onMetricChange
}: PerformanceTendencyChartProps) {
    const activeMeta = METRIC_META[metric];

    const targetValue =
        metric === "score"
            ? policy.targets.scoreTarget
            : metric === "fulfillment"
            ? policy.targets.fulfillmentPct
            : metric === "otd"
            ? policy.targets.otdPct
            : policy.targets.leadTimeDaysDomestic;

    const hasAnyValue = data.some((d) => d[activeMeta.dataKey] !== null);

    return (
        <div className="h-full rounded-xl border bg-card p-4 shadow-2xs flex flex-col">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between mb-3">
                <div>
                    <h3 className="text-sm font-semibold text-foreground">Performance Tendency</h3>
                    <p className="text-xs text-muted-foreground">
                        Trailing 12-month supplier {activeMeta.label.toLowerCase()} vs target ({targetValue}
                        {activeMeta.unit})
                    </p>
                </div>

                <div className="inline-flex items-center rounded-md border bg-muted/40 p-0.5 text-[11px] self-start sm:self-auto">
                    {(Object.keys(METRIC_META) as TrendMetric[]).map((key) => (
                        <button
                            key={key}
                            type="button"
                            onClick={() => onMetricChange(key)}
                            className={`rounded-sm px-2 py-1 font-medium transition-colors ${
                                metric === key
                                    ? "bg-background text-foreground shadow-2xs"
                                    : "text-muted-foreground hover:text-foreground"
                            }`}
                        >
                            {METRIC_META[key].label}
                        </button>
                    ))}
                </div>
            </div>

            {!hasAnyValue ? (
                <div className="flex flex-1 min-h-[250px] items-center justify-center rounded-lg border border-dashed text-xs text-muted-foreground">
                    No monthly trend data available for the selected filters.
                </div>
            ) : (
                <div className="h-[250px] w-full flex-1">
                    <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={data} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                            <defs>
                                <linearGradient id="supplierKpiFill" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="5%" stopColor={activeMeta.color} stopOpacity={0.25} />
                                    <stop offset="95%" stopColor={activeMeta.color} stopOpacity={0} />
                                </linearGradient>
                            </defs>
                            <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                            <XAxis
                                dataKey="monthLabel"
                                tick={{ fontSize: 11 }}
                                className="fill-muted-foreground"
                                tickLine={false}
                                axisLine={false}
                            />
                            <YAxis
                                tick={{ fontSize: 11 }}
                                className="fill-muted-foreground"
                                tickLine={false}
                                axisLine={false}
                                domain={metric === "leadTime" ? [0, "auto"] : [0, 100]}
                            />
                            <Tooltip
                                contentStyle={{
                                    fontSize: "12px",
                                    borderRadius: "8px",
                                    borderColor: "hsl(var(--border))",
                                    backgroundColor: "hsl(var(--card))",
                                    color: "hsl(var(--foreground))"
                                }}
                                formatter={(value: unknown) => {
                                    if (value === null || value === undefined) return ["No Data", activeMeta.label];
                                    const num = Number(value);
                                    return [
                                        `${Number.isFinite(num) ? num.toFixed(1) : value}${activeMeta.unit}`,
                                        activeMeta.label
                                    ];
                                }}
                            />
                            <ReferenceLine
                                y={targetValue}
                                stroke="#64748b"
                                strokeDasharray="5 5"
                                label={{
                                    value: `Target ${targetValue}${activeMeta.unit}`,
                                    position: "insideTopRight",
                                    fontSize: 10,
                                    fill: "#64748b"
                                }}
                            />
                            <Area
                                type="monotone"
                                dataKey={activeMeta.dataKey}
                                stroke={activeMeta.color}
                                strokeWidth={2.5}
                                fillOpacity={1}
                                fill="url(#supplierKpiFill)"
                                connectNulls
                            />
                        </AreaChart>
                    </ResponsiveContainer>
                </div>
            )}

            <div className="mt-3 flex items-center justify-between border-t pt-2.5 text-[11px] text-muted-foreground">
                <div className="flex items-center gap-3">
                    <span className="inline-flex items-center gap-1.5">
                        <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: activeMeta.color }}
                        />
                        {activeMeta.label}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                        <span className="h-0.5 w-3 border-t border-dashed border-slate-500" />
                        Target ({targetValue}
                        {activeMeta.unit})
                    </span>
                </div>
                <span>12-month window</span>
            </div>
        </div>
    );
}
