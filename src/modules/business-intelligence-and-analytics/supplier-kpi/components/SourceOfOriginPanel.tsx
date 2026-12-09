"use client";

import React from "react";
import { AlertCircle, Globe2 } from "lucide-react";
import type {
    OriginBreakdownItem,
    OriginMetric
} from "@/modules/business-intelligence-and-analytics/supplier-kpi/types";

interface SourceOfOriginPanelProps {
    items: OriginBreakdownItem[];
    metric: OriginMetric;
    selectedCountry: string;
    totalSuppliers: number;
    onMetricChange: (metric: OriginMetric) => void;
    onCountryClick: (country: string) => void;
}

const METRIC_LABELS: Record<OriginMetric, string> = {
    suppliers: "Suppliers",
    receiptQty: "Receipt Qty",
    poValue: "PO Value"
};

function formatValue(item: OriginBreakdownItem, metric: OriginMetric): string {
    if (metric === "receiptQty") {
        return item.receiptQty.toLocaleString("en-US", { maximumFractionDigits: 0 });
    }
    if (metric === "poValue") {
        return `₱${item.poValue.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
    }
    return String(item.supplierCount);
}

export function SourceOfOriginPanel({
    items,
    metric,
    selectedCountry,
    totalSuppliers,
    onMetricChange,
    onCountryClick
}: SourceOfOriginPanelProps) {
    const maxVal = Math.max(
        1,
        ...items.map((item) =>
            metric === "receiptQty"
                ? item.receiptQty
                : metric === "poValue"
                ? item.poValue
                : item.supplierCount
        )
    );

    const unverifiedCount = items
        .filter((i) => !i.isVerified)
        .reduce((sum, i) => sum + i.supplierCount, 0);

    return (
        <div className="h-full rounded-xl border bg-card p-4 shadow-2xs flex flex-col">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between mb-3">
                <div>
                    <div className="flex items-center gap-1.5">
                        <Globe2 className="h-4 w-4 text-primary" />
                        <h3 className="text-sm font-semibold text-foreground">Source of Origin</h3>
                    </div>
                    <p className="text-xs text-muted-foreground">
                        Approved supplier origin • Click a country to filter registry
                    </p>
                </div>

                <div className="inline-flex items-center rounded-md border bg-muted/40 p-0.5 text-[11px] self-start sm:self-auto">
                    {(Object.keys(METRIC_LABELS) as OriginMetric[]).map((key) => (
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
                            {METRIC_LABELS[key]}
                        </button>
                    ))}
                </div>
            </div>

            {items.length === 0 ? (
                <div className="flex flex-1 min-h-[250px] items-center justify-center rounded-lg border border-dashed text-xs text-muted-foreground">
                    No origin data for selected filters.
                </div>
            ) : (
                <div className="h-[250px] flex-1 space-y-2.5 overflow-y-auto pr-1">
                    {items.map((item) => {
                        const rawVal =
                            metric === "receiptQty"
                                ? item.receiptQty
                                : metric === "poValue"
                                ? item.poValue
                                : item.supplierCount;
                        const widthPct = Math.max(4, (rawVal / maxVal) * 100);
                        const isSelected = selectedCountry === item.country;

                        return (
                            <button
                                key={item.country}
                                type="button"
                                onClick={() => onCountryClick(item.country)}
                                className={`w-full text-left rounded-lg border p-2 transition-colors ${
                                    isSelected
                                        ? "border-primary bg-primary/5"
                                        : "border-transparent hover:bg-muted/50"
                                }`}
                            >
                                <div className="flex items-center justify-between gap-2 text-xs mb-1">
                                    <span className="flex items-center gap-1.5 font-medium text-foreground truncate">
                                        {!item.isVerified && (
                                            <AlertCircle
                                                className="h-3.5 w-3.5 text-amber-500 shrink-0"
                                                aria-label="Unverified origin"
                                            />
                                        )}
                                        <span className="truncate">{item.country}</span>
                                        {item.isConcentrated && (
                                            <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                                                High Conc.
                                            </span>
                                        )}
                                    </span>
                                    <span className="shrink-0 font-semibold text-foreground tabular-nums">
                                        {formatValue(item, metric)}{" "}
                                        <span className="font-normal text-muted-foreground">
                                            ({item.sharePct.toFixed(1)}%)
                                        </span>
                                    </span>
                                </div>
                                <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                                    <div
                                        className={`h-full rounded-full transition-all ${
                                            !item.isVerified
                                                ? "bg-amber-500"
                                                : item.isConcentrated
                                                ? "bg-blue-600 dark:bg-blue-400"
                                                : "bg-emerald-500"
                                        }`}
                                        style={{ width: `${widthPct}%` }}
                                    />
                                </div>
                            </button>
                        );
                    })}
                </div>
            )}

            <div className="mt-3 flex items-center justify-between border-t pt-2.5 text-[11px] text-muted-foreground">
                <span>
                    {items.length} origin{items.length === 1 ? "" : "s"} • {totalSuppliers} supplier
                    {totalSuppliers === 1 ? "" : "s"}
                </span>
                <span>
                    {unverifiedCount > 0 ? `${unverifiedCount} unverified` : "All origins verified"}
                </span>
            </div>
        </div>
    );
}
