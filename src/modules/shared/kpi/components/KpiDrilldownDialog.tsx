"use client";

import React, { useMemo } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
    Bar,
    BarChart,
    CartesianGrid,
    ComposedChart,
    Legend,
    Line,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from "recharts";
import type { ColumnDef } from "@tanstack/react-table";
import { AlertCircle, Calculator, Info, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useTimeZone } from "@/providers/TimeZoneProvider";
import type { KpiDrilldownPayload } from "../types";
import { WrappedAxisTick, getAxisHeight } from "./WrappedAxisTick";
import { SortableDataTable } from "./SortableDataTable";

interface KpiDrilldownDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    loading: boolean;
    error: string | null;
    payload: KpiDrilldownPayload | null;
    titleFallback?: string;
}

export function KpiDrilldownDialog({
    open,
    onOpenChange,
    loading,
    error,
    payload,
    titleFallback = "KPI Detail",
}: KpiDrilldownDialogProps) {
    const { formatDateTime } = useTimeZone();

    const tableColumns = useMemo<
        ColumnDef<Record<string, string | number | boolean | null>, unknown>[]
    >(() => {
        if (!payload) return [];
        return payload.columns.map((col) => ({
            id: col.key,
            accessorKey: col.key,
            header: col.label,
            cell: ({ getValue }) => {
                const raw = getValue();
                if (raw === null || raw === undefined || raw === "") return "-";
                if (col.type === "datetime") {
                    return <span className="tabular-nums">{formatDateTime(raw)}</span>;
                }
                if (col.type === "percent") {
                    const n = Number(raw);
                    return (
                        <span className="tabular-nums font-medium">
                            {Number.isFinite(n) ? `${n.toFixed(2)}%` : "-"}
                        </span>
                    );
                }
                if (col.type === "currency") {
                    const n = Number(raw);
                    return (
                        <span className="tabular-nums font-medium">
                            {Number.isFinite(n)
                                ? `PHP ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                                : "-"}
                        </span>
                    );
                }
                if (col.type === "number") {
                    const n = Number(raw);
                    return (
                        <span className="tabular-nums">
                            {Number.isFinite(n)
                                ? n.toLocaleString("en-US", { maximumFractionDigits: 4 })
                                : "-"}
                        </span>
                    );
                }
                if (col.type === "status") {
                    const str = String(raw);
                    const upper = str.toUpperCase();
                    const tone =
                        upper.includes("PASS") ||
                        upper.includes("CLEAN") ||
                        upper.includes("ON TIME") ||
                        upper.includes("COMPLIANT") ||
                        upper.includes("RELEASED") ||
                        upper.includes("CLOSED") ||
                        upper.includes("MATCH")
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300"
                            : upper.includes("FAIL") ||
                                upper.includes("LATE") ||
                                upper.includes("ERROR") ||
                                upper.includes("OVERDUE") ||
                                upper.includes("REJECT") ||
                                upper.includes("HOLD") ||
                                upper.includes("REVERSED")
                              ? "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300"
                              : "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-900/60 dark:text-slate-300";
                    return (
                        <Badge variant="outline" className={`text-[10px] font-semibold ${tone}`}>
                            {str}
                        </Badge>
                    );
                }
                return <span>{String(raw)}</span>;
            },
        }));
    }, [payload, formatDateTime]);

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="w-[96vw] max-w-[96vw] sm:max-w-[96vw] xl:max-w-[1600px] max-h-[92vh] flex flex-col overflow-hidden p-0">
                <DialogHeader className="border-b px-6 py-4 shrink-0">
                    <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
                        <div>
                            <DialogTitle className="text-lg font-bold">
                                {payload ? `${payload.kpi.kpiCode} — ${payload.kpi.displayName}` : titleFallback}
                            </DialogTitle>
                            <DialogDescription className="mt-0.5 text-xs">
                                {payload
                                    ? `${payload.kpi.departmentGroup} • Updated ${formatDateTime(payload.dataFreshnessUtc)}`
                                    : "Loading KPI breakdown and supporting records..."}
                            </DialogDescription>
                        </div>
                        {payload && (
                            <Badge variant="outline" className="text-xs font-semibold">
                                {payload.kpi.statusLabel}
                            </Badge>
                        )}
                    </div>
                </DialogHeader>

                <div className="flex-1 overflow-y-auto px-6 py-5">
                    <AnimatePresence mode="wait">
                        {loading ? (
                            <motion.div
                                key="loading"
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                transition={{ duration: 0.18 }}
                                className="space-y-4"
                            >
                                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                    <Loader2 className="h-4 w-4 animate-spin text-primary" />
                                    <span>Loading supporting transactions and trend lineage...</span>
                                </div>
                                <div className="grid gap-3 sm:grid-cols-4">
                                    {Array.from({ length: 4 }).map((_, i) => (
                                        <Skeleton key={i} className="h-20 rounded-xl" />
                                    ))}
                                </div>
                                <Skeleton className="h-64 rounded-xl" />
                                <Skeleton className="h-64 rounded-xl" />
                            </motion.div>
                        ) : error ? (
                            <motion.div
                                key="error"
                                initial={{ opacity: 0, y: 6 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0 }}
                                className="flex items-start gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-xs text-destructive"
                            >
                                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                                <div>
                                    <p className="font-semibold">Unable to load KPI detail</p>
                                    <p className="mt-0.5">{error}</p>
                                </div>
                            </motion.div>
                        ) : payload ? (
                            <motion.div
                                key={`loaded-${payload.kpi.calculationKey}`}
                                initial={{ opacity: 0, y: 10 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0 }}
                                transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                                className="space-y-6"
                            >
                                {/* Formula & Lineage Strip */}
                                <div className="rounded-xl border bg-muted/30 p-4 text-xs space-y-1.5">
                                    <div className="flex items-center gap-1.5 font-semibold text-foreground">
                                        <Calculator className="h-3.5 w-3.5 text-primary" />
                                        <span>Calculation Formula</span>
                                    </div>
                                    <p className="text-muted-foreground leading-relaxed">
                                        {payload.kpi.formulaDisplay}
                                    </p>
                                    <p className="text-[11px] text-muted-foreground/80">
                                        Data Sources: {payload.kpi.sourceMappingLabel}
                                    </p>
                                </div>

                                {/* Summary Metrics */}
                                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                                    <div className="rounded-xl border bg-card p-3.5">
                                        <span className="text-[11px] text-muted-foreground">Actual Result</span>
                                        <p className="mt-1 text-2xl font-bold tabular-nums">
                                            {payload.kpi.formattedActual}
                                        </p>
                                    </div>
                                    <div className="rounded-xl border bg-card p-3.5">
                                        <span className="text-[11px] text-muted-foreground">
                                            Target {payload.kpi.targetVersionNo ? `(v${payload.kpi.targetVersionNo})` : ""}
                                        </span>
                                        <p className="mt-1 text-2xl font-bold tabular-nums">
                                            {payload.kpi.formattedTarget}
                                        </p>
                                        <span className="text-[10px] text-muted-foreground">
                                            Variance: {payload.kpi.formattedVariance}
                                        </span>
                                    </div>
                                    <div className="rounded-xl border bg-card p-3.5">
                                        <span className="text-[11px] text-muted-foreground">
                                            {payload.kpi.numeratorLabel || "Numerator"}
                                        </span>
                                        <p className="mt-1 text-2xl font-bold tabular-nums">
                                            {payload.kpi.numerator !== null
                                                ? payload.kpi.numerator.toLocaleString("en-US", {
                                                      maximumFractionDigits: 3,
                                                  })
                                                : "-"}
                                        </p>
                                    </div>
                                    <div className="rounded-xl border bg-card p-3.5">
                                        <span className="text-[11px] text-muted-foreground">
                                            {payload.kpi.denominatorLabel || "Denominator"}
                                        </span>
                                        <p className="mt-1 text-2xl font-bold tabular-nums">
                                            {payload.kpi.denominator !== null
                                                ? payload.kpi.denominator.toLocaleString("en-US", {
                                                      maximumFractionDigits: 3,
                                                  })
                                                : "-"}
                                        </p>
                                    </div>
                                </div>

                                {payload.exclusions.length > 0 && (
                                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/60 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                                        <Info className="h-3.5 w-3.5 shrink-0" />
                                        <span className="font-semibold">Exclusions / Data Notes:</span>
                                        {payload.exclusions.map((ex) => (
                                            <Badge
                                                key={ex.reason}
                                                variant="outline"
                                                className="border-amber-300 bg-background/80 text-[11px] font-normal"
                                            >
                                                {ex.reason}: {ex.count}
                                            </Badge>
                                        ))}
                                    </div>
                                )}

                                {/* Trend + Breakdown Charts */}
                                <div className="grid gap-4 lg:grid-cols-2">
                                    <div className="rounded-xl border bg-card p-4">
                                        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                                            <div>
                                                <h4 className="text-sm font-semibold">Period Trend vs Target</h4>
                                                <p className="text-[11px] text-muted-foreground">
                                                    Target line steps automatically at effective-dated version boundaries
                                                </p>
                                            </div>
                                            {payload.trend.length > 0 &&
                                                !payload.trend.some((pt) => pt.actual !== null) && (
                                                    <span className="rounded-md bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                                                        No actual points in range (target only)
                                                    </span>
                                                )}
                                        </div>
                                        <div className="h-[260px]">
                                            {payload.trend.length > 0 ? (
                                                <ResponsiveContainer width="100%" height="100%">
                                                    <ComposedChart
                                                        data={payload.trend}
                                                        margin={{ top: 12, right: 24, left: 4, bottom: 4 }}
                                                    >
                                                        <CartesianGrid strokeDasharray="3 3" vertical={false} strokeOpacity={0.15} />
                                                        <XAxis
                                                            dataKey="label"
                                                            interval={0}
                                                            padding={{ left: 16, right: 24 }}
                                                            tick={<WrappedAxisTick />}
                                                            height={getAxisHeight(payload.trend.length)}
                                                        />
                                                        <YAxis
                                                            fontSize={11}
                                                            padding={{ top: 14 }}
                                                            unit={payload.kpi.unit === "%" ? "%" : undefined}
                                                            domain={
                                                                payload.kpi.unit === "%"
                                                                    ? [
                                                                          0,
                                                                          (dataMax: number) =>
                                                                              dataMax > 100
                                                                                  ? Math.ceil(dataMax / 10) * 10
                                                                                  : 100,
                                                                      ]
                                                                    : ["auto", "auto"]
                                                            }
                                                        />
                                                        <Tooltip />
                                                        <Legend wrapperStyle={{ fontSize: 11 }} />
                                                        <Line
                                                            type="stepAfter"
                                                            dataKey="target"
                                                            name="Target"
                                                            stroke="#10b981"
                                                            strokeWidth={2}
                                                            strokeDasharray="5 4"
                                                            dot={false}
                                                            connectNulls
                                                        />
                                                        <Line
                                                            type="monotone"
                                                            dataKey="actual"
                                                            name="Actual"
                                                            stroke="#2563eb"
                                                            strokeWidth={2.5}
                                                            dot={{ r: 5, fill: "#2563eb", stroke: "#ffffff", strokeWidth: 2 }}
                                                            activeDot={{ r: 6 }}
                                                            connectNulls
                                                        />
                                                    </ComposedChart>
                                                </ResponsiveContainer>
                                            ) : (
                                                <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                                                    Point-in-time snapshot metric — no period trend series.
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    <div className="rounded-xl border bg-card p-4">
                                        <h4 className="text-sm font-semibold">{payload.breakdownTitle}</h4>
                                        <p className="text-[11px] text-muted-foreground mb-3">
                                            Top contributors in the selected reporting window
                                        </p>
                                        <div className="h-[260px]">
                                            {payload.breakdown.length > 0 ? (
                                                <ResponsiveContainer width="100%" height="100%">
                                                    <BarChart
                                                        data={payload.breakdown.slice(0, 10)}
                                                        margin={{ top: 8, right: 20, left: 8, bottom: 4 }}
                                                    >
                                                        <CartesianGrid strokeDasharray="3 3" vertical={false} strokeOpacity={0.15} />
                                                        <XAxis
                                                            dataKey="label"
                                                            interval={0}
                                                            tick={<WrappedAxisTick />}
                                                            height={getAxisHeight(Math.min(payload.breakdown.length, 10))}
                                                        />
                                                        <YAxis fontSize={11} />
                                                        <Tooltip />
                                                        <Bar
                                                            dataKey="actual"
                                                            name={payload.kpi.displayName}
                                                            fill="#0ea5e9"
                                                            radius={[4, 4, 0, 0]}
                                                        />
                                                    </BarChart>
                                                </ResponsiveContainer>
                                            ) : (
                                                <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                                                    No dimensional breakdown available.
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>

                                {/* Supporting Transactions Table */}
                                <div className="space-y-2">
                                    <h4 className="text-sm font-semibold">Supporting Transactions</h4>
                                    <SortableDataTable
                                        columns={tableColumns}
                                        data={payload.rows}
                                        searchPlaceholder="Filter supporting records..."
                                        emptyTitle="No supporting transactions"
                                        emptyDescription="No eligible records matched the active filters for this period."
                                        defaultPageSize={10}
                                        minHeightClass="min-h-[260px]"
                                    />
                                </div>
                            </motion.div>
                        ) : null}
                    </AnimatePresence>
                </div>
            </DialogContent>
        </Dialog>
    );
}
