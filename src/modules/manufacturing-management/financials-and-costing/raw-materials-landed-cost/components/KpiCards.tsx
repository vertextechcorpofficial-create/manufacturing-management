"use client";

import React from "react";
import { motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, ClipboardList, FileSpreadsheet, Layers } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { formatPhp } from "../utils/format";
import type { KpiSummary } from "../types";

interface KpiCardsProps {
    kpis: KpiSummary | null;
    driftThresholdPct: number;
    loading: boolean;
}

export function KpiCards({ kpis, driftThresholdPct, loading }: KpiCardsProps) {
    const cards = [
        {
            label: "Finalized Purchase Orders",
            value: kpis ? kpis.finalizedSheetCount.toLocaleString("en-PH") : "-",
            sub: "With materials or packaging",
            icon: FileSpreadsheet,
            accent: "bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300",
            borderAccent: "border-t-blue-500",
        },
        {
            label: "Materials Landed Total",
            value: kpis ? formatPhp(kpis.rmPkgLandedTotalPhp, 2) : "-",
            sub: "Finalized receipts (PHP)",
            icon: Layers,
            accent: "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300",
            borderAccent: "border-t-indigo-500",
        },
        {
            label: "Items with Posted Cost",
            value: kpis ? kpis.itemsWithReferenceCount.toLocaleString("en-PH") : "-",
            sub: "From Posted / Finalized sheets",
            icon: CheckCircle2,
            accent: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300",
            borderAccent: "border-t-emerald-500",
        },
        {
            label: `Latest PO Price Alerts (>${driftThresholdPct}%)`,
            value:
                kpis && kpis.driftingItemCount !== null
                    ? kpis.driftingItemCount.toLocaleString("en-PH")
                    : "-",
            sub:
                kpis && kpis.driftingItemCount === null
                    ? "Post a cost sheet to monitor alerts"
                    : "Latest PO landed vs. posted cost",
            icon: AlertTriangle,
            accent: "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300",
            borderAccent: "border-t-amber-500",
        },
        {
            label: "Pending Cost Sheets",
            value: kpis ? kpis.pendingSheetCount.toLocaleString("en-PH") : "-",
            sub: "Draft, Review, Approval, Approved",
            icon: ClipboardList,
            accent: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
            borderAccent: "border-t-slate-400",
        },
    ];

    return (
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
            {cards.map((card, index) => {
                const Icon = card.icon;
                return (
                    <motion.div
                        key={card.label}
                        initial={{ opacity: 0, y: -8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.18, delay: index * 0.04, ease: "easeOut" }}
                        className={`flex items-start gap-3 rounded-xl border border-t-2 ${card.borderAccent} bg-card p-4 shadow-xs transition-shadow hover:shadow-sm`}
                    >
                        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${card.accent}`}>
                            <Icon className="h-5 w-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-medium text-muted-foreground">{card.label}</p>
                            {loading && !kpis ? (
                                <Skeleton className="mt-1.5 h-6 w-24" />
                            ) : (
                                <p className="mt-0.5 truncate text-lg font-bold tracking-tight text-foreground tabular-nums">
                                    {card.value}
                                </p>
                            )}
                            <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{card.sub}</p>
                        </div>
                    </motion.div>
                );
            })}
        </div>
    );
}
