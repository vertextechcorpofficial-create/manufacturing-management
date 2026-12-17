"use client";

import React, { useMemo, useState } from "react";
import { Download, Plus } from "lucide-react";
import { toast } from "sonner";
import { CUSTODY_PURPOSE_LABELS } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/spare-parts.constants";
import { todayYmd } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/services/spare-parts.helpers";
import { downloadCsv } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/services/spare-parts.export";
import { SearchableCombobox } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/components/shared/SearchableCombobox";
import {
    formatPeso,
    formatStamp,
    parseTs,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/services/breakdown.helpers";
import type { TechnicianOption } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/breakdown.types";
import type { SparePartsSnapshot } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/spare-parts.types";

interface WithTechniciansTabProps {
    snapshot: SparePartsSnapshot;
    technicians: TechnicianOption[];
    nowMs: number;
    onOpenIssue: () => void;
    onOpenCustody: (techName: string) => void;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function WithTechniciansTab({
    snapshot,
    technicians,
    nowMs,
    onOpenIssue,
    onOpenCustody,
}: WithTechniciansTabProps) {
    const [techFilter, setTechFilter] = useState("");
    const [partSearch, setPartSearch] = useState("");

    const partById = useMemo(
        () => new Map(snapshot.parts.map((p) => [p.id, p])),
        [snapshot.parts]
    );

    const groupedByTech = useMemo(() => {
        const q = partSearch.trim().toLowerCase();
        const byTech = new Map<
            string,
            Array<{
                partId: number;
                itemCode: string;
                partName: string;
                unit: string;
                unitCost: number;
                qty: number;
                lastIssuedMs: number;
            }>
        >();

        for (const c of snapshot.custody) {
            if (c.qty <= 0) continue;
            if (techFilter && c.technicianName !== techFilter) continue;
            const part = partById.get(c.partId);
            if (!part) continue;
            if (q && !`${part.itemCode} ${part.name}`.toLowerCase().includes(q)) continue;

            const list = byTech.get(c.technicianName) ?? [];
            list.push({
                partId: part.id,
                itemCode: part.itemCode,
                partName: part.name,
                unit: part.unit,
                unitCost: part.unitCost,
                qty: c.qty,
                lastIssuedMs: parseTs(c.lastIssuedAt) || parseTs(c.updatedAt) || nowMs,
            });
            byTech.set(c.technicianName, list);
        }

        return [...byTech.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    }, [snapshot.custody, partById, techFilter, partSearch, nowMs]);

    const recentDocs = useMemo(() => {
        const q = partSearch.trim().toLowerCase();
        return snapshot.custodyDocs
            .filter((d) => {
                if (techFilter && d.technicianName !== techFilter) return false;
                if (
                    q &&
                    !d.lines.some((l) => `${l.itemCode} ${l.partName}`.toLowerCase().includes(q))
                ) {
                    return false;
                }
                return true;
            })
            .slice(0, 15);
    }, [snapshot.custodyDocs, techFilter, partSearch]);

    const handleExport = () => {
        const rows = groupedByTech.flatMap(([tech, items]) =>
            items.map((it) => [
                tech,
                it.itemCode,
                it.partName,
                it.qty,
                it.unit,
                it.unitCost,
                it.qty * it.unitCost,
                new Date(it.lastIssuedMs).toISOString().slice(0, 10),
            ])
        );
        if (rows.length === 0) {
            toast.info("Nothing to export");
            return;
        }
        downloadCsv(`parts-with-technicians-${todayYmd()}.csv`, [
            [
                "Technician",
                "Item code",
                "Part",
                "Qty held",
                "Unit",
                "Unit cost (PHP)",
                "Value (PHP)",
                "Last issued",
            ],
            ...rows,
        ]);
        toast.success("Technician custody exported");
    };

    const techNames = useMemo(() => {
        const set = new Set<string>(technicians.map((t) => t.name));
        for (const c of snapshot.custody) set.add(c.technicianName);
        return [...set].sort();
    }, [technicians, snapshot.custody]);

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center gap-2 text-sm">
                <SearchableCombobox
                    size="sm"
                    className="w-48"
                    value={techFilter}
                    onChange={setTechFilter}
                    placeholder="All technicians"
                    searchPlaceholder="Search technician..."
                    clearable
                    options={techNames.map((t) => ({ value: t, label: t }))}
                />
                <input
                    value={partSearch}
                    onChange={(e) => setPartSearch(e.target.value)}
                    placeholder="Search part..."
                    className="h-9 w-48 rounded-md border border-input bg-background px-3 text-sm"
                />
                <span className="text-xs text-muted-foreground">
                    Parts released from the storeroom and not yet used. Still counted as company
                    stock.
                </span>
                <div className="ml-auto flex items-center gap-2">
                    <button
                        type="button"
                        onClick={handleExport}
                        className="inline-flex h-9 items-center gap-1.5 rounded-md border border-input bg-background px-3 text-sm font-medium hover:bg-muted"
                    >
                        <Download className="h-4 w-4" />
                        Export CSV
                    </button>
                    <button
                        type="button"
                        onClick={onOpenIssue}
                        className="inline-flex h-9 items-center gap-1.5 rounded-md bg-foreground px-3 text-sm font-semibold text-background hover:opacity-90"
                    >
                        <Plus className="h-4 w-4" />
                        Issue parts
                    </button>
                </div>
            </div>

            {groupedByTech.length === 0 ? (
                <div className="rounded-xl border border-border bg-card py-10 text-center text-sm text-muted-foreground">
                    No parts are currently with technicians.
                </div>
            ) : (
                <div className="overflow-x-auto rounded-xl border border-border bg-card">
                    <table className="w-full text-sm">
                        <thead className="border-b bg-muted/50 text-xs text-muted-foreground">
                            <tr>
                                <th className="px-3 py-2.5 text-left font-medium">Technician</th>
                                <th className="px-3 py-2.5 text-left font-medium">Holding</th>
                                <th className="px-3 py-2.5 text-right font-medium">Value</th>
                                <th className="px-3 py-2.5 text-left font-medium">
                                    Oldest item held
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {groupedByTech.map(([tech, items]) => {
                                const value = items.reduce((s, it) => s + it.qty * it.unitCost, 0);
                                const oldestMs = Math.min(...items.map((it) => it.lastIssuedMs));
                                const daysHeld = Math.max(0, Math.floor((nowMs - oldestMs) / DAY_MS));
                                const flagged = daysHeld >= 7;
                                return (
                                    <tr
                                        key={tech}
                                        onClick={() => onOpenCustody(tech)}
                                        className="cursor-pointer border-b last:border-0 hover:bg-muted/40"
                                    >
                                        <td className="whitespace-nowrap px-3 py-2.5 font-medium">
                                            {tech}
                                        </td>
                                        <td className="px-3 py-2.5 text-xs text-muted-foreground">
                                            {items
                                                .map((it) => `${it.partName} × ${it.qty}`)
                                                .join(", ")}
                                        </td>
                                        <td className="px-3 py-2.5 text-right font-mono">
                                            {formatPeso(value)}
                                        </td>
                                        <td
                                            className={`whitespace-nowrap px-3 py-2.5 text-xs ${
                                                flagged
                                                    ? "font-semibold text-amber-700"
                                                    : "text-muted-foreground"
                                            }`}
                                        >
                                            {flagged ? "⚠ " : ""}
                                            {daysHeld > 0
                                                ? `${daysHeld} day${daysHeld > 1 ? "s" : ""}`
                                                : "today"}
                                            {flagged ? " — check if still needed" : ""}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}

            {/* Recent issues and returns */}
            <div>
                <h3 className="mb-2 text-sm font-semibold">Recent issues and returns</h3>
                {recentDocs.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No issue or return documents yet.</p>
                ) : (
                    <div className="overflow-x-auto rounded-xl border border-border bg-card">
                        <table className="w-full text-sm">
                            <thead className="border-b bg-muted/50 text-xs text-muted-foreground">
                                <tr>
                                    <th className="px-3 py-2 text-left font-medium">Date</th>
                                    <th className="px-3 py-2 text-left font-medium">Document</th>
                                    <th className="px-3 py-2 text-left font-medium">Type</th>
                                    <th className="px-3 py-2 text-left font-medium">Technician</th>
                                    <th className="px-3 py-2 text-left font-medium">Items</th>
                                    <th className="px-3 py-2 text-left font-medium">For</th>
                                    <th className="px-3 py-2 text-left font-medium">
                                        Released / received by
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {recentDocs.map((d) => (
                                    <tr key={d.id} className="border-b last:border-0">
                                        <td className="whitespace-nowrap px-3 py-2 text-xs text-muted-foreground">
                                            {formatStamp(d.createdAt, nowMs)}
                                        </td>
                                        <td className="px-3 py-2 font-mono text-xs">{d.docNo}</td>
                                        <td className="px-3 py-2 text-xs">
                                            <span
                                                className={`rounded px-1.5 py-0.5 ${
                                                    d.docType === "issue"
                                                        ? "bg-sky-50 text-sky-800"
                                                        : "bg-emerald-50 text-emerald-800"
                                                }`}
                                            >
                                                {d.docType === "issue" ? "Issued" : "Returned"}
                                            </span>
                                        </td>
                                        <td className="px-3 py-2 text-xs">{d.technicianName}</td>
                                        <td className="px-3 py-2 text-xs text-muted-foreground">
                                            {d.lines
                                                .map((l) => `${l.partName} × ${l.qty}`)
                                                .join(", ")}
                                        </td>
                                        <td className="px-3 py-2 text-xs text-muted-foreground">
                                            {d.purpose
                                                ? `${CUSTODY_PURPOSE_LABELS[d.purpose]}${
                                                      d.refCode ? ` · ${d.refCode}` : ""
                                                  }`
                                                : "—"}
                                        </td>
                                        <td className="px-3 py-2 text-xs text-muted-foreground">
                                            {d.actorName}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    );
}
