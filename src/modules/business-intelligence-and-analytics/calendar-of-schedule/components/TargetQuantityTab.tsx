"use client";

import React, { useMemo, useState } from "react";
import {
    Calendar as CalendarIcon,
    ChevronLeft,
    ChevronRight,
    Plus
} from "lucide-react";
import type {
    CalendarViewMode,
    FinishedGoodOption,
    ScheduledRun,
    WorkCenterOption
} from "../types";
import {
    calculateMonthlyUtilization,
    calculateThroughput
} from "../utils/calculations";
import { DayRunsPreviewModal } from "./DayRunsPreviewModal";

interface TargetQuantityTabProps {
    runs: ScheduledRun[];
    workCenters: WorkCenterOption[];
    productMap: Map<number, FinishedGoodOption>;
    workCenterMap: Map<number, WorkCenterOption>;
    viewMode: CalendarViewMode;
    setViewMode: (mode: CalendarViewMode) => void;
    currentDate: Date;
    selectedDate: string;
    setSelectedDate: (date: string) => void;
    selectedWorkCenterId: number | "all";
    setSelectedWorkCenterId: (id: number | "all") => void;
    navigatePeriod: (dir: -1 | 1) => void;
    resetToToday: () => void;
    onAddForDate: (date: string) => void;
    onEditRun: (run: ScheduledRun) => void;
    onDeleteRun: (runId: string) => void;
    onQuickAdjustQty: (runId: string, delta: number) => void;
    onQuickAdjustHours: (runId: string, delta: number) => void;
}

const MONTH_NAMES = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
];

function toYmd(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function TargetQuantityTab({
    runs,
    workCenters,
    productMap,
    workCenterMap,
    viewMode,
    setViewMode,
    currentDate,
    selectedDate,
    setSelectedDate,
    selectedWorkCenterId,
    setSelectedWorkCenterId,
    navigatePeriod,
    resetToToday,
    onAddForDate,
    onEditRun,
    onDeleteRun,
    onQuickAdjustQty,
    onQuickAdjustHours
}: TargetQuantityTabProps) {
    const [previewDate, setPreviewDate] = useState<string | null>(null);

    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    const monthPrefix = `${year}-${String(month + 1).padStart(2, "0")}`;

    const filteredRuns = useMemo(() => {
        if (selectedWorkCenterId === "all") return runs;
        return runs.filter((r) => r.workCenterId === selectedWorkCenterId);
    }, [runs, selectedWorkCenterId]);

    const monthRuns = useMemo(
        () => filteredRuns.filter((r) => r.date.startsWith(monthPrefix)),
        [filteredRuns, monthPrefix]
    );

    const monthTotalQty = useMemo(
        () => monthRuns.reduce((sum, r) => sum + r.targetQty, 0),
        [monthRuns]
    );
    const monthTotalHours = useMemo(
        () => Number(monthRuns.reduce((sum, r) => sum + r.plannedHours, 0).toFixed(1)),
        [monthRuns]
    );
    const monthThroughput = calculateThroughput(monthTotalQty, monthTotalHours);
    const monthUtilization = calculateMonthlyUtilization(monthRuns);

    const selectedDayRuns = useMemo(
        () => filteredRuns.filter((r) => r.date === selectedDate),
        [filteredRuns, selectedDate]
    );

    const previewDayRuns = useMemo(
        () => (previewDate ? filteredRuns.filter((r) => r.date === previewDate) : []),
        [filteredRuns, previewDate]
    );

    const monthCells = useMemo(() => {
        const firstDayIdx = new Date(year, month, 1).getDay();
        const totalDays = new Date(year, month + 1, 0).getDate();
        const cells: (string | null)[] = [];
        for (let i = 0; i < firstDayIdx; i++) cells.push(null);
        for (let d = 1; d <= totalDays; d++) {
            cells.push(`${monthPrefix}-${String(d).padStart(2, "0")}`);
        }
        return cells;
    }, [year, month, monthPrefix]);

    const weekDates = useMemo(() => {
        const start = new Date(currentDate);
        start.setDate(start.getDate() - start.getDay());
        return Array.from({ length: 7 }, (_, i) => {
            const d = new Date(start);
            d.setDate(start.getDate() + i);
            return toYmd(d);
        });
    }, [currentDate]);

    const todayStr = toYmd(new Date());

    const handleDayClick = (dateStr: string, dayRuns: ScheduledRun[]) => {
        setSelectedDate(dateStr);
        if (dayRuns.length > 0) {
            setPreviewDate(dateStr);
        }
    };

    return (
        <div className="space-y-4">
            {/* Monthly KPI Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-xl border bg-card p-4 shadow-xs">
                    <span className="text-[11px] font-semibold uppercase text-muted-foreground">
                        Monthly Target Qty
                    </span>
                    <p className="mt-1 text-xl font-extrabold text-foreground">
                        {monthTotalQty.toLocaleString()}{" "}
                        <span className="text-xs font-medium text-muted-foreground">units</span>
                    </p>
                </div>
                <div className="rounded-xl border bg-card p-4 shadow-xs">
                    <span className="text-[11px] font-semibold uppercase text-muted-foreground">
                        Planned Machine Hours
                    </span>
                    <p className="mt-1 text-xl font-extrabold text-foreground">
                        {monthTotalHours.toLocaleString()}{" "}
                        <span className="text-xs font-medium text-muted-foreground">hrs</span>
                    </p>
                </div>
                <div className="rounded-xl border bg-card p-4 shadow-xs">
                    <span className="text-[11px] font-semibold uppercase text-muted-foreground">
                        Avg Throughput
                    </span>
                    <p className="mt-1 text-xl font-extrabold text-foreground">
                        {monthThroughput.toLocaleString()}{" "}
                        <span className="text-xs font-medium text-muted-foreground">units/hr</span>
                    </p>
                </div>
                <div className="rounded-xl border bg-card p-4 shadow-xs">
                    <span className="text-[11px] font-semibold uppercase text-muted-foreground">
                        Capacity Utilization
                    </span>
                    <p
                        className={`mt-1 text-xl font-extrabold ${
                            monthUtilization > 100 ? "text-destructive" : "text-emerald-600"
                        }`}
                    >
                        {monthUtilization}%
                    </p>
                </div>
            </div>

            {/* Controls Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3">
                <div className="flex items-center gap-2">
                    <CalendarIcon className="h-4 w-4 text-primary" />
                    <span className="text-sm font-bold text-foreground">
                        {MONTH_NAMES[month]} {year}
                    </span>
                    <div className="ml-2 flex items-center gap-1">
                        <button
                            type="button"
                            onClick={() => navigatePeriod(-1)}
                            className="rounded-md border p-1 text-muted-foreground hover:bg-muted"
                        >
                            <ChevronLeft className="h-4 w-4" />
                        </button>
                        <button
                            type="button"
                            onClick={resetToToday}
                            className="rounded-md border px-2.5 py-1 text-xs font-semibold text-muted-foreground hover:bg-muted"
                        >
                            Today
                        </button>
                        <button
                            type="button"
                            onClick={() => navigatePeriod(1)}
                            className="rounded-md border p-1 text-muted-foreground hover:bg-muted"
                        >
                            <ChevronRight className="h-4 w-4" />
                        </button>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                    <select
                        value={selectedWorkCenterId === "all" ? "all" : String(selectedWorkCenterId)}
                        onChange={(e) =>
                            setSelectedWorkCenterId(
                                e.target.value === "all" ? "all" : Number(e.target.value)
                            )
                        }
                        className="rounded-lg border bg-background px-3 py-1.5 text-xs font-medium"
                    >
                        <option value="all">All Production Lines</option>
                        {workCenters.map((wc) => (
                            <option key={wc.id} value={wc.id}>
                                {wc.name}
                            </option>
                        ))}
                    </select>

                    <div className="flex rounded-lg border bg-muted/20 p-0.5 text-xs font-semibold">
                        {(["day", "week", "month"] as CalendarViewMode[]).map((m) => (
                            <button
                                key={m}
                                type="button"
                                onClick={() => setViewMode(m)}
                                className={`rounded-md px-3 py-1 capitalize transition-colors ${
                                    viewMode === m
                                        ? "bg-background text-foreground shadow-xs"
                                        : "text-muted-foreground hover:text-foreground"
                                }`}
                            >
                                {m}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            {/* Full-Width Calendar */}
            <div className="w-full rounded-xl border bg-card overflow-hidden">
                {viewMode === "month" && (
                    <>
                        <div className="grid grid-cols-7 border-b bg-muted/15 py-2 text-center text-[10px] font-bold uppercase text-muted-foreground">
                            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                                <div key={d}>{d}</div>
                            ))}
                        </div>
                        <div className="grid grid-cols-7 divide-x divide-y">
                            {monthCells.map((dateStr, idx) => {
                                if (!dateStr) {
                                    return <div key={`empty-${idx}`} className="min-h-[112px] bg-muted/5 p-2" />;
                                }
                                const dayRuns = filteredRuns.filter((r) => r.date === dateStr);
                                const isSelected = dateStr === selectedDate;
                                const isToday = dateStr === todayStr;
                                const dayNum = Number(dateStr.split("-")[2]);

                                return (
                                    <div
                                        key={dateStr}
                                        onClick={() => handleDayClick(dateStr, dayRuns)}
                                        className={`min-h-[112px] p-2 text-left flex flex-col justify-between transition-colors ${
                                            dayRuns.length > 0 ? "cursor-pointer" : ""
                                        } ${
                                            isSelected
                                                ? "bg-primary/5 ring-1 ring-inset ring-primary"
                                                : "hover:bg-muted/10"
                                        }`}
                                    >
                                        <div className="flex items-center justify-between gap-1">
                                            <span
                                                className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
                                                    isToday
                                                        ? "bg-primary text-primary-foreground"
                                                        : "text-foreground"
                                                }`}
                                            >
                                                {dayNum}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    onAddForDate(dateStr);
                                                }}
                                                title={`Add target for ${dateStr}`}
                                                aria-label={`Add target for ${dateStr}`}
                                                className="inline-flex h-5 w-5 items-center justify-center rounded-md border border-transparent text-muted-foreground hover:border-border hover:bg-background hover:text-primary transition-colors"
                                            >
                                                <Plus className="h-3.5 w-3.5" />
                                            </button>
                                        </div>

                                        <div className="mt-2 space-y-1 w-full">
                                            {dayRuns.slice(0, 2).map((run) => (
                                                <div
                                                    key={run.id}
                                                    className="truncate rounded bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary"
                                                >
                                                    {run.productCode} ({run.plannedHours}h)
                                                </div>
                                            ))}
                                            {dayRuns.length > 2 && (
                                                <div className="text-[11px] font-semibold text-muted-foreground hover:text-primary">
                                                    +{dayRuns.length - 2} more (click to preview)
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </>
                )}

                {viewMode === "week" && (
                    <div className="grid grid-cols-1 sm:grid-cols-7 divide-y sm:divide-y-0 sm:divide-x">
                        {weekDates.map((dateStr) => {
                            const dayRuns = filteredRuns.filter((r) => r.date === dateStr);
                            const isSelected = dateStr === selectedDate;
                            return (
                                <div
                                    key={dateStr}
                                    onClick={() => handleDayClick(dateStr, dayRuns)}
                                    className={`min-h-[260px] p-2.5 text-left flex flex-col gap-2 ${
                                        dayRuns.length > 0 ? "cursor-pointer" : ""
                                    } ${
                                        isSelected
                                            ? "bg-primary/5 ring-1 ring-inset ring-primary"
                                            : "hover:bg-muted/10"
                                    }`}
                                >
                                    <div className="flex items-center justify-between border-b pb-1.5">
                                        <span className="text-xs font-bold text-foreground">{dateStr}</span>
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                onAddForDate(dateStr);
                                            }}
                                            title={`Add target for ${dateStr}`}
                                            className="inline-flex h-5 w-5 items-center justify-center rounded-md text-muted-foreground hover:bg-background hover:text-primary"
                                        >
                                            <Plus className="h-3.5 w-3.5" />
                                        </button>
                                    </div>
                                    <div className="space-y-1.5">
                                        {dayRuns.length === 0 ? (
                                            <span className="text-[11px] text-muted-foreground">No runs</span>
                                        ) : (
                                            dayRuns.map((run) => (
                                                <div
                                                    key={run.id}
                                                    className="rounded border bg-background p-2 text-[11px]"
                                                >
                                                    <div className="font-bold truncate">{run.productCode}</div>
                                                    <div className="text-muted-foreground">
                                                        {run.targetQty.toLocaleString()} u · {run.plannedHours}h
                                                    </div>
                                                </div>
                                            ))
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}

                {viewMode === "day" && (
                    <div className="p-4 space-y-3">
                        <div className="flex items-center justify-between">
                            <div className="text-sm font-bold text-foreground">
                                Daily Breakdown — {selectedDate}
                            </div>
                            <button
                                type="button"
                                onClick={() => onAddForDate(selectedDate)}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
                            >
                                <Plus className="h-3.5 w-3.5" />
                                Add Target
                            </button>
                        </div>
                        {selectedDayRuns.length === 0 ? (
                            <p className="text-xs text-muted-foreground py-8 text-center">
                                No scheduled runs for {selectedDate}.
                            </p>
                        ) : (
                            <div className="space-y-2">
                                {selectedDayRuns.map((run) => (
                                    <div
                                        key={run.id}
                                        onClick={() => setPreviewDate(selectedDate)}
                                        className="flex items-center justify-between rounded-lg border p-3 text-xs cursor-pointer hover:bg-muted/10"
                                    >
                                        <div>
                                            <div className="font-bold text-foreground">
                                                {run.productCode} — {run.productName}
                                            </div>
                                            <div className="text-muted-foreground">
                                                {workCenterMap.get(run.workCenterId)?.name ?? `Line #${run.workCenterId}`} ·{" "}
                                                {run.shift}
                                            </div>
                                        </div>
                                        <div className="text-right">
                                            <div className="font-bold">{run.targetQty.toLocaleString()} units</div>
                                            <div className="text-muted-foreground">{run.plannedHours} hrs</div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )}
            </div>

            {previewDate && (
                <DayRunsPreviewModal
                    date={previewDate}
                    runs={previewDayRuns}
                    productMap={productMap}
                    workCenterMap={workCenterMap}
                    onClose={() => setPreviewDate(null)}
                    onAddForDate={onAddForDate}
                    onEditRun={onEditRun}
                    onDeleteRun={onDeleteRun}
                    onQuickAdjustQty={onQuickAdjustQty}
                    onQuickAdjustHours={onQuickAdjustHours}
                />
            )}
        </div>
    );
}
