"use client";

import React from "react";
import {
    CartesianGrid,
    Legend,
    Line,
    LineChart,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from "recharts";
import { Skeleton } from "@/components/ui/skeleton";
import { formatInZone } from "@/lib/datetime";
import { formatPhp } from "../utils/format";
import type { ItemTrendPoint } from "../types";

interface ItemTrendChartProps {
    points: ItemTrendPoint[];
    loading: boolean;
    timeZone: string | null;
}

export function ItemTrendChart({ points, loading, timeZone }: ItemTrendChartProps) {
    if (loading) {
        return <Skeleton className="h-52 w-full rounded-lg" />;
    }

    if (points.length === 0) {
        return (
            <div className="flex h-40 items-center justify-center rounded-lg border border-dashed text-xs text-muted-foreground">
                No historical finalized prices available for this item.
            </div>
        );
    }

    const chartData = points.map((p) => {
        const displayDate = formatInZone(p.finalizedAtUtc, timeZone);
        return {
            label: displayDate !== "-" ? displayDate.slice(0, 10) : "-",
            fullDate: displayDate,
            poNo: p.purchaseOrderNo,
            supplier: p.supplierName,
            landedCost: Number(p.landedUnitCost),
            purchaseCost: Number(p.purchaseUnitCost),
            landedCostRaw: p.landedUnitCost,
            purchaseCostRaw: p.purchaseUnitCost,
        };
    });

    return (
        <div className="rounded-lg border bg-card p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                    <h4 className="text-xs font-semibold text-foreground">
                        All-Time Landed vs. Purchase Unit Cost Trend
                    </h4>
                    <p className="text-[11px] text-muted-foreground">
                        All eligible finalized receipts across all dates ({points.length} data point
                        {points.length === 1 ? "" : "s"}, separate from the selected window).
                    </p>
                </div>
            </div>
            <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData} margin={{ top: 8, right: 16, left: 4, bottom: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                        <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                        <YAxis
                            tick={{ fontSize: 11 }}
                            tickFormatter={(v) => `₱${Number(v).toLocaleString("en-PH")}`}
                            width={76}
                        />
                        <Tooltip
                            formatter={(val: unknown, name: unknown) => [
                                formatPhp(typeof val === "number" || typeof val === "string" ? val : null, 4),
                                String(name || ""),
                            ]}
                            labelFormatter={(_label, payload) => {
                                const first = payload?.[0]?.payload as
                                    | { fullDate?: string; poNo?: string; supplier?: string }
                                    | undefined;
                                if (!first) return "";
                                return `${first.fullDate} • ${first.poNo} (${first.supplier})`;
                            }}
                        />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Line
                            type="monotone"
                            dataKey="landedCost"
                            name="Final Landed Unit Cost"
                            stroke="#1d4ed8"
                            strokeWidth={2}
                            dot={{ r: 3.5 }}
                            activeDot={{ r: 5 }}
                        />
                        <Line
                            type="monotone"
                            dataKey="purchaseCost"
                            name="Purchase Unit Cost"
                            stroke="#64748b"
                            strokeWidth={1.75}
                            strokeDasharray="4 4"
                            dot={{ r: 3 }}
                        />
                    </LineChart>
                </ResponsiveContainer>
            </div>
        </div>
    );
}
