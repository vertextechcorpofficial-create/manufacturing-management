"use client";

import React, { useMemo } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { ColumnDef } from "@tanstack/react-table";
import {
    AlertCircle,
    AlertTriangle,
    BarChart3,
    ClipboardCheck,
    Factory,
    LayoutDashboard,
    PackageCheck,
    RefreshCw,
    TrendingUp,
    Trophy,
    Wrench,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { useTimeZone } from "@/providers/TimeZoneProvider";
import { KpiDrilldownDialog } from "@/modules/shared/kpi/components/KpiDrilldownDialog";
import { KpiMetricCard } from "@/modules/shared/kpi/components/KpiMetricCard";
import { SortableDataTable } from "@/modules/shared/kpi/components/SortableDataTable";
import { useManufacturingKpiDashboard } from "./hooks/useManufacturingKpiDashboard";
import type {
    ManufacturingExceptionRow,
    ManufacturingScorecardRow,
    ManufacturingTabKey,
} from "./types";
import { ManufacturingFilterBar } from "./components/ManufacturingFilterBar";
import {
    ManufacturingHealthCharts,
    ManufacturingParetoCharts,
    ManufacturingTrendCharts,
} from "./components/ManufacturingChartsPanel";

const TABS: Array<{
    key: ManufacturingTabKey;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
}> = [
    { key: "summary", label: "Executive Summary", icon: LayoutDashboard },
    { key: "production", label: "Production", icon: Factory },
    { key: "engineering", label: "Engineering & Maintenance", icon: Wrench },
    { key: "admin", label: "Manufacturing Admin", icon: ClipboardCheck },
    { key: "warehouse", label: "Warehouse & Fulfillment", icon: PackageCheck },
    { key: "trends", label: "Trends & Pareto", icon: TrendingUp },
    { key: "exceptions", label: "Exceptions", icon: AlertTriangle },
];

export default function ManufacturingKpiDashboardModule() {
    const { formatDateTime } = useTimeZone();
    const {
        filters,
        activeTab,
        setActiveTab,
        catalog,
        catalogLoading,
        payload,
        isLoading,
        isRefreshing,
        error,
        handlePresetChange,
        updateFilter,
        resetFilters,
        refresh,
        drilldownOpen,
        setDrilldownOpen,
        drilldownTitle,
        drilldownLoading,
        drilldownError,
        drilldownPayload,
        openKpiDrilldown,
    } = useManufacturingKpiDashboard();

    const scorecardColumns = useMemo<ColumnDef<ManufacturingScorecardRow, unknown>[]>(
        () => [
            { accessorKey: "kpiCode", header: "Code" },
            { accessorKey: "displayName", header: "KPI" },
            { accessorKey: "departmentGroup", header: "Department" },
            {
                accessorKey: "actualValue",
                header: "Actual",
                cell: ({ row }) => (
                    <span className="font-semibold tabular-nums">{row.original.formattedActual}</span>
                ),
            },
            {
                accessorKey: "targetValue",
                header: "Target",
                cell: ({ row }) => (
                    <span className="tabular-nums">{row.original.formattedTarget}</span>
                ),
            },
            {
                accessorKey: "varianceValue",
                header: "Variance",
                cell: ({ row }) => (
                    <span className="tabular-nums">{row.original.formattedVariance}</span>
                ),
            },
            {
                accessorKey: "previousValue",
                header: "Comparison",
                cell: ({ row }) => (
                    <span className="tabular-nums text-muted-foreground">
                        {row.original.formattedPrevious}
                    </span>
                ),
            },
            {
                accessorKey: "statusLabel",
                header: "Status",
                cell: ({ row }) => {
                    const st = row.original.status;
                    const cls =
                        st === "achieved"
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300"
                            : st === "warning"
                              ? "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300"
                              : st === "missed"
                                ? "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300"
                                : "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-900/60 dark:text-slate-300";
                    return (
                        <Badge variant="outline" className={`text-[10px] font-semibold ${cls}`}>
                            {row.original.statusLabel}
                        </Badge>
                    );
                },
            },
            { accessorKey: "ownerName", header: "Owner" },
            { accessorKey: "scopeNote", header: "Filter Scope" },
        ],
        []
    );

    const exceptionColumns = useMemo<ColumnDef<ManufacturingExceptionRow, unknown>[]>(
        () => [
            {
                accessorKey: "severity",
                header: "Severity",
                cell: ({ row }) => (
                    <Badge
                        variant="outline"
                        className={cn(
                            "text-[10px] font-semibold",
                            row.original.severity === "Critical"
                                ? "bg-rose-50 text-rose-700 border-rose-200"
                                : row.original.severity === "Warning"
                                  ? "bg-amber-50 text-amber-700 border-amber-200"
                                  : "bg-sky-50 text-sky-700 border-sky-200"
                        )}
                    >
                        {row.original.severity}
                    </Badge>
                ),
            },
            { accessorKey: "kpiCode", header: "KPI" },
            { accessorKey: "category", header: "Category" },
            { accessorKey: "referenceNo", header: "Reference" },
            {
                accessorKey: "description",
                header: "Details",
                cell: ({ row }) => (
                    <span className="max-w-md whitespace-normal block leading-snug">
                        {row.original.description}
                    </span>
                ),
            },
            { accessorKey: "status", header: "Status" },
            {
                accessorKey: "occurredAt",
                header: "Timestamp",
                cell: ({ row }) => (
                    <span className="tabular-nums">{formatDateTime(row.original.occurredAt)}</span>
                ),
            },
        ],
        [formatDateTime]
    );

    const dataTransitionKey = `${filters.dateFrom}-${filters.dateTo}-${filters.branchId}-${filters.productionLineId}-${filters.workCenterId}-${filters.productId}-${filters.shift}-${filters.pppaScope}-${filters.compareMode}`;

    return (
        <div className="space-y-5 pb-10">
            {/* Header */}
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight">Manufacturing KPI Dashboard</h1>
                    <p className="text-xs text-muted-foreground mt-0.5">
                        Plan attainment, production efficiency, asset reliability, and operational posting discipline
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {payload && (
                        <span className="text-[11px] text-muted-foreground">
                            Last refreshed: {formatDateTime(payload.dataFreshnessUtc)}
                        </span>
                    )}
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
            </div>

            {/* Filters */}
            <ManufacturingFilterBar
                filters={filters}
                catalog={catalog}
                catalogLoading={catalogLoading}
                onPresetChange={handlePresetChange}
                onUpdateFilter={updateFilter}
                onReset={resetFilters}
            />

            {/* Banners */}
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
                <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>{payload.configError}</span>
                </div>
            )}

            {/* Tab Bar with Framer Motion layoutId */}
            <div className="flex items-center gap-1 overflow-x-auto border-b pb-1">
                {TABS.map((tab) => {
                    const Icon = tab.icon;
                    const isActive = activeTab === tab.key;
                    const badgeCount =
                        tab.key === "exceptions" && payload ? payload.exceptions.length : null;
                    return (
                        <button
                            key={tab.key}
                            type="button"
                            onClick={() => setActiveTab(tab.key)}
                            className={cn(
                                "relative inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer",
                                isActive
                                    ? "text-primary"
                                    : "text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                            )}
                        >
                            <Icon className="h-3.5 w-3.5" />
                            <span>{tab.label}</span>
                            {badgeCount !== null && badgeCount > 0 && (
                                <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                                    {badgeCount}
                                </Badge>
                            )}
                            {isActive && (
                                <motion.div
                                    layoutId="mfg-kpi-active-tab"
                                    transition={{ type: "spring", stiffness: 420, damping: 32 }}
                                    className="absolute inset-x-1 -bottom-1 h-0.5 rounded-full bg-primary"
                                />
                            )}
                        </button>
                    );
                })}
            </div>

            {/* Body */}
            {isLoading && !payload ? (
                <div className="space-y-4">
                    <Skeleton className="h-32 w-full rounded-xl" />
                    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                        {Array.from({ length: 4 }).map((_, i) => (
                            <Skeleton key={i} className="h-44 rounded-xl" />
                        ))}
                    </div>
                    <div className="grid gap-4 lg:grid-cols-2">
                        <Skeleton className="h-72 rounded-xl" />
                        <Skeleton className="h-72 rounded-xl" />
                    </div>
                </div>
            ) : payload ? (
                <AnimatePresence mode="wait">
                    <motion.div
                        key={`${activeTab}-${dataTransitionKey}`}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                        className="space-y-5"
                    >
                        {activeTab === "summary" && (
                            <>
                                {/* Executive Mother KPI Hero + Quick Counters */}
                                <div className="grid gap-4 lg:grid-cols-12">
                                    <div className="lg:col-span-5">
                                        <Card
                                            onClick={() => openKpiDrilldown(payload.motherKpi)}
                                            className="relative h-full cursor-pointer overflow-hidden border-primary/20 bg-primary/5 shadow-xs transition-colors hover:border-primary/40"
                                        >
                                            <CardHeader className="pb-2">
                                                <div className="flex items-center justify-between gap-2">
                                                    <div className="flex items-center gap-1.5 flex-wrap">
                                                        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                                                            {payload.motherKpi.kpiCode}
                                                        </span>
                                                        <Badge variant="secondary" className="text-[10px] font-semibold">
                                                            Manufacturing Mother KPI
                                                        </Badge>
                                                    </div>
                                                    <Trophy className="h-4 w-4 text-primary opacity-80 shrink-0" />
                                                </div>
                                                <CardTitle className="text-lg font-bold pt-1">
                                                    {payload.motherKpi.displayName}
                                                </CardTitle>
                                                <CardDescription className="text-xs">
                                                    Click to open period drill-down and supporting job orders
                                                </CardDescription>
                                            </CardHeader>
                                            <CardContent className="space-y-3">
                                                <div className="flex items-baseline justify-between gap-2">
                                                    <span className="text-4xl font-extrabold tracking-tight text-primary tabular-nums">
                                                        {payload.motherKpi.formattedActual}
                                                    </span>
                                                    <Badge variant="outline" className="text-xs font-semibold">
                                                        {payload.motherKpi.statusLabel}
                                                    </Badge>
                                                </div>
                                                <div className="grid grid-cols-3 gap-2 rounded-lg bg-background/80 p-2.5 text-xs border">
                                                    <div>
                                                        <span className="block text-[10px] text-muted-foreground">Target</span>
                                                        <span className="font-semibold tabular-nums">
                                                            {payload.motherKpi.formattedTarget}
                                                        </span>
                                                    </div>
                                                    <div>
                                                        <span className="block text-[10px] text-muted-foreground">Variance</span>
                                                        <span className="font-semibold tabular-nums">
                                                            {payload.motherKpi.formattedVariance}
                                                        </span>
                                                    </div>
                                                    <div>
                                                        <span className="block text-[10px] text-muted-foreground">Previous</span>
                                                        <span className="font-semibold tabular-nums">
                                                            {payload.motherKpi.formattedPrevious}
                                                        </span>
                                                    </div>
                                                </div>
                                            </CardContent>
                                        </Card>
                                    </div>

                                    <div className="grid gap-3 sm:grid-cols-2 lg:col-span-7">
                                        <Card className="border-none bg-emerald-50/60 dark:bg-emerald-950/20 shadow-xs">
                                            <CardHeader className="pb-1">
                                                <CardTitle className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                                                    Achieved KPIs
                                                </CardTitle>
                                            </CardHeader>
                                            <CardContent>
                                                <p className="text-3xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                                                    {payload.healthSummary.achieved}
                                                </p>
                                                <p className="text-[11px] text-emerald-700/80 dark:text-emerald-400/80 mt-1">
                                                    Meeting approved target out of {payload.healthSummary.totalKpis}
                                                </p>
                                            </CardContent>
                                        </Card>

                                        <Card className="border-none bg-amber-50/60 dark:bg-amber-950/20 shadow-xs">
                                            <CardHeader className="pb-1">
                                                <CardTitle className="text-xs font-medium text-amber-700 dark:text-amber-400">
                                                    Near Target / Warning
                                                </CardTitle>
                                            </CardHeader>
                                            <CardContent>
                                                <p className="text-3xl font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                                                    {payload.healthSummary.warning}
                                                </p>
                                                <p className="text-[11px] text-amber-700/80 dark:text-amber-400/80 mt-1">
                                                    Within warning band requiring attention
                                                </p>
                                            </CardContent>
                                        </Card>

                                        <Card className="border-none bg-rose-50/60 dark:bg-rose-950/20 shadow-xs">
                                            <CardHeader className="pb-1">
                                                <CardTitle className="text-xs font-medium text-rose-700 dark:text-rose-400">
                                                    Missed Target
                                                </CardTitle>
                                            </CardHeader>
                                            <CardContent>
                                                <p className="text-3xl font-bold text-rose-700 dark:text-rose-400 tabular-nums">
                                                    {payload.healthSummary.missed}
                                                </p>
                                                <p className="text-[11px] text-rose-700/80 dark:text-rose-400/80 mt-1">
                                                    Below threshold — review Exceptions tab
                                                </p>
                                            </CardContent>
                                        </Card>

                                        <Card className="border-none bg-slate-100/80 dark:bg-slate-900/50 shadow-xs">
                                            <CardHeader className="pb-1">
                                                <CardTitle className="text-xs font-medium text-slate-700 dark:text-slate-300">
                                                    Target Not Set / No Data
                                                </CardTitle>
                                            </CardHeader>
                                            <CardContent>
                                                <p className="text-3xl font-bold text-slate-700 dark:text-slate-300 tabular-nums">
                                                    {payload.healthSummary.notConfigured + payload.healthSummary.noData}
                                                </p>
                                                <p className="text-[11px] text-muted-foreground mt-1">
                                                    {payload.healthSummary.notConfigured} unconfigured •{" "}
                                                    {payload.healthSummary.noData} no data
                                                </p>
                                            </CardContent>
                                        </Card>
                                    </div>
                                </div>

                                <ManufacturingHealthCharts
                                    healthSummary={payload.healthSummary}
                                    departmentScores={payload.departmentScores}
                                    dataKey={dataTransitionKey}
                                />

                                <Card className="shadow-xs">
                                    <CardHeader className="pb-3">
                                        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                                            <BarChart3 className="h-4 w-4 text-primary" />
                                            Complete Manufacturing KPI Scorecard
                                        </CardTitle>
                                        <CardDescription className="text-xs">
                                            Click any row to inspect formula lineage, trends, and supporting records
                                        </CardDescription>
                                    </CardHeader>
                                    <CardContent>
                                        <SortableDataTable
                                            columns={scorecardColumns}
                                            data={payload.scorecardRows}
                                            searchPlaceholder="Search KPI by code, name, or department..."
                                            defaultPageSize={20}
                                            onRowClick={(row) => {
                                                const found = payload.cards.find(
                                                    (c) => c.calculationKey === row.calculationKey
                                                );
                                                if (found) void openKpiDrilldown(found);
                                            }}
                                        />
                                    </CardContent>
                                </Card>
                            </>
                        )}

                        {activeTab === "production" && (
                            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                                {payload.productionCards.map((kpi, idx) => (
                                    <KpiMetricCard
                                        key={kpi.calculationKey}
                                        kpi={kpi}
                                        index={idx}
                                        onSelect={openKpiDrilldown}
                                    />
                                ))}
                            </div>
                        )}

                        {activeTab === "engineering" && (
                            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                                {payload.engineeringCards.map((kpi, idx) => (
                                    <KpiMetricCard
                                        key={kpi.calculationKey}
                                        kpi={kpi}
                                        index={idx}
                                        onSelect={openKpiDrilldown}
                                    />
                                ))}
                            </div>
                        )}

                        {activeTab === "admin" && (
                            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                                {payload.adminCards.map((kpi, idx) => (
                                    <KpiMetricCard
                                        key={kpi.calculationKey}
                                        kpi={kpi}
                                        index={idx}
                                        onSelect={openKpiDrilldown}
                                    />
                                ))}
                            </div>
                        )}

                        {activeTab === "warehouse" && (
                            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                                {payload.warehouseCards.map((kpi, idx) => (
                                    <KpiMetricCard
                                        key={kpi.calculationKey}
                                        kpi={kpi}
                                        index={idx}
                                        onSelect={openKpiDrilldown}
                                    />
                                ))}
                            </div>
                        )}

                        {activeTab === "trends" && (
                            <div className="space-y-4">
                                <ManufacturingTrendCharts
                                    pppaTrend={payload.pppaTrend}
                                    outputComparison={payload.outputComparison}
                                    dataKey={`trends-${dataTransitionKey}`}
                                />
                                <ManufacturingParetoCharts
                                    downtimePareto={payload.downtimePareto}
                                    rejectionPareto={payload.rejectionPareto}
                                    dataKey={`pareto-${dataTransitionKey}`}
                                />
                            </div>
                        )}

                        {activeTab === "exceptions" && (
                            <Card className="shadow-xs">
                                <CardHeader className="pb-3">
                                    <CardTitle className="text-sm font-semibold">
                                        Manufacturing KPI Alerts & Data Exceptions
                                    </CardTitle>
                                    <CardDescription className="text-xs">
                                        Missed targets, overdue PM schedules, expired mandatory equipment documents, and posting incidents
                                    </CardDescription>
                                </CardHeader>
                                <CardContent>
                                    <SortableDataTable
                                        columns={exceptionColumns}
                                        data={payload.exceptions}
                                        searchPlaceholder="Search alerts, references, or categories..."
                                        emptyTitle="No active alerts or exceptions"
                                        emptyDescription="No missed targets, overdue PM items, or posting incidents were detected in this period."
                                    />
                                </CardContent>
                            </Card>
                        )}
                    </motion.div>
                </AnimatePresence>
            ) : null}

            <KpiDrilldownDialog
                open={drilldownOpen}
                onOpenChange={setDrilldownOpen}
                loading={drilldownLoading}
                error={drilldownError}
                payload={drilldownPayload}
                titleFallback={drilldownTitle}
            />
        </div>
    );
}
