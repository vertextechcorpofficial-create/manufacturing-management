"use client";

import React, { useMemo } from "react";
import { SLA_TARGETS } from "@/modules/manufacturing-management/machine-breakdown-tracker/mbt-reports/types/breakdown.constants";
import type {
    BreakdownTicket,
    MachineItem,
    TicketSeverity,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/mbt-reports/types/breakdown.types";
import {
    formatDurationShort,
    formatPeso,
    getDowntimeMs,
    parseTs,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/mbt-reports/services/breakdown.helpers";
import type {
    OverviewMetrics,
    TimelineBucket,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/mbt-reports/services/reports.helpers";

interface ReportsOverviewTabProps {
    overview: OverviewMetrics;
    prevOverview: OverviewMetrics;
    timeline: TimelineBucket[];
    tickets: BreakdownTicket[];
    machineById: Map<number, MachineItem>;
    nowMs: number;
}

export function ReportsOverviewTab({
    overview,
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
    const critCount = tickets.filter((t) => t.severity === "Critical").length;
    const majCount = tickets.filter((t) => t.severity === "Major").length;
    const minCount = tickets.filter((t) => t.severity === "Minor").length;
    const totalT = Math.max(1, tickets.length);

    const resolvedCount = tickets.filter((t) => t.stage === "resolved").length;
    const ackedTickets = tickets.filter((t) => t.acknowledgedAt);
    const ackOnTimeCount = ackedTickets.filter(
        (t) =>
            Math.max(0, parseTs(t.acknowledgedAt!) - parseTs(t.reportedAt)) <=
            SLA_TARGETS[t.severity].ackMinutes * 60_000
    ).length;
    const estOverheadLoss = useMemo(() => {
        let total = 0;
        for (const t of tickets) {
            const m = machineById.get(t.assetId);
            const rate = m?.overheadCostPerHour ?? 0;
            if (rate > 0) {
                total += (getDowntimeMs(t, nowMs) / 3_600_000) * rate;
            }
        }
        return total;
    }, [tickets, machineById, nowMs]);

    return (
        <div className="space-y-5">
            {/* 6 KPI cards */}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
                <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div>
                        <div className="text-[11px] font-medium text-slate-500">Breakdowns</div>
                        <div className="mt-1 font-mono text-2xl font-semibold text-slate-900">
                            {overview.breakdowns}
                        </div>
                    </div>
                    <div className="mt-2.5 text-[11px] text-slate-400">
                        {resolvedCount} resolved
                    </div>
                </div>
                <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div>
                        <div className="text-[11px] font-medium text-slate-500">
                            Total downtime
                        </div>
                        <div className="mt-1 font-mono text-2xl font-semibold text-slate-900">
                            {(overview.downtimeMs / 3_600_000).toFixed(1)} h
                        </div>
                    </div>
                    <div className="mt-2.5 text-[11px] text-slate-400">
                        ≈ {formatPeso(estOverheadLoss)} overhead
                    </div>
                </div>
                <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div>
                        <div className="text-[11px] font-medium text-slate-500">MTTR</div>
                        <div className="mt-1 font-mono text-2xl font-semibold text-slate-900">
                            {overview.mttrMs !== null ? formatDurationShort(overview.mttrMs) : "—"}
                        </div>
                    </div>
                    <div className="mt-2.5 text-[11px] text-slate-400">
                        report → verified running
                    </div>
                </div>
                <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div>
                        <div className="text-[11px] font-medium text-slate-500">MTBF (fleet)</div>
                        <div className="mt-1 font-mono text-2xl font-semibold text-slate-900">
                            {overview.mtbfHours !== null ? `${overview.mtbfHours.toFixed(1)} h` : "—"}
                        </div>
                    </div>
                    <div className="mt-2.5 text-[11px] text-slate-400">
                        running time per breakdown
                    </div>
                </div>
                <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div>
                        <div className="text-[11px] font-medium text-slate-500">
                            Acknowledged on time
                        </div>
                        <div className="mt-1 font-mono text-2xl font-semibold text-slate-900">
                            {overview.ackOnTimePct !== null ? `${overview.ackOnTimePct}%` : "—"}
                        </div>
                    </div>
                    <div
                        className={`mt-2.5 text-[11px] ${overview.ackOnTimePct !== null && overview.ackOnTimePct < 80
                                ? "font-medium text-rose-600"
                                : "text-slate-400"
                            }`}
                    >
                        {ackedTickets.length > 0
                            ? `${overview.ackOnTimePct !== null && overview.ackOnTimePct < 80 ? "⚠ " : ""}${ackOnTimeCount} of ${ackedTickets.length}`
                            : "No acknowledged tickets"}
                    </div>
                </div>
                <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div>
                        <div className="text-[11px] font-medium text-slate-500">
                            Repeat breakdowns
                        </div>
                        <div className="mt-1 font-mono text-2xl font-semibold text-slate-900">
                            {overview.repeats}
                        </div>
                    </div>
                    <div
                        className={`mt-2.5 text-[11px] ${overview.repeats > 0
                                ? "font-medium text-rose-600"
                                : "text-slate-400"
                            }`}
                    >
                        {overview.repeats > 0 ? "⚠ " : ""}same machine &amp; reason ≤ 7d
                    </div>
                </div>
            </div>

            {/* Breakdowns over time + Split */}
            <div className="grid gap-4 lg:grid-cols-3">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-2">
                    <div className="mb-3 flex items-center justify-between">
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                            Breakdowns over time
                        </h3>
                        <span className="text-[11px] text-slate-400">
                            {timeline.length} bucket{timeline.length === 1 ? "" : "s"}
                        </span>
                    </div>
                    <div className="relative flex h-40 items-end gap-1 overflow-x-auto border-b border-slate-200 pt-2">
                        <div className="pointer-events-none absolute inset-x-0 top-1/4 border-t border-dashed border-slate-100" />
                        <div className="pointer-events-none absolute inset-x-0 top-2/4 border-t border-dashed border-slate-100" />
                        <div className="pointer-events-none absolute inset-x-0 top-3/4 border-t border-dashed border-slate-100" />
                        {timeline.map((b, idx) => {
                            const barPx =
                                b.count > 0
                                    ? Math.max(12, Math.round((b.count / maxBucket) * 120))
                                    : 2;
                            return (
                                <div
                                    key={idx}
                                    title={`${b.label}: ${b.count} breakdown(s), ${b.downtimeHours}h downtime`}
                                    className="relative z-10 flex h-full min-w-[14px] flex-1 flex-col items-center justify-end gap-1"
                                >
                                    <div
                                        className={`w-full rounded-t-lg transition ${b.count > 0
                                                ? "bg-[#2a78d6] hover:bg-[#1e60b5]"
                                                : "bg-slate-200/70"
                                            }`}
                                        style={{ height: `${barPx}px` }}
                                    />
                                    <span className="h-3 truncate text-[9px] text-slate-400">
                                        {idx === 0 ||
                                            idx === timeline.length - 1 ||
                                            idx % Math.max(1, Math.floor(timeline.length / 6)) === 0
                                            ? b.label
                                            : ""}
                                    </span>
                                </div>
                            );
                        })}
                    </div>
                </div>

                <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 text-xs shadow-sm">
                    <h3 className="font-semibold uppercase tracking-wide text-slate-500">
                        By severity and source
                    </h3>
                    <div className="space-y-1.5">
                        <div className="flex justify-between text-[11px] text-slate-600">
                            <span>Severity</span>
                            <span className="font-mono">
                                {critCount}C · {majCount}M · {minCount}m
                            </span>
                        </div>
                        <div className="flex h-2 overflow-hidden rounded-full bg-slate-100">
                            <div
                                className="bg-red-600"
                                style={{ width: `${(critCount / totalT) * 100}%` }}
                            />
                            <div
                                className="bg-amber-500"
                                style={{ width: `${(majCount / totalT) * 100}%` }}
                            />
                            <div
                                className="bg-slate-400"
                                style={{ width: `${(minCount / totalT) * 100}%` }}
                            />
                        </div>
                    </div>
                    <div className="space-y-1.5">
                        <div className="flex justify-between text-[11px] text-slate-600">
                            <span>Source (⚡ SFE vs ✍ Manual)</span>
                            <span className="font-mono">
                                {sfeCount} / {tickets.length - sfeCount}
                            </span>
                        </div>
                        <div className="flex h-2 overflow-hidden rounded-full bg-slate-100">
                            <div
                                className="bg-indigo-600"
                                style={{ width: `${(sfeCount / totalT) * 100}%` }}
                            />
                            <div
                                className="bg-slate-400"
                                style={{
                                    width: `${((tickets.length - sfeCount) / totalT) * 100}%`,
                                }}
                            />
                        </div>
                    </div>
                    <div className="space-y-1.5">
                        <div className="flex justify-between text-[11px] text-slate-600">
                            <span>Machine stopped?</span>
                            <span className="font-mono">
                                {stoppedCount} stopped · {tickets.length - stoppedCount} slow
                            </span>
                        </div>
                        <div className="flex h-2 overflow-hidden rounded-full bg-slate-100">
                            <div
                                className="bg-rose-600"
                                style={{ width: `${(stoppedCount / totalT) * 100}%` }}
                            />
                            <div
                                className="bg-amber-400"
                                style={{
                                    width: `${((tickets.length - stoppedCount) / totalT) * 100}%`,
                                }}
                            />
                        </div>
                    </div>
                </div>
            </div>

            {/* Root cause, Top machines, Departments, SLA */}
            <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Downtime by root cause
                    </h3>
                    {byCause.length === 0 ? (
                        <p className="text-xs text-slate-400">No data in period.</p>
                    ) : (
                        <div className="space-y-2.5 text-xs">
                            {byCause.map((c) => {
                                const pct = Math.round(
                                    (c.ms / Math.max(1, byCause[0].ms)) * 100
                                );
                                return (
                                    <div key={c.label}>
                                        <div className="flex justify-between">
                                            <span className="truncate font-medium text-slate-700">
                                                {c.label}
                                            </span>
                                            <span className="font-mono text-slate-500">
                                                {(c.ms / 3_600_000).toFixed(1)}h ({c.count})
                                            </span>
                                        </div>
                                        <div className="mt-1 h-2 rounded-full bg-slate-100">
                                            <div
                                                className="h-full rounded-full bg-[#2a78d6]"
                                                style={{ width: `${pct}%` }}
                                            />
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Top machines by downtime
                    </h3>
                    {topMachines.length === 0 ? (
                        <p className="text-xs text-slate-400">No data in period.</p>
                    ) : (
                        <div className="space-y-2.5 text-xs">
                            {topMachines.map((m) => {
                                const pct = Math.round(
                                    (m.ms / Math.max(1, topMachines[0].ms)) * 100
                                );
                                return (
                                    <div key={m.name}>
                                        <div className="flex justify-between">
                                            <span className="truncate font-medium text-slate-700">
                                                {m.name}
                                            </span>
                                            <span className="font-mono text-slate-500">
                                                {(m.ms / 3_600_000).toFixed(1)}h ({m.count})
                                            </span>
                                        </div>
                                        <div className="mt-1 h-2 rounded-full bg-slate-100">
                                            <div
                                                className="h-full rounded-full bg-[#2a78d6]"
                                                style={{ width: `${pct}%` }}
                                            />
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Downtime by department
                    </h3>
                    {byDept.length === 0 ? (
                        <p className="text-xs text-slate-400">No data in period.</p>
                    ) : (
                        <div className="space-y-2.5 text-xs">
                            {byDept.map((d) => {
                                const pct = Math.round(
                                    (d.ms / Math.max(1, byDept[0].ms)) * 100
                                );
                                return (
                                    <div key={d.label}>
                                        <div className="flex justify-between">
                                            <span className="truncate font-medium text-slate-700">
                                                {d.label}
                                            </span>
                                            <span className="font-mono text-slate-500">
                                                {(d.ms / 3_600_000).toFixed(1)}h ({d.count})
                                            </span>
                                        </div>
                                        <div className="mt-1 h-2 rounded-full bg-slate-100">
                                            <div
                                                className="h-full rounded-full bg-[#2a78d6]"
                                                style={{ width: `${pct}%` }}
                                            />
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Response vs targets
                    </h3>
                    <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 text-[11px] text-slate-500">
                            <tr>
                                <th className="py-1.5 font-medium">Severity</th>
                                <th className="py-1.5 text-right font-medium">Tickets</th>
                                <th className="py-1.5 text-right font-medium">Ack target</th>
                                <th className="py-1.5 text-right font-medium">Ack on time</th>
                                <th className="py-1.5 text-right font-medium">Fix on time</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {slaBySeverity.map((s) => (
                                <tr key={s.sev}>
                                    <td className="py-2 font-medium text-slate-800">{s.sev}</td>
                                    <td className="py-2 text-right font-mono text-slate-700">
                                        {s.total}
                                    </td>
                                    <td className="py-2 text-right font-mono text-slate-500">
                                        {s.ackTarget}m
                                    </td>
                                    <td className="py-2 text-right font-mono">
                                        {s.ackPct !== null ? (
                                            <span
                                                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${s.ackPct >= 80
                                                        ? "bg-emerald-50 text-emerald-700"
                                                        : "bg-rose-50 text-rose-700"
                                                    }`}
                                            >
                                                {s.ackPct}%
                                            </span>
                                        ) : (
                                            "—"
                                        )}
                                    </td>
                                    <td className="py-2 text-right font-mono">
                                        {s.fixPct !== null ? (
                                            <span
                                                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${s.fixPct >= 80
                                                        ? "bg-emerald-50 text-emerald-700"
                                                        : "bg-rose-50 text-rose-700"
                                                    }`}
                                            >
                                                {s.fixPct}%
                                            </span>
                                        ) : (
                                            "—"
                                        )}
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
