"use client";

import React from "react";
import {
    AlertTriangle,
    CheckCircle2,
    Clock,
    PackageCheck,
    TrendingDown,
    TrendingUp
} from "lucide-react";
import type {
    KpiSummaryMetrics,
    LeadTimeMode,
    SupplierKpiFilters,
    SupplierKpiPolicyConfig,
    SupplierKpiStatus,
    SupplierTendency
} from "@/modules/business-intelligence-and-analytics/supplier-kpi/types";

interface KpiSummaryCardsProps {
    summary: KpiSummaryMetrics;
    policy: SupplierKpiPolicyConfig;
    filters: SupplierKpiFilters;
    leadTimeMode: LeadTimeMode;
    onStatusFilterToggle: (status: "all" | SupplierKpiStatus) => void;
    onTendencyFilterToggle: (tendency: "all" | SupplierTendency) => void;
}

export function KpiSummaryCards({
    summary,
    policy,
    filters,
    leadTimeMode,
    onStatusFilterToggle,
    onTendencyFilterToggle
}: KpiSummaryCardsProps) {
    const formatDelta = (
        delta: number | null,
        unit: string,
        lowerIsBetter = false
    ): { text: string; good: boolean | null } => {
        if (delta === null) return { text: "No prior period baseline", good: null };
        if (Math.abs(delta) < 0.05) return { text: "No change vs prior period", good: true };
        const arrow = delta > 0 ? "↑" : "↓";
        const good = lowerIsBetter ? delta < 0 : delta > 0;
        return { text: `${arrow} ${Math.abs(delta).toFixed(1)}${unit} vs prior period`, good };
    };

    const leadDelta = formatDelta(summary.leadTimeDeltaDays, "d", true);
    const fillDelta = formatDelta(summary.fulfillmentDeltaPct, "%", false);
    const otdDelta = formatDelta(summary.otdDeltaPct, "%", false);

    const fillOnTarget =
        summary.avgFulfillmentPct !== null &&
        summary.avgFulfillmentPct >= policy.targets.fulfillmentPct;
    const otdOnTarget =
        summary.avgOtdPct !== null && summary.avgOtdPct >= policy.targets.otdPct;

    return (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            {/* 1. Average Lead Time */}
            <div className="group rounded-xl border border-t-2 border-t-blue-500 bg-card p-4 shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md hover:border-blue-500/50 hover:bg-blue-500/[0.03]">
                <div className="flex items-center justify-between pb-1.5">
                    <span className="text-xs font-semibold text-muted-foreground group-hover:text-foreground transition-colors">
                        Avg. Lead Time
                    </span>
                    <div className="flex h-7 w-7 items-center justify-center rounded-md bg-blue-500/15 text-blue-600 dark:text-blue-400 transition-transform duration-200 group-hover:scale-105">
                        <Clock className="h-4 w-4" />
                    </div>
                </div>
                <div className="text-xl font-bold tracking-tight text-blue-600 dark:text-blue-400">
                    {summary.avgLeadTimeDays !== null ? `${summary.avgLeadTimeDays.toFixed(1)} days` : "No Data"}
                </div>
                <div className="mt-1.5 text-[11px]">
                    <span
                        className={
                            leadDelta.good === null
                                ? "text-muted-foreground"
                                : leadDelta.good
                                ? "text-emerald-600 dark:text-emerald-400 font-medium"
                                : "text-destructive font-medium"
                        }
                    >
                        {leadDelta.text}
                    </span>
                </div>
                <div className="mt-1 text-[10px] text-muted-foreground">
                    Mode: {leadTimeMode === "working" ? "Working days (Mon–Fri)" : "Calendar days"}
                </div>
            </div>

            {/* 2. Fulfillment Percentage */}
            <div
                className={`group rounded-xl border border-t-2 bg-card p-4 shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md ${
                    fillOnTarget
                        ? "border-t-emerald-500 hover:border-emerald-500/50 hover:bg-emerald-500/[0.03]"
                        : "border-t-amber-500 hover:border-amber-500/50 hover:bg-amber-500/[0.03]"
                }`}
            >
                <div className="flex items-center justify-between pb-1.5">
                    <span className="text-xs font-semibold text-muted-foreground group-hover:text-foreground transition-colors">
                        Fulfillment %
                    </span>
                    <div
                        className={`flex h-7 w-7 items-center justify-center rounded-md transition-transform duration-200 group-hover:scale-105 ${
                            fillOnTarget
                                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                        }`}
                    >
                        <PackageCheck className="h-4 w-4" />
                    </div>
                </div>
                <div
                    className={`text-xl font-bold tracking-tight ${
                        fillOnTarget
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-amber-600 dark:text-amber-400"
                    }`}
                >
                    {summary.avgFulfillmentPct !== null ? `${summary.avgFulfillmentPct.toFixed(1)}%` : "No Data"}
                </div>
                <div className="mt-1.5 text-[11px]">
                    <span
                        className={
                            fillDelta.good === null
                                ? "text-muted-foreground"
                                : fillDelta.good
                                ? "text-emerald-600 dark:text-emerald-400 font-medium"
                                : "text-destructive font-medium"
                        }
                    >
                        {fillDelta.text}
                    </span>
                </div>
                <div className="mt-1 text-[10px] text-muted-foreground">
                    Target ≥ {policy.targets.fulfillmentPct}% accepted qty
                </div>
            </div>

            {/* 3. On-Time Delivery */}
            <div
                className={`group rounded-xl border border-t-2 bg-card p-4 shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md ${
                    otdOnTarget
                        ? "border-t-emerald-500 hover:border-emerald-500/50 hover:bg-emerald-500/[0.03]"
                        : "border-t-indigo-500 hover:border-indigo-500/50 hover:bg-indigo-500/[0.03]"
                }`}
            >
                <div className="flex items-center justify-between pb-1.5">
                    <span className="text-xs font-semibold text-muted-foreground group-hover:text-foreground transition-colors">
                        On-Time Delivery
                    </span>
                    <div
                        className={`flex h-7 w-7 items-center justify-center rounded-md transition-transform duration-200 group-hover:scale-105 ${
                            otdOnTarget
                                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                : "bg-indigo-500/15 text-indigo-600 dark:text-indigo-400"
                        }`}
                    >
                        <CheckCircle2 className="h-4 w-4" />
                    </div>
                </div>
                <div
                    className={`text-xl font-bold tracking-tight ${
                        otdOnTarget
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-indigo-600 dark:text-indigo-400"
                    }`}
                >
                    {summary.avgOtdPct !== null ? `${summary.avgOtdPct.toFixed(1)}%` : "No Data"}
                </div>
                <div className="mt-1.5 text-[11px]">
                    <span
                        className={
                            otdDelta.good === null
                                ? "text-muted-foreground"
                                : otdDelta.good
                                ? "text-emerald-600 dark:text-emerald-400 font-medium"
                                : "text-destructive font-medium"
                        }
                    >
                        {otdDelta.text}
                    </span>
                </div>
                <div className="mt-1 text-[10px] text-muted-foreground">
                    Target ≥ {policy.targets.otdPct}% on/before due date
                </div>
            </div>

            {/* 4. Improving Suppliers */}
            <button
                type="button"
                onClick={() =>
                    onTendencyFilterToggle(filters.tendency === "Improving" ? "all" : "Improving")
                }
                className={`group text-left rounded-xl border border-t-2 border-t-emerald-500 bg-card p-4 shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md hover:border-emerald-500/50 hover:bg-emerald-500/[0.04] cursor-pointer ${
                    filters.tendency === "Improving" ? "ring-2 ring-emerald-500 bg-emerald-500/[0.05]" : ""
                }`}
            >
                <div className="flex items-center justify-between pb-1.5">
                    <span className="text-xs font-semibold text-muted-foreground group-hover:text-foreground transition-colors">
                        Improving
                    </span>
                    <div className="flex h-7 w-7 items-center justify-center rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 transition-transform duration-200 group-hover:scale-105">
                        <TrendingUp className="h-4 w-4" />
                    </div>
                </div>
                <div className="text-xl font-bold tracking-tight text-emerald-600 dark:text-emerald-400">
                    {summary.improvingCount}
                </div>
                <div className="mt-1.5 text-[11px] text-muted-foreground">
                    Rolling 3-mo score up &gt; {policy.thresholds.tendencyTolerance} pts
                </div>
                <div className="mt-1 text-[10px] font-medium text-emerald-600/80 dark:text-emerald-400/80">
                    Click to filter improving
                </div>
            </button>

            {/* 5. Declining Suppliers */}
            <button
                type="button"
                onClick={() =>
                    onTendencyFilterToggle(filters.tendency === "Declining" ? "all" : "Declining")
                }
                className={`group text-left rounded-xl border border-t-2 border-t-amber-500 bg-card p-4 shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md hover:border-amber-500/50 hover:bg-amber-500/[0.04] cursor-pointer ${
                    filters.tendency === "Declining" ? "ring-2 ring-amber-500 bg-amber-500/[0.05]" : ""
                }`}
            >
                <div className="flex items-center justify-between pb-1.5">
                    <span className="text-xs font-semibold text-muted-foreground group-hover:text-foreground transition-colors">
                        Declining
                    </span>
                    <div className="flex h-7 w-7 items-center justify-center rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-400 transition-transform duration-200 group-hover:scale-105">
                        <TrendingDown className="h-4 w-4" />
                    </div>
                </div>
                <div className="text-xl font-bold tracking-tight text-amber-600 dark:text-amber-400">
                    {summary.decliningCount}
                </div>
                <div className="mt-1.5 text-[11px] text-muted-foreground">
                    Rolling 3-mo score down &gt; {policy.thresholds.tendencyTolerance} pts
                </div>
                <div className="mt-1 text-[10px] font-medium text-amber-600/80 dark:text-amber-400/80">
                    Click to filter declining
                </div>
            </button>

            {/* 6. Suppliers at Risk */}
            <button
                type="button"
                onClick={() =>
                    onStatusFilterToggle(filters.status === "At Risk" ? "all" : "At Risk")
                }
                className={`group text-left rounded-xl border border-t-2 border-t-destructive bg-card p-4 shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md hover:border-destructive/50 hover:bg-destructive/[0.04] cursor-pointer ${
                    filters.status === "At Risk" ? "ring-2 ring-destructive bg-destructive/[0.05]" : ""
                }`}
            >
                <div className="flex items-center justify-between pb-1.5">
                    <span className="text-xs font-semibold text-muted-foreground group-hover:text-foreground transition-colors">
                        Suppliers at Risk
                    </span>
                    <div className="flex h-7 w-7 items-center justify-center rounded-md bg-destructive/15 text-destructive transition-transform duration-200 group-hover:scale-105">
                        <AlertTriangle className="h-4 w-4" />
                    </div>
                </div>
                <div className="text-xl font-bold tracking-tight text-destructive">
                    {summary.atRiskCount}
                </div>
                <div className="mt-1.5 text-[11px] text-muted-foreground">
                    Score &lt; {policy.thresholds.watchlistMin} or critical breach
                </div>
                <div className="mt-1 text-[10px] font-medium text-muted-foreground">
                    Preferred: {summary.preferredCount} • Watch: {summary.watchlistCount}
                </div>
            </button>
        </div>
    );
}
