"use client";

import React from "react";
import { Calendar as CalendarIcon, Edit2, Lock, Minus, Plus, Trash2, X } from "lucide-react";
import type { FinishedGoodOption, ScheduledRun, WorkCenterOption } from "../types";
import {
    calculateDailyCapacity,
    calculateRequiredMaterialKg,
    calculateThroughput,
    DAILY_CAPACITY_HOURS
} from "../utils/calculations";

interface DayRunsPreviewModalProps {
    date: string;
    runs: ScheduledRun[];
    productMap: Map<number, FinishedGoodOption>;
    workCenterMap: Map<number, WorkCenterOption>;
    onClose: () => void;
    onAddForDate: (date: string) => void;
    onEditRun: (run: ScheduledRun) => void;
    onDeleteRun: (runId: string) => void;
    onQuickAdjustQty: (runId: string, delta: number) => void;
    onQuickAdjustHours: (runId: string, delta: number) => void;
}

export function DayRunsPreviewModal({
    date,
    runs,
    productMap,
    workCenterMap,
    onClose,
    onAddForDate,
    onEditRun,
    onDeleteRun,
    onQuickAdjustQty,
    onQuickAdjustHours
}: DayRunsPreviewModalProps) {
    const dayCapacity = calculateDailyCapacity(runs);

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-2xl rounded-xl border bg-card shadow-xl overflow-hidden flex flex-col max-h-[85vh]">
                <div className="flex items-center justify-between border-b px-5 py-4">
                    <div>
                        <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                            <CalendarIcon className="h-4 w-4 text-primary" />
                            Scheduled Targets — {date}
                        </h3>
                        <p className="text-xs text-muted-foreground">
                            {runs.length} scheduled {runs.length === 1 ? "run" : "runs"} on this date
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                        aria-label="Close modal"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>

                <div className="p-5 overflow-y-auto space-y-4">
                    {/* Daily Capacity Indicator */}
                    <div className="space-y-1.5 rounded-lg border bg-muted/15 p-3">
                        <div className="flex justify-between text-xs">
                            <span className="font-semibold text-muted-foreground">
                                Daily Capacity ({DAILY_CAPACITY_HOURS}h)
                            </span>
                            <span
                                className={`font-bold ${
                                    dayCapacity.isOverCapacity ? "text-destructive" : "text-foreground"
                                }`}
                            >
                                {dayCapacity.scheduledHours}h / {DAILY_CAPACITY_HOURS}h ({dayCapacity.fillPct}%)
                            </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                            <div
                                className={`h-full transition-all ${
                                    dayCapacity.isOverCapacity ? "bg-destructive" : "bg-primary"
                                }`}
                                style={{ width: `${dayCapacity.fillPct}%` }}
                            />
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                            Remaining capacity:{" "}
                            <span className="font-semibold">{dayCapacity.remainingHours}h</span>
                        </p>
                    </div>

                    {/* Runs List */}
                    {runs.length === 0 ? (
                        <div className="rounded-lg border border-dashed p-8 text-center text-xs text-muted-foreground">
                            No scheduled targets remaining on {date}.
                        </div>
                    ) : (
                        <div className="space-y-3">
                            {runs.map((run) => {
                                const prod = productMap.get(run.productId);
                                const reqKg = calculateRequiredMaterialKg(run.targetQty, prod);
                                const throughput = calculateThroughput(run.targetQty, run.plannedHours);
                                const isPosted = run.status === "Released";
                                return (
                                    <div
                                        key={run.id}
                                        className="rounded-lg border bg-muted/10 p-3.5 space-y-2.5 text-xs"
                                    >
                                        <div className="flex items-start justify-between gap-2">
                                            <div>
                                                <div className="font-bold text-foreground flex items-center gap-1.5">
                                                    {run.productCode}
                                                    {isPosted && (
                                                        <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-600 border border-emerald-500/20">
                                                            <Lock className="h-2.5 w-2.5" /> Posted
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="text-[11px] text-muted-foreground">{run.productName}</div>
                                                <div className="text-[10px] text-muted-foreground mt-0.5">
                                                    {workCenterMap.get(run.workCenterId)?.name} · {run.shift}
                                                </div>
                                            </div>
                                            {!isPosted && (
                                                <div className="flex items-center gap-1">
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            onClose();
                                                            onEditRun(run);
                                                        }}
                                                        className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                                                        title="Edit run"
                                                    >
                                                        <Edit2 className="h-3.5 w-3.5" />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => onDeleteRun(run.id)}
                                                        className="rounded p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                                        title="Delete run"
                                                    >
                                                        <Trash2 className="h-3.5 w-3.5" />
                                                    </button>
                                                </div>
                                            )}
                                        </div>

                                        <div className="grid grid-cols-2 gap-2 pt-2 border-t">
                                            <div className="flex items-center justify-between rounded border bg-background px-2.5 py-1">
                                                <button
                                                    type="button"
                                                    disabled={isPosted}
                                                    onClick={() => onQuickAdjustQty(run.id, -100)}
                                                    className="p-0.5 text-muted-foreground hover:text-foreground disabled:opacity-30"
                                                    title="-100 units (floor 50)"
                                                >
                                                    <Minus className="h-3 w-3" />
                                                </button>
                                                <span className="font-bold text-[11px]">
                                                    {run.targetQty.toLocaleString()} u
                                                </span>
                                                <button
                                                    type="button"
                                                    disabled={isPosted}
                                                    onClick={() => onQuickAdjustQty(run.id, 100)}
                                                    className="p-0.5 text-muted-foreground hover:text-foreground disabled:opacity-30"
                                                    title="+100 units"
                                                >
                                                    <Plus className="h-3 w-3" />
                                                </button>
                                            </div>

                                            <div className="flex items-center justify-between rounded border bg-background px-2.5 py-1">
                                                <button
                                                    type="button"
                                                    disabled={isPosted}
                                                    onClick={() => onQuickAdjustHours(run.id, -0.5)}
                                                    className="p-0.5 text-muted-foreground hover:text-foreground disabled:opacity-30"
                                                    title="-0.5 hrs"
                                                >
                                                    <Minus className="h-3 w-3" />
                                                </button>
                                                <span className="font-bold text-[11px]">{run.plannedHours}h</span>
                                                <button
                                                    type="button"
                                                    disabled={isPosted}
                                                    onClick={() => onQuickAdjustHours(run.id, 0.5)}
                                                    className="p-0.5 text-muted-foreground hover:text-foreground disabled:opacity-30"
                                                    title="+0.5 hrs"
                                                >
                                                    <Plus className="h-3 w-3" />
                                                </button>
                                            </div>
                                        </div>

                                        <div className="flex justify-between text-[10px] text-muted-foreground">
                                            <span>
                                                Throughput: <strong className="text-foreground">{throughput} u/hr</strong>
                                            </span>
                                            <span>
                                                Est. Material: <strong className="text-foreground">{reqKg} kg</strong>
                                            </span>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                <div className="flex justify-between items-center gap-2 border-t px-5 py-3.5 bg-muted/10">
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-lg border px-4 py-2 text-xs font-semibold text-muted-foreground hover:bg-muted"
                    >
                        Close
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            onClose();
                            onAddForDate(date);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
                    >
                        <Plus className="h-3.5 w-3.5" />
                        Add Target for {date}
                    </button>
                </div>
            </div>
        </div>
    );
}
