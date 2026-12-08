"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
    AlertCircle,
    AlertTriangle,
    ArrowRight,
    Filter,
    Info,
    RefreshCw,
    RotateCcw,
    Settings2,
} from "lucide-react";
import {
    Bar,
    BarChart,
    CartesianGrid,
    Cell,
    Legend,
    Pie,
    PieChart,
    ResponsiveContainer,
    Tooltip as RechartsTooltip,
    XAxis,
    YAxis,
} from "recharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
    Tooltip as UiTooltip,
    TooltipContent as UiTooltipContent,
    TooltipProvider as UiTooltipProvider,
    TooltipTrigger as UiTooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useTimeZone } from "@/providers/TimeZoneProvider";
import { KpiComboboxFilter } from "@/modules/shared/kpi/components/KpiComboboxFilter";
import { WrappedAxisTick, getAxisHeight } from "@/modules/shared/kpi/components/WrappedAxisTick";
import type { ComboboxOption, KpiCardResult, KpiCardStatus } from "@/modules/shared/kpi/types";
import { useSgaDashboard } from "./hooks/useSgaDashboard";

const CURRENT_YEAR_NUM = new Date().getFullYear();

const YEAR_OPTIONS: ComboboxOption[] = [
    { value: String(CURRENT_YEAR_NUM), label: String(CURRENT_YEAR_NUM) },
    { value: String(CURRENT_YEAR_NUM - 1), label: String(CURRENT_YEAR_NUM - 1) },
    { value: String(CURRENT_YEAR_NUM - 2), label: String(CURRENT_YEAR_NUM - 2) },
];

const MONTH_OPTIONS: ComboboxOption[] = [
    { value: "all", label: "All months" },
    { value: "1", label: "January" },
    { value: "2", label: "February" },
    { value: "3", label: "March" },
    { value: "4", label: "April" },
    { value: "5", label: "May" },
    { value: "6", label: "June" },
    { value: "7", label: "July" },
    { value: "8", label: "August" },
    { value: "9", label: "September" },
    { value: "10", label: "October" },
    { value: "11", label: "November" },
    { value: "12", label: "December" },
];

const DEPARTMENT_OPTIONS: ComboboxOption[] = [
    { value: "all", label: "All departments" },
    { value: "MANUFACTURING", label: "Manufacturing (All)" },
    { value: "RND", label: "R&D (All)" },
    { value: "Production", label: "Production" },
    { value: "Engineering & Maintenance", label: "Engineering & Maintenance" },
    { value: "Manufacturing Admin", label: "Manufacturing Admin" },
    { value: "Warehouse & Fulfillment", label: "Warehouse & Fulfillment" },
    { value: "QA & R&D", label: "QA & R&D" },
    { value: "QC & R&D", label: "QC & R&D" },
];

const HEALTH_COLORS = [
    { key: "achieved", label: "Achieved", color: "#10b981" },
    { key: "warning", label: "Near Target", color: "#f59e0b" },
    { key: "missed", label: "Missed", color: "#ef4444" },
    { key: "notConfigured", label: "Target Not Set", color: "#94a3b8" },
    { key: "noData", label: "No Data", color: "#cbd5e1" },
] as const;

function getStatusVisuals(status: KpiCardStatus): {
    textClass: string;
    barClass: string;
    trackClass: string;
    strokeHex: string;
    badgeClass: string;
} {
    switch (status) {
        case "achieved":
            return {
                textClass: "text-emerald-600 dark:text-emerald-400",
                barClass: "bg-emerald-500",
                trackClass: "bg-emerald-100 dark:bg-emerald-950/60",
                strokeHex: "#10b981",
                badgeClass:
                    "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300",
            };
        case "warning":
        case "provisional":
            return {
                textClass: "text-amber-600 dark:text-amber-400",
                barClass: "bg-amber-500",
                trackClass: "bg-amber-100 dark:bg-amber-950/60",
                strokeHex: "#f59e0b",
                badgeClass:
                    "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300",
            };
        case "missed":
            return {
                textClass: "text-orange-600 dark:text-orange-400",
                barClass: "bg-orange-500",
                trackClass: "bg-orange-100 dark:bg-orange-950/60",
                strokeHex: "#ea580c",
                badgeClass:
                    "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-300",
            };
        default:
            return {
                textClass: "text-muted-foreground",
                barClass: "bg-muted-foreground/30",
                trackClass: "bg-muted",
                strokeHex: "#cbd5e1",
                badgeClass: "border-border bg-muted/50 text-muted-foreground",
            };
    }
}

function computeProgressPercent(kpi: KpiCardResult): number {
    if (kpi.actualValue === null || kpi.status === "no_data") {
        return 0;
    }
    if (kpi.unit === "%") {
        return Math.max(0, Math.min(100, kpi.actualValue));
    }
    const target = kpi.targetValue ?? kpi.baselineValue;
    if (target !== null && target > 0) {
        if (kpi.direction === "LOWER_IS_BETTER") {
            if (kpi.actualValue <= 0) return 100;
            if (kpi.actualValue <= target) return 100;
            return Math.max(12, Math.min(100, (target / kpi.actualValue) * 100));
        }
        return Math.max(0, Math.min(100, (kpi.actualValue / target) * 100));
    }
    return kpi.actualValue > 0 ? 100 : 0;
}

function formatCompactStatusLabel(kpi: KpiCardResult): string {
    if (kpi.status === "no_data") return "No data reported";
    if (kpi.status === "not_configured") return "Target not set";
    return kpi.statusLabel;
}

function CircularScoreRing({
    percent,
    label,
    strokeHex,
}: {
    percent: number;
    label: string;
    strokeHex: string;
}) {
    const size = 82;
    const strokeWidth = 8;
    const radius = (size - strokeWidth) / 2;
    const circumference = 2 * Math.PI * radius;
    const clamped = Math.max(0, Math.min(100, percent));
    const offset = circumference - (clamped / 100) * circumference;

    return (
        <div className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
            <svg width={size} height={size} className="-rotate-90">
                <circle
                    cx={size / 2}
                    cy={size / 2}
                    r={radius}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={strokeWidth}
                    className="text-muted/60"
                />
                <circle
                    cx={size / 2}
                    cy={size / 2}
                    r={radius}
                    fill="none"
                    stroke={strokeHex}
                    strokeWidth={strokeWidth}
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={offset}
                    className="transition-all duration-500 ease-out"
                />
            </svg>
            <span className="absolute text-xs font-bold tabular-nums text-foreground">
                {label}
            </span>
        </div>
    );
}

function MotherKpiSpotlight({
    eyebrow,
    kpi,
    href,
    linkLabel,
}: {
    eyebrow: string;
    kpi: KpiCardResult | null;
    href: string;
    linkLabel: string;
}) {
    const status: KpiCardStatus = kpi?.status ?? "no_data";
    const visuals = getStatusVisuals(status);
    const pct = kpi ? computeProgressPercent(kpi) : 0;
    const displayValue = kpi && kpi.actualValue !== null ? kpi.formattedActual : "--";
    const statusBadgeText =
        !kpi || kpi.status === "no_data"
            ? "No data reported"
            : kpi.status === "achieved"
              ? `Meets ${kpi.formattedTarget} target`
              : kpi.status === "warning"
                ? `Near ${kpi.formattedTarget} target`
                : kpi.status === "missed"
                  ? `Below ${kpi.formattedTarget} target`
                  : kpi.statusLabel;

    return (
        <div className="rounded-xl border bg-background p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
                <div className="space-y-1.5 min-w-0">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block">
                        {eyebrow}
                    </span>
                    <div className="flex items-baseline gap-1.5 flex-wrap">
                        <span className={cn("text-3xl font-extrabold tabular-nums tracking-tight", visuals.textClass)}>
                            {displayValue}
                        </span>
                        {kpi?.unit === "%" && (
                            <span className="text-xs font-medium text-muted-foreground">/ 100%</span>
                        )}
                    </div>
                    <Badge variant="outline" className={cn("text-[11px] font-medium", visuals.badgeClass)}>
                        {statusBadgeText}
                    </Badge>
                </div>

                <CircularScoreRing
                    percent={pct}
                    label={displayValue}
                    strokeHex={visuals.strokeHex}
                />
            </div>

            <div className="space-y-1.5">
                <div className={cn("h-2 w-full overflow-hidden rounded-full", visuals.trackClass)}>
                    <div
                        className={cn("h-full rounded-full transition-all duration-500", visuals.barClass)}
                        style={{ width: `${pct}%` }}
                    />
                </div>
                <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-muted-foreground">
                        <strong className="text-foreground">{kpi?.kpiCode || "-"}</strong> · Target:{" "}
                        <span className="tabular-nums font-medium text-foreground">
                            {kpi?.formattedTarget || "-"}
                        </span>
                    </span>
                    <Link
                        href={href}
                        className="inline-flex items-center gap-1 font-semibold text-primary hover:underline shrink-0"
                    >
                        {linkLabel} <ArrowRight className="h-3 w-3" />
                    </Link>
                </div>
            </div>
        </div>
    );
}

export default function SgaDashboardModule() {
    const { formatDateTime } = useTimeZone();
    const {
        year,
        setYear,
        month,
        setMonth,
        department,
        setDepartment,
        resetFilters,
        payload,
        isLoading,
        isRefreshing,
        error,
        refresh,
    } = useSgaDashboard();

    const [pinnedTooltipKey, setPinnedTooltipKey] = useState<string | null>(null);
    const [hoveredTooltipKey, setHoveredTooltipKey] = useState<string | null>(null);

    const latestEffectiveFrom = useMemo(() => {
        if (!payload) return null;
        let latest: string | null = null;
        for (const m of payload.mergedKpis) {
            const eff = m.activeApprovedVersion?.effectiveFrom ?? null;
            if (eff && (!latest || eff > latest)) {
                latest = eff;
            }
        }
        return latest;
    }, [payload]);

    const visibleKpis = useMemo(() => {
        if (!payload) return [];
        const list = payload.kpis ?? [];
        if (department === "all") return list;
        if (department === "MANUFACTURING" || department === "RND") {
            return list.filter((k) => k.dashboardType === department);
        }
        return list.filter((k) => k.departmentGroup === department);
    }, [payload, department]);

    const visibleCoverage = useMemo(() => {
        let reported = 0;
        let achieved = 0;
        let warning = 0;
        let missed = 0;
        for (const k of visibleKpis) {
            if (k.actualValue !== null && k.status !== "no_data") {
                reported += 1;
            }
            if (k.status === "achieved") achieved += 1;
            else if (k.status === "warning") warning += 1;
            else if (k.status === "missed") missed += 1;
        }
        return { total: visibleKpis.length, reported, achieved, warning, missed };
    }, [visibleKpis]);

    const donutData = useMemo(() => {
        if (!payload) return [];
        return HEALTH_COLORS.map((h) => ({
            name: h.label,
            value: payload.combinedHealth[h.key],
            fill: h.color,
        })).filter((d) => d.value > 0);
    }, [payload]);

    const hasNonDefaultFilters =
        year !== String(CURRENT_YEAR_NUM) || month !== "all" || department !== "all";

    return (
        <div className="space-y-5 pb-10">
            {/* Header */}
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight">
                        Executive performance
                    </h1>
                    <p className="text-xs text-muted-foreground mt-0.5">
                        Backend-calculated Manufacturing & R&D performance and measurement coverage for the selected period.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {payload && (
                        <span className="text-[11px] text-muted-foreground">
                            Updated: {formatDateTime(payload.dataFreshnessUtc)}
                        </span>
                    )}
                    <Button asChild variant="outline" size="sm" className="h-9 gap-1.5 text-xs">
                        <Link href="/sga/dashboard/settings">
                            <Settings2 className="h-3.5 w-3.5" />
                            KPI Settings
                        </Link>
                    </Button>
                </div>
            </div>

            {/* Top Filter Bar Card */}
            <Card className="shadow-xs">
                <CardContent className="flex flex-col gap-3 py-3 lg:flex-row lg:items-center lg:justify-between">
                    <div className="flex flex-wrap items-center gap-2.5">
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            <Filter className="h-3.5 w-3.5" />
                            <span>Year</span>
                        </div>
                        <div className="w-28">
                            <KpiComboboxFilter
                                value={year}
                                onChange={setYear}
                                options={YEAR_OPTIONS}
                                searchPlaceholder="Year..."
                            />
                        </div>
                        <div className="w-40">
                            <KpiComboboxFilter
                                value={month}
                                onChange={setMonth}
                                options={MONTH_OPTIONS}
                                searchPlaceholder="Select month..."
                            />
                        </div>
                        <div className="w-56">
                            <KpiComboboxFilter
                                value={department}
                                onChange={setDepartment}
                                options={DEPARTMENT_OPTIONS}
                                searchPlaceholder="Filter department..."
                            />
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={!hasNonDefaultFilters || isRefreshing}
                            onClick={resetFilters}
                            className="h-9 gap-1.5 text-xs"
                        >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Reset filters
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={refresh}
                            disabled={isRefreshing}
                            className="h-9 gap-1.5 text-xs"
                        >
                            <RefreshCw className={cn("h-3.5 w-3.5", isRefreshing && "animate-spin")} />
                            Refresh
                        </Button>
                    </div>
                </CardContent>
            </Card>

            {error && (
                <div className="flex items-center justify-between rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs text-destructive">
                    <div className="flex items-center gap-2">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        <span>{error}</span>
                    </div>
                    <Button variant="outline" size="sm" onClick={refresh} className="h-7 text-xs">
                        Retry
                    </Button>
                </div>
            )}

            {payload?.configError && (
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                    <div>
                        <p className="font-semibold">KPI Governance Tables Not Detected Yet</p>
                        <p className="mt-0.5">
                            {payload.configError} Run the provided DDL migration for{" "}
                            <code className="font-mono">mm_kpi_definitions</code>,{" "}
                            <code className="font-mono">mm_kpi_target_versions</code>, and{" "}
                            <code className="font-mono">mm_kpi_audit_logs</code> in MySQL/Directus to enable target configuration.
                        </p>
                    </div>
                </div>
            )}

            {isLoading && !payload ? (
                <div className="space-y-4">
                    <Skeleton className="h-56 rounded-xl" />
                    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                        {Array.from({ length: 6 }).map((_, i) => (
                            <Skeleton key={i} className="h-36 rounded-xl" />
                        ))}
                    </div>
                </div>
            ) : payload ? (
                <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                    className="space-y-5"
                >
                    {/* Hero Executive Performance Card */}
                    <Card className="shadow-xs">
                        <CardContent className="p-5 space-y-4">
                            <div className="grid gap-4 lg:grid-cols-2">
                                <MotherKpiSpotlight
                                    eyebrow="Manufacturing Mother KPI · Production"
                                    kpi={payload.mfgMotherKpi}
                                    href="/bia/manufacturing-kpi-dashboard"
                                    linkLabel="Manufacturing KPIs"
                                />
                                <MotherKpiSpotlight
                                    eyebrow="R&D Mother KPI · Quality & Lab"
                                    kpi={payload.rndMotherKpi}
                                    href="/bia/rnd-kpi-dashboard"
                                    linkLabel="R&D KPIs"
                                />
                            </div>

                            {/* Computed Period & Coverage Metadata */}
                            <div className="flex flex-col gap-1.5 border-t pt-3.5 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
                                <div className="space-y-0.5">
                                    <p>
                                        Computed period:{" "}
                                        <span className="font-medium text-foreground tabular-nums">
                                            {payload.dateFrom} to {payload.dateTo}
                                        </span>{" "}
                                        (inclusive)
                                    </p>
                                    <p>
                                        Active targets:{" "}
                                        <span className="font-medium text-foreground tabular-nums">
                                            {payload.configuredKpiCount} / {payload.totalRegistryKpis} configured
                                        </span>
                                        {latestEffectiveFrom ? ` · latest effective ${latestEffectiveFrom}` : ""}
                                    </p>
                                </div>
                                <div className="text-left sm:text-right space-y-0.5">
                                    <p className="font-medium text-foreground">
                                        Reported performance of {visibleCoverage.reported} of {visibleCoverage.total} KPIs
                                    </p>
                                    <p>
                                        {visibleCoverage.achieved} achieved · {visibleCoverage.warning} near target ·{" "}
                                        {visibleCoverage.missed} missed
                                    </p>
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    {/* 3-Column Numbered KPI Performance Cards Grid */}
                    <div className="space-y-3">
                        <UiTooltipProvider delayDuration={150}>
                            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                                {visibleKpis.map((kpi, idx) => {
                                    const visuals = getStatusVisuals(kpi.status);
                                    const pct = computeProgressPercent(kpi);
                                    const hasValue =
                                        kpi.actualValue !== null && kpi.status !== "no_data";
                                    const isTooltipOpen =
                                        pinnedTooltipKey === kpi.calculationKey ||
                                        hoveredTooltipKey === kpi.calculationKey;

                                    return (
                                        <UiTooltip
                                            key={kpi.calculationKey}
                                            open={isTooltipOpen}
                                            onOpenChange={(open) => {
                                                if (open) {
                                                    setHoveredTooltipKey(kpi.calculationKey);
                                                } else {
                                                    setHoveredTooltipKey((prev) =>
                                                        prev === kpi.calculationKey ? null : prev
                                                    );
                                                    setPinnedTooltipKey((prev) =>
                                                        prev === kpi.calculationKey ? null : prev
                                                    );
                                                }
                                            }}
                                        >
                                            <UiTooltipTrigger asChild>
                                                <Card
                                                    role="button"
                                                    tabIndex={0}
                                                    onClick={() =>
                                                        setPinnedTooltipKey((prev) =>
                                                            prev === kpi.calculationKey
                                                                ? null
                                                                : kpi.calculationKey
                                                        )
                                                    }
                                                    onKeyDown={(e) => {
                                                        if (e.key === "Enter" || e.key === " ") {
                                                            e.preventDefault();
                                                            setPinnedTooltipKey((prev) =>
                                                                prev === kpi.calculationKey
                                                                    ? null
                                                                    : kpi.calculationKey
                                                            );
                                                        }
                                                    }}
                                                    className="h-full shadow-xs cursor-default transition-colors hover:border-border/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                >
                                                    <CardContent className="flex h-full flex-col justify-between p-4 space-y-3">
                                                        <div className="space-y-2.5">
                                                            <div className="flex items-start justify-between gap-2">
                                                                <div className="min-w-0">
                                                                    <h3 className="text-sm font-semibold text-foreground leading-snug">
                                                                        {idx + 1}. {kpi.displayName}
                                                                    </h3>
                                                                    <p className="text-[11px] text-muted-foreground mt-0.5">
                                                                        <span className="font-mono">
                                                                            {kpi.kpiCode}
                                                                        </span>{" "}
                                                                        · {kpi.departmentGroup}
                                                                    </p>
                                                                </div>
                                                                <div className="flex items-center gap-1.5 shrink-0">
                                                                    {kpi.isMotherKpi && (
                                                                        <Badge
                                                                            variant="secondary"
                                                                            className="h-5 px-1.5 text-[10px]"
                                                                        >
                                                                            Mother KPI
                                                                        </Badge>
                                                                    )}
                                                                    <Info className="h-3.5 w-3.5 text-muted-foreground/70" />
                                                                </div>
                                                            </div>

                                                            <p
                                                                className={cn(
                                                                    "text-3xl font-bold tabular-nums tracking-tight",
                                                                    visuals.textClass
                                                                )}
                                                            >
                                                                {hasValue ? kpi.formattedActual : "--"}
                                                            </p>
                                                        </div>

                                                        <div className="space-y-2">
                                                            <div
                                                                className={cn(
                                                                    "h-1.5 w-full overflow-hidden rounded-full",
                                                                    visuals.trackClass
                                                                )}
                                                            >
                                                                <div
                                                                    className={cn(
                                                                        "h-full rounded-full transition-all duration-500",
                                                                        visuals.barClass
                                                                    )}
                                                                    style={{ width: `${pct}%` }}
                                                                />
                                                            </div>

                                                            <div className="flex items-center justify-between gap-2 text-xs">
                                                                <span className="font-medium text-foreground tabular-nums">
                                                                    Target: {kpi.formattedTarget}
                                                                </span>
                                                                <span className="text-muted-foreground">
                                                                    {formatCompactStatusLabel(kpi)}
                                                                </span>
                                                            </div>

                                                            {/* Supporting Data Notes */}
                                                            {(kpi.dataError ||
                                                                (kpi.exclusionsCount ?? 0) > 0 ||
                                                                (kpi.subMetrics &&
                                                                    kpi.subMetrics.length > 0) ||
                                                                (kpi.numerator !== null &&
                                                                    kpi.denominator !== null &&
                                                                    kpi.numeratorLabel &&
                                                                    kpi.denominatorLabel)) && (
                                                                <div className="space-y-0.5 pt-1 text-[11px] text-muted-foreground border-t border-dashed">
                                                                    {kpi.dataError && (
                                                                        <p className="text-destructive">
                                                                            {kpi.dataError}
                                                                        </p>
                                                                    )}
                                                                    {kpi.numerator !== null &&
                                                                        kpi.denominator !== null &&
                                                                        kpi.numeratorLabel &&
                                                                        kpi.denominatorLabel && (
                                                                            <p className="tabular-nums truncate">
                                                                                {kpi.numerator.toLocaleString()}{" "}
                                                                                {kpi.numeratorLabel.toLowerCase()}{" "}
                                                                                of{" "}
                                                                                {kpi.denominator.toLocaleString()}{" "}
                                                                                {kpi.denominatorLabel.toLowerCase()}
                                                                            </p>
                                                                        )}
                                                                    {kpi.subMetrics
                                                                        ?.slice(0, 2)
                                                                        .map((sm) => (
                                                                            <p
                                                                                key={sm.label}
                                                                                className="tabular-nums truncate"
                                                                            >
                                                                                {sm.label}:{" "}
                                                                                {sm.formattedValue}
                                                                            </p>
                                                                        ))}
                                                                    {(kpi.exclusionsCount ?? 0) >
                                                                        0 && (
                                                                        <p className="tabular-nums">
                                                                            Excluded records:{" "}
                                                                            {kpi.exclusionsCount}
                                                                        </p>
                                                                    )}
                                                                </div>
                                                            )}
                                                        </div>
                                                    </CardContent>
                                                </Card>
                                            </UiTooltipTrigger>
                                            <UiTooltipContent
                                                side="top"
                                                sideOffset={8}
                                                className="max-w-xs space-y-1.5 p-3 text-left leading-relaxed shadow-md"
                                            >
                                                <div className="font-semibold">
                                                    {kpi.kpiCode} — {kpi.displayName}
                                                </div>
                                                <p className="text-[11px] opacity-90">
                                                    {kpi.formulaDisplay}
                                                </p>
                                                <div className="space-y-0.5 border-t border-background/20 pt-1.5 text-[11px] opacity-90">
                                                    <p>
                                                        Target: {kpi.formattedTarget}
                                                        {kpi.warningThreshold !== null
                                                            ? ` · Warning: ${kpi.warningThreshold}`
                                                            : ""}
                                                        {kpi.targetEffectiveFrom
                                                            ? ` (eff. ${kpi.targetEffectiveFrom})`
                                                            : ""}
                                                    </p>
                                                    <p>
                                                        Owner: {kpi.ownerName || "Unassigned"} · Review:{" "}
                                                        {kpi.frequency}
                                                    </p>
                                                    {kpi.scopeNote && <p>{kpi.scopeNote}</p>}
                                                </div>
                                            </UiTooltipContent>
                                        </UiTooltip>
                                    );
                                })}
                            </div>
                        </UiTooltipProvider>

                        <p className="text-[11px] text-muted-foreground">
                            No data reported means the backend found no measurable records for that KPI for the selected period. Hover or click any card to view its formula and target details.
                        </p>
                    </div>

                    {/* Governance Roll-Up Charts */}
                    <div className="grid gap-4 lg:grid-cols-7">
                        <Card className="lg:col-span-3 shadow-xs">
                            <CardHeader className="pb-2">
                                <CardTitle className="text-sm font-semibold">
                                    Enterprise KPI Health
                                </CardTitle>
                                <CardDescription className="text-xs">
                                    Combined Manufacturing & R&D status distribution ({payload.combinedHealth.totalKpis} KPIs)
                                </CardDescription>
                            </CardHeader>
                            <CardContent className="h-[270px]">
                                {donutData.length > 0 ? (
                                    <ResponsiveContainer width="100%" height="100%">
                                        <PieChart>
                                            <Pie
                                                data={donutData}
                                                cx="50%"
                                                cy="46%"
                                                innerRadius={56}
                                                outerRadius={80}
                                                paddingAngle={4}
                                                dataKey="value"
                                            >
                                                {donutData.map((entry, idx) => (
                                                    <Cell key={idx} fill={entry.fill} />
                                                ))}
                                            </Pie>
                                            <RechartsTooltip />
                                            <Legend
                                                verticalAlign="bottom"
                                                height={36}
                                                wrapperStyle={{ fontSize: 11 }}
                                            />
                                        </PieChart>
                                    </ResponsiveContainer>
                                ) : (
                                    <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                                        No KPI metrics available
                                    </div>
                                )}
                            </CardContent>
                        </Card>

                        <Card className="lg:col-span-4 shadow-xs">
                            <CardHeader className="pb-2">
                                <CardTitle className="text-sm font-semibold">
                                    Department Performance Roll-Up
                                </CardTitle>
                                <CardDescription className="text-xs">
                                    Live KPI achievement across Production, Engineering, Admin, QA, and QC
                                </CardDescription>
                            </CardHeader>
                            <CardContent className="h-[270px]">
                                <ResponsiveContainer width="100%" height="100%">
                                    <BarChart
                                        data={payload.departmentBreakdown}
                                        margin={{ top: 10, right: 16, left: 0, bottom: 4 }}
                                    >
                                        <CartesianGrid strokeDasharray="3 3" vertical={false} strokeOpacity={0.15} />
                                        <XAxis
                                            dataKey="department"
                                            interval={0}
                                            tick={<WrappedAxisTick />}
                                            height={getAxisHeight(payload.departmentBreakdown.length)}
                                        />
                                        <YAxis allowDecimals={false} fontSize={11} />
                                        <RechartsTooltip />
                                        <Legend wrapperStyle={{ fontSize: 11 }} />
                                        <Bar dataKey="achieved" name="Achieved" stackId="a" fill="#10b981" />
                                        <Bar dataKey="warning" name="Near Target" stackId="a" fill="#f59e0b" />
                                        <Bar dataKey="missed" name="Missed" stackId="a" fill="#ef4444" />
                                        <Bar dataKey="notConfigured" name="Not Set" stackId="a" fill="#94a3b8" />
                                        <Bar dataKey="noData" name="No Data" stackId="a" fill="#cbd5e1" radius={[4, 4, 0, 0]} />
                                    </BarChart>
                                </ResponsiveContainer>
                            </CardContent>
                        </Card>
                    </div>
                </motion.div>
            ) : null}
        </div>
    );
}
