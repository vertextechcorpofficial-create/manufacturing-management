"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Clock, ExternalLink, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { parseUtc } from "@/lib/datetime";
import { cn } from "@/lib/utils";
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

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const PX_PER_HOUR = 110;

function formatDurationMinutes(minutes: number | null): string {
    if (minutes === null || !Number.isFinite(minutes) || minutes < 0) return "-";
    if (minutes < 60) return `${Math.round(minutes)} min`;
    const totalMins = Math.round(minutes);
    const days = Math.floor(totalMins / (60 * 24));
    const hours = Math.floor((totalMins % (60 * 24)) / 60);
    const mins = totalMins % 60;
    if (days > 0) return `${days}d ${hours}h`;
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}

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
    const [nowMs, setNowMs] = useState<number>(() => Date.now());
    const [isDragging, setIsDragging] = useState(false);

    const scrollRef = useRef<HTMLDivElement | null>(null);
    const dragRef = useRef<{ active: boolean; startX: number; startScrollLeft: number; pointerId: number | null }>({
        active: false,
        startX: 0,
        startScrollLeft: 0,
        pointerId: null,
    });
    const hasAutoScrolledRef = useRef(false);

    useEffect(() => {
        const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
        return () => window.clearInterval(timer);
    }, []);

    const currentShiftWindow = useMemo(
        () => getShiftWindowInZone(nowMs, 0, timeZone),
        [nowMs, timeZone]
    );

    const timelineBounds = useMemo(() => {
        if (!currentShiftWindow) return null;

        let earliestMs: number | null = null;
        let latestMs: number | null = null;

        const include = (ts: number | undefined | null) => {
            if (!ts || !Number.isFinite(ts)) return;
            if (earliestMs === null || ts < earliestMs) earliestMs = ts;
            if (latestMs === null || ts > latestMs) latestMs = ts;
        };

        for (const op of operators) {
            if (op.is_placeholder || !op.started_at) continue;
            include(parseUtc(op.started_at)?.getTime());
            include(op.stopped_at ? parseUtc(op.stopped_at)?.getTime() : nowMs);
        }
        for (const step of steps) {
            if (step.completed_at) include(parseUtc(step.completed_at)?.getTime());
        }
        for (const sess of shiftSessions) {
            if (sess.loggedAt) include(parseUtc(sess.loggedAt)?.getTime());
        }

        const bdFloor = (earliestMs ?? currentShiftWindow.windowStart) - DAY_MS;
        for (const bd of breakdownTickets) {
            const s = parseUtc(bd.reportedAt)?.getTime();
            const e = bd.resolvedAt ? parseUtc(bd.resolvedAt)?.getTime() : nowMs;
            if (s && s >= bdFloor) include(s);
            if (e && e >= bdFloor) include(e);
        }

        const defaultStart = currentShiftWindow.windowStart - 16 * HOUR_MS;
        const rawStart = earliestMs !== null ? Math.min(defaultStart, earliestMs - HOUR_MS) : defaultStart;
        const clampedStart = Math.max(currentShiftWindow.windowEnd - 14 * DAY_MS, rawStart);
        const rawEnd = Math.max(
            currentShiftWindow.windowEnd,
            latestMs !== null ? latestMs + HOUR_MS : currentShiftWindow.windowEnd,
            nowMs + HOUR_MS
        );

        const spanStart = Math.floor(clampedStart / HOUR_MS) * HOUR_MS;
        const spanEnd = Math.ceil(rawEnd / HOUR_MS) * HOUR_MS;
        const totalHours = Math.max(8, Math.round((spanEnd - spanStart) / HOUR_MS));
        const totalWidthPx = totalHours * PX_PER_HOUR;

        return { spanStart, spanEnd, totalHours, totalWidthPx };
    }, [currentShiftWindow, operators, steps, shiftSessions, breakdownTickets, nowMs]);

    const xPxOf = useCallback(
        (ts: number) => {
            if (!timelineBounds) return 0;
            const ratio = (ts - timelineBounds.spanStart) / (timelineBounds.spanEnd - timelineBounds.spanStart);
            return Math.max(0, Math.min(timelineBounds.totalWidthPx, ratio * timelineBounds.totalWidthPx));
        },
        [timelineBounds]
    );

    const scrollToNow = useCallback(
        (smooth = true) => {
            const el = scrollRef.current;
            if (!el || !timelineBounds) return;
            const targetX = xPxOf(nowMs);
            const left = Math.max(0, Math.min(el.scrollWidth - el.clientWidth, targetX - el.clientWidth * 0.75));
            el.scrollTo({ left, behavior: smooth ? "smooth" : "auto" });
        },
        [timelineBounds, nowMs, xPxOf]
    );

    useEffect(() => {
        if (!timelineBounds || !scrollRef.current || hasAutoScrolledRef.current) return;
        hasAutoScrolledRef.current = true;
        scrollToNow(false);
    }, [timelineBounds, scrollToNow]);

    const summary = useMemo(() => {
        const completedCount = steps.filter((s) =>
            ["completed", "done", "closed"].includes(String(s.status || "").trim().toLowerCase())
        ).length;

        if (!timelineBounds) {
            return { staffedHours: 0, breakdownMinutes: 0, mttrMin: null as number | null, completedCount, goodTotal: 0 };
        }

        let staffedMs = 0;
        let breakdownMs = 0;
        let resolvedBreakdowns = 0;
        let totalResolvedMs = 0;

        for (const op of operators) {
            if (op.is_placeholder || !op.started_at) continue;
            const s = parseUtc(op.started_at)?.getTime();
            const e = op.stopped_at ? parseUtc(op.stopped_at)?.getTime() : nowMs;
            if (s && e && e > s) staffedMs += e - s;
        }

        for (const bd of breakdownTickets) {
            const s = parseUtc(bd.reportedAt)?.getTime();
            const e = bd.resolvedAt ? parseUtc(bd.resolvedAt)?.getTime() : nowMs;
            if (!s || !e || e <= s) continue;
            if (bd.resolvedAt) {
                resolvedBreakdowns += 1;
                totalResolvedMs += e - s;
            }
            const a = Math.max(s, timelineBounds.spanStart);
            const b = Math.min(e, timelineBounds.spanEnd);
            if (b > a) breakdownMs += b - a;
        }

        const goodTotal = shiftSessions.reduce((sum, sess) => sum + Number(sess.goodQuantity || 0), 0);
        const mttrMin = resolvedBreakdowns > 0 ? Math.round(totalResolvedMs / resolvedBreakdowns / 60000) : null;

        return {
            staffedHours: staffedMs / HOUR_MS,
            breakdownMinutes: Math.round(breakdownMs / 60000),
            mttrMin,
            completedCount,
            goodTotal,
        };
    }, [timelineBounds, operators, breakdownTickets, shiftSessions, steps, nowMs]);

    const axisTicks = useMemo(() => {
        if (!timelineBounds) return [];
        const ticks: Array<{ ts: number; xPx: number; label: string; dayTag: string | null }> = [];
        let lastDate = "";
        for (let h = 0; h <= timelineBounds.totalHours; h += 1) {
            const ts = timelineBounds.spanStart + h * HOUR_MS;
            const formatted = formatZoneDateTime(new Date(ts).toISOString(), timeZone);
            const datePart = formatted !== "-" ? formatted.slice(5, 10) : "";
            const hm = formatted !== "-" ? formatted.slice(11, 16) : "-";
            const isNewDay = Boolean(datePart && datePart !== lastDate);
            if (datePart) lastDate = datePart;
            ticks.push({
                ts,
                xPx: h * PX_PER_HOUR,
                label: hm,
                dayTag: isNewDay ? datePart : null,
            });
        }
        return ticks;
    }, [timelineBounds, timeZone]);

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        if (e.button !== 0 || !scrollRef.current) return;
        dragRef.current = {
            active: true,
            startX: e.clientX,
            startScrollLeft: scrollRef.current.scrollLeft,
            pointerId: e.pointerId,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
        setIsDragging(true);
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!dragRef.current.active || !scrollRef.current) return;
        scrollRef.current.scrollLeft = dragRef.current.startScrollLeft - (e.clientX - dragRef.current.startX);
    };

    const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!dragRef.current.active) return;
        if (dragRef.current.pointerId !== null) {
            try {
                e.currentTarget.releasePointerCapture(dragRef.current.pointerId);
            } catch {
                // Ignore if already released
            }
        }
        dragRef.current.active = false;
        dragRef.current.pointerId = null;
        setIsDragging(false);
    };

    const timelineSteps = steps.map((step) => {
        const byOperator = new Map<number, StepOperatorRecord[]>();
        for (const log of operators) {
            if (log.is_placeholder || !log.started_at || Number(log.task_id) !== Number(step.id)) continue;
            const sessions = byOperator.get(log.user_id);
            if (sessions) sessions.push(log);
            else byOperator.set(log.user_id, [log]);
        }
        return { step, lanes: Array.from(byOperator.values()) };
    });

    if (!currentShiftWindow || !timelineBounds) {
        return (
            <div className="rounded-2xl border border-border/80 bg-card p-6 text-center text-sm text-muted-foreground">
                Waiting for configured timezone from General Settings (<span className="font-mono">-</span>).
            </div>
        );
    }

    function stepHeight(step: (typeof steps)[number], operatorCount: number) {
        const eventHeight = step.completed_at || step.breakdown_tickets?.length ? 16 : 0;
        return Math.max(48, operatorCount * 28 + eventHeight);
    }

    return (
        <div className="space-y-4">
            {/* Header */}
            <div className="flex flex-col gap-2 rounded-2xl border border-border/80 bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <div className="flex items-center gap-2">
                        <Clock className="h-4 w-4 text-primary" aria-hidden="true" />
                        <h3 className="text-base font-bold text-foreground">{currentShiftWindow.label}</h3>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                        Drag or scroll the timeline to view earlier hours up to the live timer
                        {timeZone ? ` (${timeZone})` : ""}.
                    </p>
                </div>
                <Button type="button" variant="outline" size="sm" onClick={() => scrollToNow(true)} className="text-xs font-semibold">
                    Current Time
                </Button>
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
                        {formatDurationMinutes(summary.breakdownMinutes)}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                        Avg. repair time: {formatDurationMinutes(summary.mttrMin)}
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
                        {formatQty(summary.goodTotal)}
                    </p>
                </div>
            </div>

            {/* Slidable Per-Step Lane Chart */}
            <div className="space-y-4 rounded-2xl border border-border/80 bg-card p-4 sm:p-5">
                {steps.length === 0 ? (
                    <p className="py-8 text-center text-sm text-muted-foreground">
                        No production steps configured for this order.
                    </p>
                ) : (
                    <div className="flex items-stretch overflow-hidden rounded-xl border border-border/70 bg-background">
                        {/* Sticky Step Column */}
                        <div className="w-[175px] shrink-0 border-r border-border/70 bg-card sm:w-[215px]">
                            <div className="flex h-8 items-center border-b border-border/70 bg-muted/30 px-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                                Production Step
                            </div>
                            <div className="divide-y divide-border/60">
                                {timelineSteps.map(({ step, lanes }) => (
                                    <div key={step.id} className="px-3" style={{ minHeight: stepHeight(step, lanes.length) }}>
                                        <div className="flex h-12 flex-col justify-center">
                                            <p className="truncate text-xs font-bold text-foreground sm:text-sm">
                                                {step.sequence_order}. {dash(step.name)}
                                            </p>
                                            <p className="truncate text-[11px] text-muted-foreground">
                                                {dash(step.work_center?.work_center_name || step.work_center_name)} ·{" "}
                                                <span className="font-semibold text-foreground">{dash(step.status)}</span>
                                            </p>
                                        </div>

                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Slidable Timeline Canvas */}
                        <div
                            ref={scrollRef}
                            onPointerDown={handlePointerDown}
                            onPointerMove={handlePointerMove}
                            onPointerUp={endDrag}
                            onPointerCancel={endDrag}
                            className={cn(
                                "min-w-0 flex-1 overflow-x-auto select-none",
                                isDragging ? "cursor-grabbing" : "cursor-grab"
                            )}
                        >
                            <div className="relative" style={{ width: `${timelineBounds.totalWidthPx}px` }}>
                                {/* Hourly Axis */}
                                <div className="relative h-8 border-b border-border/70 bg-muted/30">
                                    {axisTicks.map((tick) => (
                                        <div
                                            key={tick.ts}
                                            className="absolute top-0 flex h-full items-center border-l border-border/50 pl-1.5"
                                            style={{ left: `${tick.xPx}px` }}
                                        >
                                            <span className="whitespace-nowrap font-mono text-[10px] font-semibold text-muted-foreground">
                                                {tick.dayTag ? `${tick.dayTag} ` : ""}
                                                {tick.label}
                                            </span>
                                        </div>
                                    ))}
                                </div>

                                {/* Step Lanes */}
                                <div className="relative divide-y divide-border/60">
                                    <div className="pointer-events-none absolute inset-0">
                                        {axisTicks.map((tick) => (
                                            <div
                                                key={`grid-${tick.ts}`}
                                                className={cn(
                                                    "absolute inset-y-0 border-l",
                                                    tick.dayTag ? "border-primary/25" : "border-border/35"
                                                )}
                                                style={{ left: `${tick.xPx}px` }}
                                            />
                                        ))}
                                    </div>

                                    {timelineSteps.map(({ step, lanes }) => {
                                        const completedTs = step.completed_at ? parseUtc(step.completed_at)?.getTime() : null;
                                        const stepBreakdowns = step.breakdown_tickets || [];

                                        return (
                                            <div key={step.id} className="relative bg-muted/15" style={{ minHeight: stepHeight(step, lanes.length) }}>
                                                <div className="absolute inset-0">
                                                    {stepBreakdowns.map((bd) => {
                                                        const s = parseUtc(bd.reportedAt)?.getTime();
                                                        const e = bd.resolvedAt ? parseUtc(bd.resolvedAt)?.getTime() : nowMs;
                                                        if (!s || !e) return null;
                                                        const a = Math.max(s, timelineBounds.spanStart);
                                                        const b = Math.min(e, timelineBounds.spanEnd);
                                                        if (b <= a) return null;
                                                        const left = xPxOf(a);
                                                        const width = Math.max(8, xPxOf(b) - left);
                                                        return (
                                                            <div
                                                                key={`bd-${bd.id}`}
                                                                title={`Breakdown ${bd.ticketNo} (${bd.category}): ${bd.description}`}
                                                                className="absolute inset-y-0 bg-destructive/85"
                                                                style={{ left: `${left}px`, width: `${width}px` }}
                                                            />
                                                        );
                                                    })}

                                                    {completedTs && completedTs >= timelineBounds.spanStart && completedTs <= timelineBounds.spanEnd ? (
                                                        <div
                                                            title={`Completed at ${formatZoneDateTime(step.completed_at, timeZone)}`}
                                                            className="absolute inset-y-0 z-10 w-1 bg-emerald-600"
                                                            style={{ left: `${xPxOf(completedTs)}px` }}
                                                        />
                                                    ) : null}
                                                </div>
                                                {(Boolean(completedTs) || stepBreakdowns.length > 0) && <div aria-hidden="true" className="h-4" />}
                                                {lanes.map((sessions) => (
                                                    <div key={sessions[0].user_id} className="relative h-7">
                                                        {sessions.map((log, idx) => {
                                                            const s = parseUtc(log.started_at)?.getTime();
                                                            const e = log.stopped_at ? parseUtc(log.stopped_at)?.getTime() : nowMs;
                                                            if (!s || !e) return null;
                                                            const a = Math.max(s, timelineBounds.spanStart);
                                                            const b = Math.min(e, timelineBounds.spanEnd);
                                                            if (b <= a) return null;
                                                            const left = xPxOf(a);
                                                            const width = Math.max(6, xPxOf(b) - left);
                                                            return (
                                                                <div
                                                                    key={`op-${log.id}-${idx}`}
                                                                    title={`${log.user_name || `Operator #${log.user_id}`}: ${formatZoneDateTime(log.started_at, timeZone)} -> ${log.stopped_at ? formatZoneDateTime(log.stopped_at, timeZone) : "Running"}`}
                                                                    className="absolute inset-y-1 flex items-center justify-center overflow-hidden rounded-sm bg-primary text-primary-foreground"
                                                                    style={{ left: `${left}px`, width: `${width}px` }}
                                                                >
                                                                    <span className="truncate px-1.5 text-[11px] font-semibold">
                                                                        {log.user_name || `Operator #${log.user_id}`}
                                                                    </span>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                ))}
                                            </div>
                                        );
                                    })}

                                    {nowMs >= timelineBounds.spanStart && nowMs <= timelineBounds.spanEnd ? (
                                        <div
                                            title="Current time"
                                            className="pointer-events-none absolute inset-y-0 z-20 w-0.5 bg-amber-500 shadow-[0_0_6px_rgba(245,158,11,0.8)]"
                                            style={{ left: `${xPxOf(nowMs)}px` }}
                                        />
                                    ) : null}
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* Legend + Breakdown Tracker Link */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3 text-xs text-muted-foreground">
                    <div className="flex flex-wrap items-center gap-4">
                        <span className="inline-flex items-center gap-1.5">
                            <i className="inline-block h-3 w-4 rounded-xs bg-primary" />
                            Operator Timer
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
                    <Button asChild variant="outline" size="sm" className="gap-1.5 text-xs font-semibold">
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
