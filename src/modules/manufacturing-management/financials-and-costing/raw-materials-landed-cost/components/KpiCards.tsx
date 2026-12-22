"use client";

import React from "react";
import { motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, Package, TrendingUp } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { KpiMetrics } from "../types";
import { formatPercent } from "../utils/format";
import { parseDecimalStrict } from "../utils/median";

interface KpiCardsProps {
    kpis: KpiMetrics | null;
    productTypes: Array<{ id: number; name: string }>;
    isLoading: boolean;
    underThreeFiltered: boolean;
    onClearUnderThree: () => void;
    onToggleUnderThree: () => void;
}

export function KpiCards({
    kpis,
    productTypes,
    isLoading,
    underThreeFiltered,
    onClearUnderThree,
    onToggleUnderThree,
}: KpiCardsProps) {
    const productTypeSummary =
        productTypes
            .map((t) => t.name)
            .filter((name) => name && name !== "-")
            .join(" & ") || "-";

    if (isLoading && !kpis) {
        return (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {[0, 1, 2, 3].map((idx) => (
                    <div key={idx} className="rounded-xl border bg-card p-4 shadow-xs">
                        <Skeleton className="h-3.5 w-32" />
                        <Skeleton className="mt-3 h-7 w-20" />
                        <Skeleton className="mt-2.5 h-3 w-36" />
                    </div>
                ))}
            </div>
        );
    }

    const coverageNum = (() => {
        const dec = parseDecimalStrict(kpis?.coveragePct);
        if (!dec) return 0;
        return Math.max(0, Math.min(100, Number(dec.toFixed(0))));
    })();

    const multiCount = kpis?.multiQuoteItemCount ?? 0;

    return (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {/* Eligible Items */}
            {underThreeFiltered ? (
                <motion.button
                    type="button"
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.18, delay: 0 }}
                    onClick={onClearUnderThree}
                    className="flex h-full cursor-pointer flex-col justify-between rounded-xl border bg-card p-4 text-left shadow-xs transition-colors hover:border-sky-300 hover:bg-sky-50/30 dark:hover:bg-sky-950/20"
                >
                    <div className="flex w-full items-center justify-between gap-2">
                        <span className="text-xs font-medium text-muted-foreground">
                            Eligible RM / PKG Items
                        </span>
                        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-50 text-sky-600 dark:bg-sky-950/50 dark:text-sky-400">
                            <Package className="h-4 w-4" />
                        </span>
                    </div>
                    <span className="mt-2 text-2xl font-bold tracking-tight tabular-nums text-foreground">
                        {kpis ? kpis.eligibleItemCount : "-"}
                    </span>
                    <span className="mt-1.5 truncate text-xs text-muted-foreground">
                        {productTypeSummary} · Click to show all
                    </span>
                </motion.button>
            ) : (
                <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.18, delay: 0 }}
                    className="flex h-full flex-col justify-between rounded-xl border bg-card p-4 shadow-xs"
                >
                    <div className="flex w-full items-center justify-between gap-2">
                        <span className="text-xs font-medium text-muted-foreground">
                            Eligible RM / PKG Items
                        </span>
                        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-50 text-sky-600 dark:bg-sky-950/50 dark:text-sky-400">
                            <Package className="h-4 w-4" />
                        </span>
                    </div>
                    <span className="mt-2 text-2xl font-bold tracking-tight tabular-nums text-foreground">
                        {kpis ? kpis.eligibleItemCount : "-"}
                    </span>
                    <span className="mt-1.5 truncate text-xs text-muted-foreground">
                        {productTypeSummary}
                    </span>
                </motion.div>
            )}

            {/* Items with Active Quotes */}
            <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18, delay: 0.04 }}
                className="flex h-full flex-col justify-between rounded-xl border bg-card p-4 shadow-xs"
            >
                <div className="flex w-full items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                        Items with Active Quotes
                    </span>
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400">
                        <CheckCircle2 className="h-4 w-4" />
                    </span>
                </div>
                <div className="mt-2 flex items-baseline gap-2">
                    <span className="text-2xl font-bold tracking-tight tabular-nums text-foreground">
                        {kpis ? kpis.itemsWithActiveQuotesCount : "-"}
                    </span>
                    <span className="text-sm font-medium text-muted-foreground tabular-nums">
                        / {kpis ? kpis.eligibleItemCount : "-"}
                    </span>
                    <span className="text-xs font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">
                        {kpis?.coveragePct ? `${formatPercent(kpis.coveragePct, 0)} coverage` : "-"}
                    </span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${coverageNum}%` }}
                        transition={{ duration: 0.35, ease: "easeOut" }}
                        className="h-full rounded-full bg-emerald-500"
                    />
                </div>
            </motion.div>

            {/* Avg Supplier Spread % */}
            <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18, delay: 0.08 }}
                className="flex h-full flex-col justify-between rounded-xl border bg-card p-4 shadow-xs"
            >
                <div className="flex w-full items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                        Avg Supplier Spread %
                    </span>
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950/50 dark:text-indigo-400">
                        <TrendingUp className="h-4 w-4" />
                    </span>
                </div>
                <span className="mt-2 text-2xl font-bold tracking-tight tabular-nums text-foreground">
                    {kpis?.avgSupplierSpreadPct ? formatPercent(kpis.avgSupplierSpreadPct, 2) : "-"}
                </span>
                <span className="mt-1.5 truncate text-xs text-muted-foreground">
                    {multiCount > 0
                        ? `across ${multiCount} multi-quote ${multiCount === 1 ? "item" : "items"}`
                        : "no multi-quote items yet"}
                </span>
            </motion.div>

            {/* Items with < 3 Suppliers (Interactive Quick Filter) */}
            <motion.button
                type="button"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18, delay: 0.12 }}
                onClick={onToggleUnderThree}
                className={cn(
                    "group flex h-full flex-col justify-between rounded-xl border p-4 text-left shadow-xs transition-all",
                    underThreeFiltered
                        ? "border-amber-500 bg-amber-50/70 ring-2 ring-amber-400/40 dark:bg-amber-950/30"
                        : "border-amber-200/80 bg-card hover:border-amber-400 hover:bg-amber-50/40 dark:border-amber-900/60 dark:hover:bg-amber-950/20"
                )}
            >
                <div className="flex w-full items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                        Items with &lt; 3 Suppliers
                    </span>
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-400">
                        <AlertTriangle className="h-4 w-4" />
                    </span>
                </div>
                <span className="mt-2 text-2xl font-bold tracking-tight tabular-nums text-amber-700 dark:text-amber-300">
                    {kpis ? kpis.itemsUnderThreeSuppliersCount : "-"}
                </span>
                <span className="mt-1.5 text-xs font-medium text-amber-700 transition-transform group-hover:translate-x-0.5 dark:text-amber-300">
                    {underThreeFiltered ? "Filtered · Click to clear" : "Click to filter →"}
                </span>
            </motion.button>
        </div>
    );
}
