"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Clock, ExternalLink, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { parseUtc } from "@/lib/datetime";
import {
    dash,
    formatHoursDuration,
    formatQty,
    formatZoneDateTime,
    getShiftWindowInZone,
    TERMINAL_ROUTES,
} from "../../shared/labels";
import type {
    BreakdownTicketInfo,
    ProductionStep,
    StepOperatorRecord,
    TimelineShiftSession,
} from "../../shared/types";

const SHIFT_DURATION_MS = 8 * 60 * 60 * 1000;

export function ShiftTimelineTab({
    steps,
    operators,
    breakdownTickets,
    shiftSessions,
    timeZone,
}: {
    steps: ProductionStep[];
    operators: StepOperatorRecord[];
    breakdownTickets: BreakdownTicketInfo[];
    shiftSessions: TimelineShiftSession[];
    timeZone: string | null;
}) {
    const [shiftOffset, setShiftOffset] = useState(0);
    const [nowMs, setNowMs] = useState<number>(() => Date.now());

    useEffect(() => {
        const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
        return () => window.clearInterval(timer);
    }, []);

    const shiftWindow = useMemo(
        () => getShiftWindowInZone(nowMs, shiftOffset, timeZone),
        [nowMs, shiftOffset, timeZone]
    );
    const windowStart = shiftWindow?.windowStart ?? 0;
    const windowEnd = shiftWindow?.windowEnd ?? 0;
    const shiftWindowLabel = shiftWindow?.label ?? "-";
    const windowDateLabel = shiftWindow?.startDateLabel ?? "-";

    const pctOf = (ts: number) =>
        Math.max(0, Math.min(100, ((ts - windowStart) / SHIFT_DURATION_MS) * 100));

    const summary = useMemo(() => {
        if (!shiftWindow) {
            const completedCount = steps.filter((s) =>
                ["completed", "done", "closed"].includes(String(s.status || "").trim().toLowerCase())
            ).length;
            return {
                staffedHours: 0,
                breakdownMinutes: 0,
                mttrMin: null as number | null,
                completedCount,
                goodInShift: 0,
            };
        }

        let staffedMs = 0;
        let breakdownMs = 0;
        let resolvedBreakdowns = 0;
        let totalResolvedMs = 0;

        for (const op of operators) {
            if (op.is_placeholder || !op.started_at) continue;
            const s = parseUtc(op.started_at)?.getTime();
            const e = op.stopped_at ? parseUtc(op.stopped_at)?.getTime() : nowMs;
            if (!s || !e) continue;
            const a = Math.max(s, windowStart);
            const b = Math.min(e, windowEnd);
            if (b > a) staffedMs += b - a;
        }

        for (const bd of breakdownTickets) {
            const s = parseUtc(bd.reportedAt)?.getTime();
            const e = bd.resolvedAt ? parseUtc(bd.resolvedAt)?.getTime() : nowMs;
            if (!s || !e) continue;
            if (bd.resolvedAt && e > s) {
                resolvedBreakdowns += 1;
                totalResolvedMs += e - s;
            }
            const a = Math.max(s, windowStart);
            const b = Math.min(e, windowEnd);
            if (b > a) breakdownMs += b - a;
        }

        const goodInShift = shiftSessions.reduce((sum, sess) => {
            const t = parseUtc(sess.loggedAt)?.getTime();
            if (t && t >= windowStart && t <= windowEnd) {
                return sum + Number(sess.goodQuantity || 0);
            }
            return sum;
        }, 0);

        const completedCount = steps.filter((s) =>
            ["completed", "done", "closed"].includes(String(s.status || "").trim().toLowerCase())
        ).length;

        const mttrMin =
            resolvedBreakdowns > 0 ? Math.round(totalResolvedMs / resolvedBreakdowns / 60000) : null;

        return {
            staffedHours: staffedMs / 3600000,
            breakdownMinutes: Math.round(breakdownMs / 60000),
            mttrMin,
            completedCount,
            goodInShift,
        };
    }, [shiftWindow, operators, breakdownTickets, shiftSessions, steps, windowStart, windowEnd, nowMs]);

    const axisLabels = useMemo(() => {
        if (!shiftWindow) return [];
        const marks: Array<{ pct: number; label: string }> = [];
        for (let h = 0; h <= 8; h += 2) {
            const ts = windowStart + h * 3600000;
            const formatted = formatZoneDateTime(new Date(ts).toISOString(), timeZone);
            const hm = formatted !== "-" ? formatted.slice(11, 16) : "-";
            marks.push({ pct: (h / 8) * 100, label: hm });
        }
        return marks;
    }, [shiftWindow, windowStart, timeZone]);

    if (!shiftWindow) {
        return (
            <div className="rounded-2xl border border-border/80 bg-card p-6 text-center text-sm text-muted-foreground">
                Waiting for configured timezone from General Settings (<span className="font-mono">-</span>).
            </div>
        );
    }

    return (
        <div className="space-y-4">
            {/* Shift Window Controls */}
            <div className="flex flex-col gap-3 rounded-2xl border border-border/80 bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <div className="flex items-center gap-2">
                        <Clock className="h-4 w-4 text-primary" aria-hidden="true" />
                        <h3 className="text-base font-bold text-foreground">{shiftWindowLabel}</h3>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                        Shift window starting {windowDateLabel}
                        {timeZone ? ` (${timeZone})` : ""}
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setShiftOffset((o) => o - 1)}
                        className="gap-1 text-xs font-semibold"
                    >
                        <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                        Previous Shift
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        variant={shiftOffset === 0 ? "default" : "outline"}
                        onClick={() => setShiftOffset(0)}
                        className="text-xs font-semibold"
                    >
                        Current Shift
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setShiftOffset((o) => o + 1)}
                        className="gap-1 text-xs font-semibold"
                    >
                        Next Shift
                        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                </div>
            </div>

            {/* KPI Strip */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className="rounded-xl border border-border/80 bg-card p-3.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Staffed Operator Time
                    </p>
                    <p className="mt-1 font-mono text-xl font-bold text-foreground">
                        {formatHoursDuration(summary.staffedHours)}
                    </p>
                </div>
                <div className="rounded-xl border border-border/80 bg-card p-3.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Breakdown Downtime
                    </p>
                    <p className={`mt-1 font-mono text-xl font-bold ${summary.breakdownMinutes > 0 ? "text-destructive" : "text-foreground"}`}>
                        {summary.breakdownMinutes} min
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                        Avg. repair time: {summary.mttrMin !== null ? `${summary.mttrMin} min` : "-"}
                    </p>
                </div>
                <div className="rounded-xl border border-border/80 bg-card p-3.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Steps Completed
                    </p>
                    <p className="mt-1 font-mono text-xl font-bold text-foreground">
                        {summary.completedCount} / {steps.length}
                    </p>
                </div>
                <div className="rounded-xl border border-border/80 bg-card p-3.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Good Output Logged
                    </p>
                    <p className="mt-1 font-mono text-xl font-bold text-emerald-700 dark:text-emerald-400">
                        {formatQty(summary.goodInShift)}
                    </p>
                </div>
            </div>

            {/* Per-Step Visual Lane Chart */}
            <div className="space-y-4 rounded-2xl border border-border/80 bg-card p-4 sm:p-5">
                <div className="space-y-3">
                    {steps.length === 0 ? (
                        <p className="py-8 text-center text-sm text-muted-foreground">
                            No production steps configured for this order.
                        </p>
                    ) : (
                        steps.map((step) => {
                            const stepLogs = operators.filter(
                                (o) => !o.is_placeholder && Number(o.task_id) === Number(step.id) && o.started_at
                            );
                            const completedTs = step.completed_at ? parseUtc(step.completed_at)?.getTime() : null;
                            const stepBreakdowns = step.breakdown_tickets || [];

                            return (
                                <div
                                    key={step.id}
                                    className="grid grid-cols-1 items-center gap-2 md:grid-cols-[210px_minmax(0,1fr)] md:gap-4"
                                >
                                    <div className="min-w-0">
                                        <p className="truncate text-sm font-bold text-foreground">
                                            {step.sequence_order}. {dash(step.name)}
                                        </p>
                                        <p className="truncate text-xs text-muted-foreground">
                                            {dash(step.work_center?.work_center_name || step.work_center_name)} ·{" "}
                                            <span className="font-semibold text-foreground">{dash(step.status)}</span>
                                        </p>
                                    </div>

                                    <div className="relative h-9 w-full overflow-hidden rounded-lg border border-border/70 bg-muted/40">
                                        {/* Operator timer bars */}
                                        {stepLogs.map((log, idx) => {
                                            const s = parseUtc(log.started_at)?.getTime();
                                            const e = log.stopped_at ? parseUtc(log.stopped_at)?.getTime() : nowMs;
                                            if (!s || !e) return null;
                                            const a = Math.max(s, windowStart);
                                            const b = Math.min(e, windowEnd);
                                            if (b <= a) return null;
                                            const left = pctOf(a);
                                            const width = Math.max(0.8, pctOf(b) - left);
                                            return (
                                                <div
                                                    key={`op-${log.id}-${idx}`}
                                                    title={`${log.user_name || "Operator"}: ${formatZoneDateTime(log.started_at, timeZone)} → ${log.stopped_at ? formatZoneDateTime(log.stopped_at, timeZone) : "Running"}`}
                                                    className="absolute inset-y-1 rounded-sm bg-primary/50"
                                                    style={{ left: `${left}%`, width: `${width}%` }}
                                                />
                                            );
                                        })}

                                        {/* Breakdown bars */}
                                        {stepBreakdowns.map((bd) => {
                                            const s = parseUtc(bd.reportedAt)?.getTime();
                                            const e = bd.resolvedAt ? parseUtc(bd.resolvedAt)?.getTime() : nowMs;
                                            if (!s || !e) return null;
                                            const a = Math.max(s, windowStart);
                                            const b = Math.min(e, windowEnd);
                                            if (b <= a) return null;
                                            const left = pctOf(a);
                                            const width = Math.max(1.2, pctOf(b) - left);
                                            return (
                                                <div
                                                    key={`bd-${bd.id}`}
                                                    title={`Breakdown ${bd.ticketNo} (${bd.category}): ${bd.description}`}
                                                    className="absolute inset-y-0.5 rounded-sm bg-destructive/85"
                                                    style={{ left: `${left}%`, width: `${width}%` }}
                                                />
                                            );
                                        })}

                                        {/* Completion marker */}
                                        {completedTs && completedTs >= windowStart && completedTs <= windowEnd ? (
                                            <div
                                                title={`Completed at ${formatZoneDateTime(step.completed_at, timeZone)}`}
                                                className="absolute inset-y-0 w-1 bg-emerald-600"
                                                style={{ left: `${pctOf(completedTs)}%` }}
                                            />
                                        ) : null}

                                        {/* Live current time line */}
                                        {nowMs >= windowStart && nowMs <= windowEnd ? (
                                            <div
                                                title="Current time"
                                                className="absolute inset-y-0 w-0.5 bg-amber-500 shadow-[0_0_6px_rgba(245,158,11,0.8)]"
                                                style={{ left: `${pctOf(nowMs)}%` }}
                                            />
                                        ) : null}
                                    </div>
                                </div>
                            );
                        })
                    )}
                </div>

                {/* Time Axis */}
                <div className="relative hidden h-5 md:ml-[226px] md:block">
                    {axisLabels.map((m) => (
                        <span
                            key={m.pct}
                            className="absolute -translate-x-1/2 font-mono text-[11px] text-muted-foreground"
                            style={{ left: `${m.pct}%` }}
                        >
                            {m.label}
                        </span>
                    ))}
                </div>

                {/* Legend + Breakdown Tracker Link */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3 text-xs text-muted-foreground">
                    <div className="flex flex-wrap items-center gap-4">
                        <span className="inline-flex items-center gap-1.5">
                            <i className="inline-block h-3 w-4 rounded-xs bg-primary/50" />
                            Operator Timer (darker = multiple operators)
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                            <i className="inline-block h-3 w-4 rounded-xs bg-destructive/85" />
                            Machine Breakdown
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                            <i className="inline-block h-3 w-1.5 rounded-xs bg-emerald-600" />
                            Step Completed
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                            <i className="inline-block h-3 w-1 rounded-xs bg-amber-500" />
                            Current Time
                        </span>
                    </div>
                    <Button asChild variant="outline" size="sm" className="min-h-10 gap-1.5 text-xs font-semibold">
                        <Link href={TERMINAL_ROUTES.breakdownTracker}>
                            <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                            Machine Breakdown Tracker
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                    </Button>
                </div>
            </div>
        </div>
    );
}
