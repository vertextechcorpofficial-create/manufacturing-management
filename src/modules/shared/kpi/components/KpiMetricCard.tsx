"use client";

import React from "react";
import { motion } from "framer-motion";
import {
    AlertTriangle,
    ArrowDownRight,
    ArrowUpRight,
    CheckCircle2,
    Clock,
    Info,
    Minus,
    XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useTimeZone } from "@/providers/TimeZoneProvider";
import type { KpiCardResult, KpiCardStatus } from "../types";

const STATUS_STYLES: Record<
    KpiCardStatus,
    {
        badge: string;
        border: string;
        accent: string;
        icon: React.ComponentType<{ className?: string }>;
    }
> = {
    achieved: {
        badge: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60",
        border: "hover:border-emerald-300 dark:hover:border-emerald-700/70",
        accent: "bg-emerald-500",
        icon: CheckCircle2,
    },
    warning: {
        badge: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60",
        border: "hover:border-amber-300 dark:hover:border-amber-700/70",
        accent: "bg-amber-500",
        icon: AlertTriangle,
    },
    missed: {
        badge: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60",
        border: "hover:border-rose-300 dark:hover:border-rose-700/70",
        accent: "bg-rose-500",
        icon: XCircle,
    },
    provisional: {
        badge: "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800/60",
        border: "hover:border-sky-300 dark:hover:border-sky-700/70",
        accent: "bg-sky-500",
        icon: Clock,
    },
    not_configured: {
        badge: "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-900/60 dark:text-slate-300 dark:border-slate-700",
        border: "hover:border-slate-300 dark:hover:border-slate-700",
        accent: "bg-slate-400",
        icon: Minus,
    },
    no_data: {
        badge: "bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-900/60 dark:text-slate-400 dark:border-slate-700",
        border: "hover:border-slate-300 dark:hover:border-slate-700",
        accent: "bg-slate-300",
        icon: Minus,
    },
};

interface KpiMetricCardProps {
    kpi: KpiCardResult;
    index?: number;
    onSelect?: (kpi: KpiCardResult) => void;
    compact?: boolean;
}

export function KpiMetricCard({ kpi, index = 0, onSelect, compact = false }: KpiMetricCardProps) {
    const { formatDateTime } = useTimeZone();
    const style = STATUS_STYLES[kpi.status];
    const StatusIcon = style.icon;

    const trendColor =
        kpi.trendIsFavorable === true
            ? "text-emerald-600 dark:text-emerald-400"
            : kpi.trendIsFavorable === false
              ? "text-rose-600 dark:text-rose-400"
              : "text-muted-foreground";

    return (
        <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
                duration: 0.28,
                delay: Math.min(index * 0.04, 0.32),
                ease: [0.22, 1, 0.36, 1],
            }}
            whileHover={onSelect ? { y: -2 } : undefined}
            className="h-full"
        >
            <Card
                onClick={() => onSelect?.(kpi)}
                className={cn(
                    "relative h-full overflow-hidden border shadow-xs transition-colors",
                    onSelect && "cursor-pointer",
                    style.border
                )}
            >
                <div className={cn("absolute inset-x-0 top-0 h-1", style.accent)} />
                <CardHeader className={cn("pb-2 pt-4", compact ? "px-4" : "px-5")}>
                    <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                    {kpi.kpiCode}
                                </span>
                                {kpi.isMotherKpi && (
                                    <Badge variant="secondary" className="h-4 px-1.5 text-[9px] font-semibold">
                                        Mother KPI
                                    </Badge>
                                )}
                                {kpi.scopeNote && (
                                    <Badge
                                        variant="outline"
                                        className="h-4 px-1.5 text-[9px] font-normal text-muted-foreground"
                                    >
                                        {kpi.scopeNote}
                                    </Badge>
                                )}
                            </div>
                            <CardTitle className="text-sm font-semibold leading-snug line-clamp-2">
                                {kpi.displayName}
                            </CardTitle>
                        </div>

                        <TooltipProvider delayDuration={150}>
                            <Tooltip>
                                <TooltipTrigger asChild>
                                    <button
                                        type="button"
                                        onClick={(e) => e.stopPropagation()}
                                        aria-label={`View formula for ${kpi.displayName}`}
                                        className="mt-0.5 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors shrink-0"
                                    >
                                        <Info className="h-3.5 w-3.5" />
                                    </button>
                                </TooltipTrigger>
                                <TooltipContent
                                    side="top"
                                    className="max-w-xs space-y-1.5 p-3 text-xs leading-relaxed"
                                >
                                    <p className="font-semibold">{kpi.displayName}</p>
                                    <p className="text-muted-foreground">{kpi.formulaDisplay}</p>
                                    <p className="text-[10px] text-muted-foreground/80">
                                        Sources: {kpi.sourceMappingLabel}
                                    </p>
                                </TooltipContent>
                            </Tooltip>
                        </TooltipProvider>
                    </div>
                </CardHeader>

                <CardContent className={cn("space-y-3 pb-4", compact ? "px-4" : "px-5")}>
                    <div className="flex items-end justify-between gap-2">
                        <motion.div
                            key={`${kpi.calculationKey}-${kpi.formattedActual}`}
                            initial={{ opacity: 0.4, y: 3 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.22 }}
                            className="text-2xl font-bold tracking-tight tabular-nums"
                        >
                            {kpi.formattedActual}
                        </motion.div>

                        <Badge
                            variant="outline"
                            className={cn("gap-1 text-[10px] font-semibold shrink-0", style.badge)}
                        >
                            <StatusIcon className="h-3 w-3" />
                            {kpi.statusLabel}
                        </Badge>
                    </div>

                    <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted/40 px-2.5 py-2 text-[11px]">
                        <div className="min-w-0">
                            <span className="block text-[10px] text-muted-foreground">Target</span>
                            <span className="font-semibold tabular-nums truncate block">
                                {kpi.formattedTarget}
                            </span>
                        </div>
                        <div className="min-w-0 text-right">
                            <span className="block text-[10px] text-muted-foreground">Variance</span>
                            <span className="font-semibold tabular-nums truncate block">
                                {kpi.formattedVariance}
                            </span>
                        </div>
                    </div>

                    {kpi.subMetrics && kpi.subMetrics.length > 0 && (
                        <div className="space-y-1 border-t pt-2">
                            {kpi.subMetrics.map((sub) => (
                                <div
                                    key={sub.label}
                                    className="flex items-center justify-between gap-2 text-[11px]"
                                >
                                    <span className="text-muted-foreground truncate">{sub.label}</span>
                                    <span className="font-medium tabular-nums shrink-0">
                                        {sub.formattedValue}
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}

                    <div className="flex items-center justify-between gap-2 border-t pt-2 text-[11px] text-muted-foreground">
                        <div className={cn("flex items-center gap-1 font-medium", trendColor)}>
                            {kpi.trendDirection === "up" && <ArrowUpRight className="h-3.5 w-3.5" />}
                            {kpi.trendDirection === "down" && <ArrowDownRight className="h-3.5 w-3.5" />}
                            {kpi.trendDirection === "flat" && <Minus className="h-3.5 w-3.5" />}
                            <span className="tabular-nums">
                                {kpi.formattedPrevious !== "-" ? `Prev: ${kpi.formattedPrevious}` : "Prev: -"}
                            </span>
                        </div>
                        <span className="truncate text-[10px]">
                            {kpi.ownerName ? kpi.ownerName : "Unassigned"}
                        </span>
                    </div>

                    <div className="flex items-center justify-between text-[10px] text-muted-foreground/80">
                        <span>{kpi.frequency}</span>
                        <span className="truncate">
                            Updated {formatDateTime(kpi.dataFreshnessUtc)}
                        </span>
                    </div>
                </CardContent>
            </Card>
        </motion.div>
    );
}
