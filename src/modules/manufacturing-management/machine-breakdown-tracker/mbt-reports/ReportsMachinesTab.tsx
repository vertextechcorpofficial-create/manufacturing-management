"use client";

import React, { useMemo, useState } from "react";
import {
    formatDurationShort,
    formatPeso,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/mbt-reports/services/breakdown.helpers";
import type { MachineReportRow } from "@/modules/manufacturing-management/machine-breakdown-tracker/mbt-reports/services/reports.helpers";
import { SearchableCombobox } from "@/modules/manufacturing-management/machine-breakdown-tracker/mbt-reports/components/shared/SearchableCombobox";

interface ReportsMachinesTabProps {
    rows: MachineReportRow[];
    onOpenMachine: (machineId: number) => void;
}

type SortKey = "downtime" | "breakdowns" | "overhead" | "partsCost" | "name";

export function ReportsMachinesTab({ rows, onOpenMachine }: ReportsMachinesTabProps) {
    const [search, setSearch] = useState("");
    const [reviewOnly, setReviewOnly] = useState(false);
    const [sortBy, setSortBy] = useState<SortKey>("downtime");

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        return rows
            .filter((r) => {
                if (reviewOnly && r.reviewReasons.length === 0) return false;
                if (q) {
                    const hay =
                        `${r.machine.name} ${r.machine.departmentName} ${r.machine.classification}`.toLowerCase();
                    if (!hay.includes(q)) return false;
                }
                return true;
            })
            .sort((a, b) => {
                if (sortBy === "breakdowns") return b.breakdowns - a.breakdowns;
                if (sortBy === "overhead") return b.overheadLost - a.overheadLost;
                if (sortBy === "partsCost") return b.partsCost - a.partsCost;
                if (sortBy === "name") return a.machine.name.localeCompare(b.machine.name);
                return b.downtimeMs - a.downtimeMs;
            });
    }, [rows, search, reviewOnly, sortBy]);

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
                <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search machine..."
                    className="w-52 rounded-md border border-input bg-background px-2.5 py-1.5 text-xs"
                />
                <label className="inline-flex items-center gap-1.5 text-xs">
                    <input
                        type="checkbox"
                        checked={reviewOnly}
                        onChange={(e) => setReviewOnly(e.target.checked)}
                    />
                    ⚑ Review suggested only
                </label>
                <div className="ml-auto flex items-center gap-1.5 text-xs">
                    <span className="text-muted-foreground">Sort:</span>
                    <SearchableCombobox
                        size="xs"
                        className="w-36"
                        value={sortBy}
                        onChange={(v) => {
                            if (v) setSortBy(v as SortKey);
                        }}
                        searchPlaceholder="Sort by..."
                        options={[
                            { value: "downtime", label: "Downtime" },
                            { value: "breakdowns", label: "Breakdowns" },
                            { value: "overhead", label: "Overhead lost" },
                            { value: "partsCost", label: "Parts cost" },
                            { value: "name", label: "Machine name" },
                        ]}
                    />
                </div>
            </div>

            <div className="overflow-x-auto rounded-xl border">
                <table className="w-full text-left text-xs">
                    <thead className="border-b bg-muted/40 text-[11px] uppercase text-muted-foreground">
                        <tr>
                            <th className="px-3 py-2.5">Machine</th>
                            <th className="px-3 py-2.5 text-right">Breakdowns</th>
                            <th className="px-3 py-2.5 text-right">Downtime</th>
                            <th className="px-3 py-2.5 text-right">Overhead lost</th>
                            <th className="px-3 py-2.5 text-right">MTTR</th>
                            <th className="px-3 py-2.5 text-right">MTBF</th>
                            <th className="px-3 py-2.5 text-right">Repeats</th>
                            <th className="px-3 py-2.5 text-right">Parts cost</th>
                            <th className="px-3 py-2.5">Condition</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y">
                        {filtered.map((r) => (
                            <tr
                                key={r.machine.id}
                                onClick={() => onOpenMachine(r.machine.id)}
                                className="cursor-pointer hover:bg-muted/40"
                            >
                                <td className="px-3 py-2">
                                    <div className="font-medium">{r.machine.name}</div>
                                    <div className="text-[11px] text-muted-foreground">
                                        {r.machine.departmentName} · {r.machine.classification}
                                    </div>
                                </td>
                                <td className="px-3 py-2 text-right font-mono">{r.breakdowns}</td>
                                <td className="px-3 py-2 text-right font-mono">
                                    {(r.downtimeMs / 3_600_000).toFixed(1)}h
                                </td>
                                <td className="px-3 py-2 text-right font-mono">
                                    {formatPeso(r.overheadLost)}
                                </td>
                                <td className="px-3 py-2 text-right font-mono">
                                    {r.mttrMs !== null ? formatDurationShort(r.mttrMs) : "—"}
                                </td>
                                <td className="px-3 py-2 text-right font-mono">
                                    {r.mtbfHours !== null ? `${r.mtbfHours.toFixed(0)}h` : "—"}
                                </td>
                                <td className="px-3 py-2 text-right font-mono">{r.repeats}</td>
                                <td className="px-3 py-2 text-right font-mono">
                                    {formatPeso(r.partsCost)}
                                </td>
                                <td className="px-3 py-2">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <span>{r.machine.condition || "Good"}</span>
                                        {r.reviewReasons.length > 0 && (
                                            <span
                                                title={r.reviewReasons.join("; ")}
                                                className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800"
                                            >
                                                ⚑ Review
                                            </span>
                                        )}
                                    </div>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}
