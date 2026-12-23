"use client";

import React, { useMemo } from "react";
import { motion } from "framer-motion";
import {
    Bar,
    BarChart,
    CartesianGrid,
    Cell,
    ComposedChart,
    Legend,
    Line,
    Pie,
    PieChart,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from "recharts";
import { BarChart3, PieChart as PieChartIcon, TrendingUp } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { WrappedAxisTick, getAxisHeight } from "@/modules/shared/kpi/components/WrappedAxisTick";
import type { KpiHealthSummary, KpiTrendPoint } from "@/modules/shared/kpi/types";
import type {
    ManufacturingDepartmentScore,
    ManufacturingOutputComparisonPoint,
    ManufacturingParetoItem,
} from "../types";

const HEALTH_COLORS = [
    { key: "achieved", label: "Achieved", color: "#10b981" },
    { key: "warning", label: "Near Target", color: "#f59e0b" },
    { key: "missed", label: "Missed", color: "#ef4444" },
    { key: "notConfigured", label: "Target Not Set", color: "#94a3b8" },
    { key: "noData", label: "No Data", color: "#cbd5e1" },
] as const;

interface HealthChartsProps {
    healthSummary: KpiHealthSummary;
    departmentScores: ManufacturingDepartmentScore[];
    dataKey: string;
}

export function ManufacturingHealthCharts({
    healthSummary,
    departmentScores,
    dataKey,
}: HealthChartsProps) {
    const donutData = useMemo(
        () =>
            HEALTH_COLORS.map((item) => ({
                name: item.label,
                value: healthSummary[item.key],
                fill: item.color,
            })).filter((d) => d.value > 0),
        [healthSummary]
    );

    return (
        <motion.div
            key={dataKey}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            className="grid gap-4 lg:grid-cols-7"
        >
                <Card className="lg:col-span-3 shadow-xs">
                    <CardHeader className="pb-2">
                        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                            <PieChartIcon className="h-4 w-4 text-primary" />
                            KPI Health Distribution
                        </CardTitle>
                        <CardDescription className="text-xs">
                            Breakdown of all {healthSummary.totalKpis} active Manufacturing KPIs
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="h-[280px]">
                        {donutData.length > 0 ? (
                            <ResponsiveContainer width="100%" height="100%">
                                <PieChart>
                                    <Pie
                                        data={donutData}
                                        cx="50%"
                                        cy="46%"
                                        innerRadius={58}
                                        outerRadius={82}
                                        paddingAngle={4}
                                        dataKey="value"
                                        animationDuration={700}
                                    >
                                        {donutData.map((entry, idx) => (
                                            <Cell key={`cell-${idx}`} fill={entry.fill} />
                                        ))}
                                    </Pie>
                                    <Tooltip />
                                    <Legend verticalAlign="bottom" height={36} wrapperStyle={{ fontSize: 11 }} />
                                </PieChart>
                            </ResponsiveContainer>
                        ) : (
                            <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                                No KPI results available
                            </div>
                        )}
                    </CardContent>
                </Card>

                <Card className="lg:col-span-4 shadow-xs">
                    <CardHeader className="pb-2">
                        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                            <BarChart3 className="h-4 w-4 text-primary" />
                            Department Scorecard Health
                        </CardTitle>
                        <CardDescription className="text-xs">
                            KPI status breakdown across Production, Engineering & Maintenance, and Admin
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="h-[280px]">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={departmentScores} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} strokeOpacity={0.15} />
                                <XAxis
                                    dataKey="department"
                                    interval={0}
                                    tick={<WrappedAxisTick />}
                                    height={getAxisHeight(departmentScores.length)}
                                />
                                <YAxis allowDecimals={false} fontSize={11} />
                                <Tooltip />
                                <Legend wrapperStyle={{ fontSize: 11 }} />
                                <Bar dataKey="achieved" name="Achieved" stackId="a" fill="#10b981" />
                                <Bar dataKey="warning" name="Near Target" stackId="a" fill="#f59e0b" />
                                <Bar dataKey="missed" name="Missed" stackId="a" fill="#ef4444" />
                                <Bar dataKey="notConfigured" name="Target Not Set" stackId="a" fill="#94a3b8" />
                                <Bar dataKey="noData" name="No Data" stackId="a" fill="#cbd5e1" radius={[4, 4, 0, 0]} />
                            </BarChart>
                        </ResponsiveContainer>
                    </CardContent>
                </Card>
        </motion.div>
    );
}

interface TrendChartsProps {
    pppaTrend: KpiTrendPoint[];
    outputComparison: ManufacturingOutputComparisonPoint[];
    dataKey: string;
}

export function ManufacturingTrendCharts({
    pppaTrend,
    outputComparison,
    dataKey,
}: TrendChartsProps) {
    return (
        <motion.div
            key={dataKey}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            className="grid gap-4 lg:grid-cols-2"
        >
                <Card className="shadow-xs">
                    <CardHeader className="pb-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                                <TrendingUp className="h-4 w-4 text-primary" />
                                PPPA Trend vs Approved Target
                            </CardTitle>
                            {pppaTrend.length > 0 && !pppaTrend.some((pt) => pt.actual !== null) && (
                                <span className="rounded-md bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                                    No actual PPPA orders in range (target only)
                                </span>
                            )}
                        </div>
                        <CardDescription className="text-xs">
                            Stepped target line adjusts automatically at effective-dated version boundaries
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="h-[280px]">
                        {pppaTrend.length > 0 ? (
                            <ResponsiveContainer width="100%" height="100%">
                                <ComposedChart data={pppaTrend} margin={{ top: 12, right: 24, left: 0, bottom: 4 }}>
                                    <CartesianGrid strokeDasharray="3 3" vertical={false} strokeOpacity={0.15} />
                                    <XAxis
                                        dataKey="label"
                                        interval={0}
                                        padding={{ left: 16, right: 24 }}
                                        tick={<WrappedAxisTick />}
                                        height={getAxisHeight(pppaTrend.length)}
                                    />
                                    <YAxis
                                        fontSize={11}
                                        unit="%"
                                        padding={{ top: 14 }}
                                        domain={[
                                            0,
                                            (dataMax: number) =>
                                                dataMax > 100 ? Math.ceil(dataMax / 10) * 10 : 100,
                                        ]}
                                    />
                                    <Tooltip />
                                    <Legend wrapperStyle={{ fontSize: 11 }} />
                                    <Line
                                        type="stepAfter"
                                        dataKey="target"
                                        name="Approved Target %"
                                        stroke="#10b981"
                                        strokeWidth={2}
                                        strokeDasharray="5 4"
                                        dot={false}
                                        connectNulls
                                    />
                                    <Line
                                        type="monotone"
                                        dataKey="actual"
                                        name="PPPA Actual %"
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
                                No PPPA trend points in selected period
                            </div>
                        )}
                    </CardContent>
                </Card>

                <Card className="shadow-xs">
                    <CardHeader className="pb-2">
                        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                            <BarChart3 className="h-4 w-4 text-primary" />
                            Planned vs Good & Rejected Output
                        </CardTitle>
                        <CardDescription className="text-xs">
                            Period volume comparison across the active production cohort
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="h-[280px]">
                        {outputComparison.length > 0 ? (
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={outputComparison} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                                    <CartesianGrid strokeDasharray="3 3" vertical={false} strokeOpacity={0.15} />
                                    <XAxis
                                        dataKey="label"
                                        interval={0}
                                        tick={<WrappedAxisTick />}
                                        height={getAxisHeight(outputComparison.length)}
                                    />
                                    <YAxis fontSize={11} />
                                    <Tooltip />
                                    <Legend wrapperStyle={{ fontSize: 11 }} />
                                    <Bar dataKey="plannedQty" name="Planned Qty" fill="#94a3b8" radius={[3, 3, 0, 0]} />
                                    <Bar dataKey="goodQty" name="QA-Passed Good" fill="#10b981" radius={[3, 3, 0, 0]} />
                                    <Bar dataKey="rejectedQty" name="Rejected / Scrap" fill="#ef4444" radius={[3, 3, 0, 0]} />
                                </BarChart>
                            </ResponsiveContainer>
                        ) : (
                            <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                                No output records in selected period
                            </div>
                        )}
                    </CardContent>
                </Card>
        </motion.div>
    );
}

interface ParetoChartsProps {
    downtimePareto: ManufacturingParetoItem[];
    rejectionPareto: ManufacturingParetoItem[];
    dataKey: string;
}

export function ManufacturingParetoCharts({
    downtimePareto,
    rejectionPareto,
    dataKey,
}: ParetoChartsProps) {
    return (
        <motion.div
            key={dataKey}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
            className="grid gap-4 lg:grid-cols-2"
        >
            <Card className="shadow-xs">
                <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-semibold">Unplanned Downtime Pareto</CardTitle>
                    <CardDescription className="text-xs">
                        Repair hours by breakdown category with cumulative share (%)
                    </CardDescription>
                </CardHeader>
                <CardContent className="h-[300px]">
                    {downtimePareto.length > 0 ? (
                        <ResponsiveContainer width="100%" height="100%">
                            <ComposedChart data={downtimePareto} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} strokeOpacity={0.15} />
                                <XAxis
                                    dataKey="category"
                                    interval={0}
                                    tick={<WrappedAxisTick />}
                                    height={getAxisHeight(downtimePareto.length)}
                                />
                                <YAxis yAxisId="left" fontSize={11} />
                                <YAxis yAxisId="right" orientation="right" domain={[0, 100]} unit="%" fontSize={11} />
                                <Tooltip />
                                <Legend wrapperStyle={{ fontSize: 11 }} />
                                <Bar yAxisId="left" dataKey="hoursOrQty" name="Downtime (hrs)" fill="#f97316" radius={[4, 4, 0, 0]} />
                                <Line yAxisId="right" type="monotone" dataKey="cumulativePct" name="Cumulative %" stroke="#0f172a" strokeWidth={2} dot={{ r: 3 }} />
                            </ComposedChart>
                        </ResponsiveContainer>
                    ) : (
                        <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                            No unplanned downtime episodes in selected period
                        </div>
                    )}
                </CardContent>
            </Card>

            <Card className="shadow-xs">
                <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-semibold">Production Rejection Pareto</CardTitle>
                    <CardDescription className="text-xs">
                        Rejected quantity by defect reason with cumulative share (%)
                    </CardDescription>
                </CardHeader>
                <CardContent className="h-[300px]">
                    {rejectionPareto.length > 0 ? (
                        <ResponsiveContainer width="100%" height="100%">
                            <ComposedChart data={rejectionPareto} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} strokeOpacity={0.15} />
                                <XAxis
                                    dataKey="category"
                                    interval={0}
                                    tick={<WrappedAxisTick />}
                                    height={getAxisHeight(rejectionPareto.length)}
                                />
                                <YAxis yAxisId="left" fontSize={11} />
                                <YAxis yAxisId="right" orientation="right" domain={[0, 100]} unit="%" fontSize={11} />
                                <Tooltip />
                                <Legend wrapperStyle={{ fontSize: 11 }} />
                                <Bar yAxisId="left" dataKey="hoursOrQty" name="Rejected Qty" fill="#ef4444" radius={[4, 4, 0, 0]} />
                                <Line yAxisId="right" type="monotone" dataKey="cumulativePct" name="Cumulative %" stroke="#0f172a" strokeWidth={2} dot={{ r: 3 }} />
                            </ComposedChart>
                        </ResponsiveContainer>
                    ) : (
                        <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                            No QA rejection incidents recorded in selected period
                        </div>
                    )}
                </CardContent>
            </Card>
        </motion.div>
    );
}
