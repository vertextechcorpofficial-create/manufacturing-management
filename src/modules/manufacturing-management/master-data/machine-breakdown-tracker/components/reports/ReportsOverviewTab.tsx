"use client";

import React, { useMemo } from "react";
import { SLA_TARGETS } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/types/breakdown.constants";
import type {
    BreakdownTicket,
    MachineItem,
    TicketSeverity,
} from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/types/breakdown.types";
import {
    formatDurationShort,
    getDowntimeMs,
    parseTs,
} from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/services/breakdown.helpers";
import type {
    OverviewMetrics,
    TimelineBucket,
} from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/services/reports.helpers";

interface ReportsOverviewTabProps {
    overview: OverviewMetrics;
    prevOverview: OverviewMetrics;
    timeline: TimelineBucket[];
    tickets: BreakdownTicket[];
    machineById: Map<number, MachineItem>;
    nowMs: number;
}

function deltaChip(
    curr: number | null,
    prev: number | null,
    higherIsBetter: boolean,
    formatDiff: (diff: number) => string
) {
    if (curr === null || prev === null) return null;
    const diff = curr - prev;
    if (Math.abs(diff) < 0.01) {
        return <span className="text-[11px] text-muted-foreground">No change vs prev</span>;
    }
    const isGood = higherIsBetter ? diff > 0 : diff < 0;
    return (
        <span
            className={`text-[11px] font-medium ${isGood ? "text-emerald-700" : "text-red-600"}`}
        >
            {diff > 0 ? "▲" : "▼"} {formatDiff(Math.abs(diff))} vs prev
        </span>
    );
}

export function ReportsOverviewTab({
    overview,
    prevOverview,
    timeline,
    tickets,
    machineById,
    nowMs,
}: ReportsOverviewTabProps) {
    const maxBucket = useMemo(
        () => Math.max(1, ...timeline.map((b) => b.count)),
        [timeline]
    );

    const byCause = useMemo(() => {
        const map = new Map<string, { count: number; ms: number }>();
        for (const t of tickets) {
            const k = t.rootCause || "Unclassified";
            const cur = map.get(k) ?? { count: 0, ms: 0 };
            cur.count += 1;
            cur.ms += getDowntimeMs(t, nowMs);
            map.set(k, cur);
        }
        return Array.from(map.entries())
            .map(([label, v]) => ({ label, ...v }))
            .sort((a, b) => b.ms - a.ms)
            .slice(0, 8);
    }, [tickets, nowMs]);

    const byDept = useMemo(() => {
        const map = new Map<string, { count: number; ms: number }>();
        for (const t of tickets) {
            const k = machineById.get(t.assetId)?.departmentName || "Unassigned";
            const cur = map.get(k) ?? { count: 0, ms: 0 };
            cur.count += 1;
            cur.ms += getDowntimeMs(t, nowMs);
            map.set(k, cur);
        }
        return Array.from(map.entries())
            .map(([label, v]) => ({ label, ...v }))
            .sort((a, b) => b.ms - a.ms);
    }, [tickets, machineById, nowMs]);

    const topMachines = useMemo(() => {
        const map = new Map<number, { name: string; count: number; ms: number }>();
        for (const t of tickets) {
            const m = machineById.get(t.assetId);
            const cur = map.get(t.assetId) ?? {
                name: m?.name ?? `Asset #${t.assetId}`,
                count: 0,
                ms: 0,
            };
            cur.count += 1;
            cur.ms += getDowntimeMs(t, nowMs);
            map.set(t.assetId, cur);
        }
        return Array.from(map.values())
            .sort((a, b) => b.ms - a.ms)
            .slice(0, 8);
    }, [tickets, machineById, nowMs]);

    const slaBySeverity = useMemo(() => {
        const levels: TicketSeverity[] = ["Critical", "Major", "Minor"];
        return levels.map((sev) => {
            const list = tickets.filter((t) => t.severity === sev);
            const acked = list.filter((t) => t.acknowledgedAt);
            const ackOk = acked.filter(
                (t) =>
                    Math.max(0, parseTs(t.acknowledgedAt!) - parseTs(t.reportedAt)) <=
                    SLA_TARGETS[sev].ackMinutes * 60_000
            ).length;
            const resolved = list.filter((t) => t.stage === "resolved" && t.resolvedAt);
            const fixOk = resolved.filter(
                (t) => getDowntimeMs(t, nowMs) <= SLA_TARGETS[sev].fixMinutes * 60_000
            ).length;
            return {
                sev,
                total: list.length,
                ackTarget: SLA_TARGETS[sev].ackMinutes,
                fixTargetMin: SLA_TARGETS[sev].fixMinutes,
                ackPct: acked.length ? Math.round((ackOk / acked.length) * 100) : null,
                fixPct: resolved.length ? Math.round((fixOk / resolved.length) * 100) : null,
            };
        });
    }, [tickets, nowMs]);

    const sfeCount = tickets.filter((t) => t.source === "sfe").length;
    const stoppedCount = tickets.filter((t) => t.productionStopped).length;

    return (
        <div className="space-y-5">
            {/* 6 KPI cards */}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
                <div className="rounded-xl border bg-card p-3.5">
                    <div className="text-[11px] text-muted-foreground">Breakdowns</div>
                    <div className="mt-1 font-mono text-2xl font-semibold">
                        {overview.breakdowns}
                    </div>
                    {deltaChip(overview.breakdowns, prevOverview.breakdowns, false, (d) => `${d}`)}
                </div>
                <div className="rounded-xl border bg-card p-3.5">
                    <div className="text-[11px] text-muted-foreground">Downtime</div>
                    <div className="mt-1 font-mono text-2xl font-semibold">
                        {(overview.downtimeMs / 3_600_000).toFixed(1)}h
                    </div>
                    {deltaChip(
                        overview.downtimeMs / 3_600_000,
                        prevOverview.downtimeMs / 3_600_000,
                        false,
                        (d) => `${d.toFixed(1)}h`
                    )}
                </div>
                <div className="rounded-xl border bg-card p-3.5">
                    <div className="text-[11px] text-muted-foreground">MTTR</div>
                    <div className="mt-1 font-mono text-2xl font-semibold">
                        {overview.mttrMs !== null ? formatDurationShort(overview.mttrMs) : "—"}
                    </div>
                    {deltaChip(
                        overview.mttrMs !== null ? overview.mttrMs / 60_000 : null,
                        prevOverview.mttrMs !== null ? prevOverview.mttrMs / 60_000 : null,
                        false,
                        (d) => `${Math.round(d)}m`
                    )}
                </div>
                <div className="rounded-xl border bg-card p-3.5">
                    <div className="text-[11px] text-muted-foreground">MTBF</div>
                    <div className="mt-1 font-mono text-2xl font-semibold">
                        {overview.mtbfHours !== null ? `${overview.mtbfHours.toFixed(0)}h` : "—"}
                    </div>
                    {deltaChip(
                        overview.mtbfHours,
                        prevOverview.mtbfHours,
                        true,
                        (d) => `${d.toFixed(0)}h`
                    )}
                </div>
                <div className="rounded-xl border bg-card p-3.5">
                    <div className="text-[11px] text-muted-foreground">Ack on time</div>
                    <div className="mt-1 font-mono text-2xl font-semibold">
                        {overview.ackOnTimePct !== null ? `${overview.ackOnTimePct}%` : "—"}
                    </div>
                    {deltaChip(
                        overview.ackOnTimePct,
                        prevOverview.ackOnTimePct,
                        true,
                        (d) => `${d}%`
                    )}
                </div>
                <div className="rounded-xl border bg-card p-3.5">
                    <div className="text-[11px] text-muted-foreground">Repeats (7d)</div>
                    <div className="mt-1 font-mono text-2xl font-semibold">{overview.repeats}</div>
                    {deltaChip(overview.repeats, prevOverview.repeats, false, (d) => `${d}`)}
                </div>
            </div>

            {/* Breakdowns over time + Split */}
            <div className="grid gap-4 lg:grid-cols-3">
                <div className="rounded-xl border bg-card p-4 lg:col-span-2">
                    <div className="mb-3 flex items-center justify-between">
                        <h3 className="text-xs font-semibold uppercase text-muted-foreground">
                            Breakdowns over time
                        </h3>
                        <span className="text-[11px] text-muted-foreground">
                            {timeline.length} bucket{timeline.length === 1 ? "" : "s"}
                        </span>
                    </div>
                    <div className="flex h-36 items-end gap-1 overflow-x-auto pt-2">
                        {timeline.map((b, idx) => (
                            <div
                                key={idx}
                                title={`${b.label}: ${b.count} breakdown(s), ${b.downtimeHours}h downtime`}
                                className="flex min-w-[14px] flex-1 flex-col items-center justify-end gap-1"
                            >
                                <div
                                    className="w-full rounded-t bg-foreground/80 transition hover:bg-foreground"
                                    style={{
                                        height: `${Math.max(b.count > 0 ? 12 : 2, (b.count / maxBucket) * 100)}%`,
                                    }}
                                />
                                {(idx === 0 ||
                                    idx === timeline.length - 1 ||
                                    idx % Math.max(1, Math.floor(timeline.length / 6)) === 0) && (
                                    <span className="truncate text-[9px] text-muted-foreground">
                                        {b.label}
                                    </span>
                                )}
                            </div>
                        ))}
                    </div>
                </div>

                <div className="space-y-3 rounded-xl border bg-card p-4 text-xs">
                    <h3 className="font-semibold uppercase text-muted-foreground">
                        Ticket breakdown
                    </h3>
                    <div className="space-y-1.5">
                        <div className="flex justify-between">
                            <span>⚡ Shop Floor Execution</span>
                            <span className="font-mono font-semibold">{sfeCount}</span>
                        </div>
                        <div className="flex justify-between">
                            <span>✍ Manual reports</span>
                            <span className="font-mono font-semibold">
                                {tickets.length - sfeCount}
                            </span>
                        </div>
                        <div className="my-2 border-t" />
                        <div className="flex justify-between">
                            <span>Machine stopped</span>
                            <span className="font-mono font-semibold text-red-600">
                                {stoppedCount}
                            </span>
                        </div>
                        <div className="flex justify-between">
                            <span>Running slow</span>
                            <span className="font-mono font-semibold text-amber-700">
                                {tickets.length - stoppedCount}
                            </span>
                        </div>
                    </div>
                </div>
            </div>

            {/* Root cause, Top machines, Departments, SLA */}
            <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-xl border bg-card p-4">
                    <h3 className="mb-3 text-xs font-semibold uppercase text-muted-foreground">
                        Downtime by root cause
                    </h3>
                    {byCause.length === 0 ? (
                        <p className="text-xs text-muted-foreground">No data in period.</p>
                    ) : (
                        <div className="space-y-2 text-xs">
                            {byCause.map((c) => {
                                const pct = Math.round(
                                    (c.ms / Math.max(1, byCause[0].ms)) * 100
                                );
                                return (
                                    <div key={c.label}>
                                        <div className="flex justify-between">
                                            <span className="truncate">{c.label}</span>
                                            <span className="font-mono text-muted-foreground">
                                                {(c.ms / 3_600_000).toFixed(1)}h ({c.count})
                                            </span>
                                        </div>
                                        <div className="mt-1 h-1.5 rounded-full bg-muted">
                                            <div
                                                className="h-full rounded-full bg-amber-500"
                                                style={{ width: `${pct}%` }}
                                            />
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                <div className="rounded-xl border bg-card p-4">
                    <h3 className="mb-3 text-xs font-semibold uppercase text-muted-foreground">
                        Top machines by downtime
                    </h3>
                    {topMachines.length === 0 ? (
                        <p className="text-xs text-muted-foreground">No data in period.</p>
                    ) : (
                        <div className="space-y-2 text-xs">
                            {topMachines.map((m) => {
                                const pct = Math.round(
                                    (m.ms / Math.max(1, topMachines[0].ms)) * 100
                                );
                                return (
                                    <div key={m.name}>
                                        <div className="flex justify-between">
                                            <span className="truncate font-medium">{m.name}</span>
                                            <span className="font-mono text-muted-foreground">
                                                {(m.ms / 3_600_000).toFixed(1)}h ({m.count})
                                            </span>
                                        </div>
                                        <div className="mt-1 h-1.5 rounded-full bg-muted">
                                            <div
                                                className="h-full rounded-full bg-red-500"
                                                style={{ width: `${pct}%` }}
                                            />
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                <div className="rounded-xl border bg-card p-4">
                    <h3 className="mb-3 text-xs font-semibold uppercase text-muted-foreground">
                        Downtime by department
                    </h3>
                    {byDept.length === 0 ? (
                        <p className="text-xs text-muted-foreground">No data in period.</p>
                    ) : (
                        <div className="space-y-2 text-xs">
                            {byDept.map((d) => (
                                <div key={d.label} className="flex justify-between">
                                    <span>{d.label}</span>
                                    <span className="font-mono">
                                        {(d.ms / 3_600_000).toFixed(1)}h ({d.count})
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                <div className="rounded-xl border bg-card p-4">
                    <h3 className="mb-3 text-xs font-semibold uppercase text-muted-foreground">
                        Response &amp; fix vs. SLA targets
                    </h3>
                    <table className="w-full text-left text-xs">
                        <thead className="border-b text-[11px] text-muted-foreground">
                            <tr>
                                <th className="py-1.5">Severity</th>
                                <th className="py-1.5 text-right">Tickets</th>
                                <th className="py-1.5 text-right">Ack target</th>
                                <th className="py-1.5 text-right">Ack on time</th>
                                <th className="py-1.5 text-right">Fix on time</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y">
                            {slaBySeverity.map((s) => (
                                <tr key={s.sev}>
                                    <td className="py-2 font-medium">{s.sev}</td>
                                    <td className="py-2 text-right font-mono">{s.total}</td>
                                    <td className="py-2 text-right font-mono text-muted-foreground">
                                        {s.ackTarget}m
                                    </td>
                                    <td className="py-2 text-right font-mono">
                                        {s.ackPct !== null ? `${s.ackPct}%` : "—"}
                                    </td>
                                    <td className="py-2 text-right font-mono">
                                        {s.fixPct !== null ? `${s.fixPct}%` : "—"}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
}
