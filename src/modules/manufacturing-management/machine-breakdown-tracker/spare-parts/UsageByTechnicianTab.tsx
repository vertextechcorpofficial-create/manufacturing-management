"use client";

import React, { useMemo, useState } from "react";
import { SearchableCombobox } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/components/shared/SearchableCombobox";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { todayYmd } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/services/spare-parts.helpers";
import { downloadCsv } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/services/spare-parts.export";
import {
    formatPeso,
    formatStamp,
    parseTs,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/services/breakdown.helpers";
import type {
    BreakdownTicket,
    MachineItem,
    TechnicianOption,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/breakdown.types";
import type { SparePartsSnapshot } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/spare-parts.types";

interface UsageByTechnicianTabProps {
    snapshot: SparePartsSnapshot;
    technicians: TechnicianOption[];
    machines: MachineItem[];
    tickets: BreakdownTicket[];
    nowMs: number;
    onOpenTechUsage: (techName: string, days: number) => void;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function UsageByTechnicianTab({
    snapshot,
    technicians,
    machines,
    tickets,
    nowMs,
    onOpenTechUsage,
}: UsageByTechnicianTabProps) {
    const [days, setDays] = useState<number>(30);
    const [techFilter, setTechFilter] = useState("");
    const [machineFilter, setMachineFilter] = useState("");

    const partById = useMemo(
        () => new Map(snapshot.parts.map((p) => [p.id, p])),
        [snapshot.parts]
    );
    const machineNameById = useMemo(
        () => new Map(machines.map((m) => [m.id, m.name])),
        [machines]
    );
    const ticketByNo = useMemo(
        () => new Map(tickets.map((t) => [t.ticketNo, t])),
        [tickets]
    );

    const matchingMoves = useMemo(() => {
        const cutoff = nowMs - days * DAY_MS;
        const mid = machineFilter ? Number(machineFilter) : null;
        return snapshot.movements.filter((m) => {
            if (m.movementKind !== "used" && m.movementKind !== "returned") return false;
            if (parseTs(m.movedAt) < cutoff) return false;
            if (techFilter && m.actorName !== techFilter) return false;
            if (mid && m.assetId !== mid) return false;
            return true;
        });
    }, [snapshot.movements, days, techFilter, machineFilter, nowMs]);

    const holdingValueOf = (tech: string) =>
        snapshot.custody
            .filter((c) => c.technicianName === tech && c.qty > 0)
            .reduce((s, c) => s + c.qty * (partById.get(c.partId)?.unitCost ?? 0), 0);

    const rows = useMemo(() => {
        const byTech = new Map<
            string,
            {
                tickets: Set<string>;
                value: number;
                parts: Map<string, number>;
                lastMs: number;
            }
        >();

        for (const m of matchingMoves) {
            const p = partById.get(m.partId);
            if (!p) continue;
            const key = m.actorName || "—";
            const rec = byTech.get(key) ?? {
                tickets: new Set<string>(),
                value: 0,
                parts: new Map<string, number>(),
                lastMs: 0,
            };
            const sign = m.movementKind === "returned" ? -1 : 1;
            const cost = m.unitCost ?? p.unitCost;
            rec.value += sign * m.qty * cost;
            rec.lastMs = Math.max(rec.lastMs, parseTs(m.movedAt));
            if (ticketByNo.has(m.refCode) || m.ticketId) rec.tickets.add(m.refCode);
            rec.parts.set(p.name, (rec.parts.get(p.name) ?? 0) + sign * m.qty);
            byTech.set(key, rec);
        }

        return [...byTech.entries()].sort((a, b) => b[1].value - a[1].value);
    }, [matchingMoves, partById, ticketByNo]);

    const handleExport = () => {
        if (matchingMoves.length === 0) {
            toast.info("No usage data to export");
            return;
        }
        downloadCsv(`technician-parts-usage-${todayYmd()}.csv`, [
            [
                "Date",
                "Technician",
                "Item code",
                "Part",
                "Qty used",
                "Qty returned",
                "Unit",
                "Value (PHP)",
                "Machine",
                "Reference",
            ],
            ...matchingMoves.map((m) => {
                const p = partById.get(m.partId);
                const sign = m.movementKind === "returned" ? -1 : 1;
                const cost = m.unitCost ?? p?.unitCost ?? 0;
                return [
                    formatStamp(m.movedAt, nowMs),
                    m.actorName,
                    p?.itemCode ?? "",
                    p?.name ?? "",
                    sign > 0 ? m.qty : "",
                    sign < 0 ? m.qty : "",
                    p?.unit ?? "",
                    sign * m.qty * cost,
                    m.assetId ? machineNameById.get(m.assetId) ?? "" : "",
                    m.refCode,
                ];
            }),
        ]);
        toast.success("Technician usage exported");
    };

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
                <SearchableCombobox
                    size="sm"
                    className="w-36"
                    value={String(days)}
                    onChange={(v) => {
                        if (v) setDays(Number(v));
                    }}
                    searchPlaceholder="Period..."
                    options={[
                        { value: "7", label: "Last 7 days" },
                        { value: "30", label: "Last 30 days" },
                        { value: "90", label: "Last 90 days" },
                    ]}
                />
                <SearchableCombobox
                    size="sm"
                    className="w-44"
                    value={techFilter}
                    onChange={setTechFilter}
                    placeholder="All technicians"
                    searchPlaceholder="Search technician..."
                    clearable
                    options={Array.from(
                        new Map(
                            technicians.map((t) => [
                                t.name.trim().toLowerCase(),
                                { value: t.name, label: t.name, sub: t.position || undefined },
                            ])
                        ).values()
                    )}
                />
                <SearchableCombobox
                    size="sm"
                    className="w-48"
                    value={machineFilter}
                    onChange={setMachineFilter}
                    placeholder="All machines"
                    searchPlaceholder="Search machine..."
                    clearable
                    options={machines.map((m) => ({ value: String(m.id), label: m.name }))}
                />
                <span className="text-xs text-muted-foreground">
                    Parts taken from stock for repairs, net of returns.
                </span>
                <button
                    type="button"
                    onClick={handleExport}
                    className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-md border border-input bg-background px-3 text-sm font-medium hover:bg-muted"
                >
                    <Download className="h-4 w-4" />
                    Export CSV
                </button>
            </div>

            {rows.length === 0 ? (
                <div className="rounded-xl border border-border bg-card py-10 text-center text-sm text-muted-foreground">
                    No parts used in this period.
                </div>
            ) : (
                <div className="overflow-x-auto rounded-xl border border-border bg-card">
                    <table className="w-full text-sm">
                        <thead className="border-b bg-muted/50 text-xs text-muted-foreground">
                            <tr>
                                <th className="px-3 py-2.5 text-left font-medium">Technician</th>
                                <th className="px-3 py-2.5 text-right font-medium">
                                    Repair tickets
                                </th>
                                <th className="px-3 py-2.5 text-left font-medium">
                                    Parts used (net of returns)
                                </th>
                                <th className="px-3 py-2.5 text-right font-medium">Value</th>
                                <th className="px-3 py-2.5 text-right font-medium">Holding now</th>
                                <th className="px-3 py-2.5 text-left font-medium">Last taken</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map(([name, rec]) => {
                                const topParts = [...rec.parts.entries()]
                                    .filter(([, q]) => q > 0)
                                    .sort((a, b) => b[1] - a[1]);
                                const holdVal = holdingValueOf(name);
                                return (
                                    <tr
                                        key={name}
                                        onClick={() => onOpenTechUsage(name, days)}
                                        className="cursor-pointer border-b last:border-0 hover:bg-muted/40"
                                    >
                                        <td className="px-3 py-2.5 font-medium">{name}</td>
                                        <td className="px-3 py-2.5 text-right font-mono">
                                            {rec.tickets.size}
                                        </td>
                                        <td className="px-3 py-2.5 text-xs text-muted-foreground">
                                            {topParts
                                                .slice(0, 4)
                                                .map(([pName, q]) => `${pName} × ${q}`)
                                                .join(", ")}
                                            {topParts.length > 4
                                                ? ` +${topParts.length - 4} more`
                                                : ""}
                                        </td>
                                        <td className="px-3 py-2.5 text-right font-mono">
                                            {formatPeso(rec.value)}
                                        </td>
                                        <td className="px-3 py-2.5 text-right font-mono text-xs">
                                            {holdVal > 0 ? formatPeso(holdVal) : "—"}
                                        </td>
                                        <td className="whitespace-nowrap px-3 py-2.5 text-xs text-muted-foreground">
                                            {formatStamp(new Date(rec.lastMs).toISOString(), nowMs)}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}
