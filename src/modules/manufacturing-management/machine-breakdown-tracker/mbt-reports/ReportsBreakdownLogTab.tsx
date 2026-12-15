"use client";

import React, { useMemo, useState } from "react";
import {
    BOARD_COLUMNS,
    SEVERITY_CONFIG,
    STAGE_INDEX,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/mbt-reports/types/breakdown.constants";
import type {
    BreakdownTicket,
    MachineItem,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/mbt-reports/types/breakdown.types";
import {
    computeOverdueInfo,
    formatDurationShort,
    formatStamp,
    getDowntimeMs,
    isTicketOpen,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/mbt-reports/services/breakdown.helpers";
import { SearchableCombobox } from "@/modules/manufacturing-management/machine-breakdown-tracker/mbt-reports/components/shared/SearchableCombobox";

interface ReportsBreakdownLogTabProps {
    tickets: BreakdownTicket[];
    machineById: Map<number, MachineItem>;
    nowMs: number;
    onViewTicket: (ticketId: number) => void;
}

export function ReportsBreakdownLogTab({
    tickets,
    machineById,
    nowMs,
    onViewTicket,
}: ReportsBreakdownLogTabProps) {
    const [search, setSearch] = useState("");
    const [stageFilter, setStageFilter] = useState<"all" | "open" | "resolved" | "overdue">("all");

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        return tickets.filter((t) => {
            if (stageFilter === "open" && !isTicketOpen(t)) return false;
            if (stageFilter === "resolved" && t.stage !== "resolved") return false;
            if (stageFilter === "overdue" && !computeOverdueInfo(t, nowMs)) return false;
            if (q) {
                const m = machineById.get(t.assetId);
                const hay =
                    `${t.ticketNo} ${m?.name ?? ""} ${t.category} ${t.rootCause ?? ""} ${t.technicianName ?? ""}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [tickets, machineById, nowMs, stageFilter, search]);

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
                <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search ticket, machine, root cause..."
                    className="w-60 rounded-md border border-input bg-background px-2.5 py-1.5 text-xs"
                />
                <SearchableCombobox
                    size="xs"
                    className="w-36"
                    value={stageFilter}
                    onChange={(v) => {
                        if (v)
                            setStageFilter(
                                v as "all" | "open" | "resolved" | "overdue"
                            );
                    }}
                    searchPlaceholder="Stage..."
                    options={[
                        { value: "all", label: "All stages" },
                        { value: "open", label: "Open only" },
                        { value: "resolved", label: "Resolved only" },
                        { value: "overdue", label: "Overdue only" },
                    ]}
                />
                <span className="ml-auto text-xs text-muted-foreground">
                    {filtered.length} ticket{filtered.length === 1 ? "" : "s"} · click a row to view
                </span>
            </div>

            <div className="overflow-x-auto rounded-xl border">
                <table className="w-full text-left text-xs">
                    <thead className="border-b bg-muted/40 text-[11px] uppercase text-muted-foreground">
                        <tr>
                            <th className="px-3 py-2.5">Ticket</th>
                            <th className="px-3 py-2.5">Machine</th>
                            <th className="px-3 py-2.5">Severity</th>
                            <th className="px-3 py-2.5">Stage</th>
                            <th className="px-3 py-2.5">Technician</th>
                            <th className="px-3 py-2.5">Reported</th>
                            <th className="px-3 py-2.5 text-right">Downtime</th>
                            <th className="px-3 py-2.5">Root cause</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y">
                        {filtered.map((t) => {
                            const m = machineById.get(t.assetId);
                            const sev = SEVERITY_CONFIG[t.severity];
                            return (
                                <tr
                                    key={t.id}
                                    onClick={() => onViewTicket(t.id)}
                                    className="cursor-pointer hover:bg-muted/40"
                                >
                                    <td className="whitespace-nowrap px-3 py-2 font-mono font-medium">
                                        {t.ticketNo}
                                        <span className="ml-1.5 text-[10px] text-muted-foreground">
                                            {t.source === "sfe" ? "⚡" : "✍"}
                                        </span>
                                    </td>
                                    <td className="px-3 py-2 font-medium">
                                        {m?.name ?? `Asset #${t.assetId}`}
                                    </td>
                                    <td className="px-3 py-2">
                                        <span
                                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${sev.badgeClass}`}
                                        >
                                            {t.severity}
                                        </span>
                                    </td>
                                    <td className="whitespace-nowrap px-3 py-2">
                                        {BOARD_COLUMNS[STAGE_INDEX[t.stage]].label}
                                    </td>
                                    <td className="px-3 py-2">
                                        {t.technicianName || (
                                            <span className="text-red-600">Unassigned</span>
                                        )}
                                    </td>
                                    <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                                        {formatStamp(t.reportedAt, nowMs)}
                                    </td>
                                    <td className="whitespace-nowrap px-3 py-2 text-right font-mono">
                                        {formatDurationShort(getDowntimeMs(t, nowMs))}
                                    </td>
                                    <td className="max-w-[200px] truncate px-3 py-2 text-muted-foreground">
                                        {t.rootCause || "—"}
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        </div>
    );
}
