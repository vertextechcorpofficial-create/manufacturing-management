"use client";

import React, { useMemo } from "react";
import { X } from "lucide-react";
import {
    formatPeso,
    formatStamp,
    parseTs,
} from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/services/breakdown.helpers";
import type {
    BreakdownTicket,
    MachineItem,
} from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/types/breakdown.types";
import type { SparePartsSnapshot } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/types/spare-parts.types";

interface TechnicianUsageModalProps {
    techName: string;
    days: number;
    snapshot: SparePartsSnapshot;
    machines: MachineItem[];
    tickets: BreakdownTicket[];
    nowMs: number;
    onClose: () => void;
    onViewTicket: (ticketId: number) => void;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function TechnicianUsageModal({
    techName,
    days,
    snapshot,
    machines,
    tickets,
    nowMs,
    onClose,
    onViewTicket,
}: TechnicianUsageModalProps) {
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

    const moves = useMemo(() => {
        const cutoff = nowMs - days * DAY_MS;
        return snapshot.movements
            .filter(
                (m) =>
                    (m.movementKind === "used" || m.movementKind === "returned") &&
                    m.actorName === techName &&
                    parseTs(m.movedAt) >= cutoff
            )
            .sort((a, b) => parseTs(b.movedAt) - parseTs(a.movedAt));
    }, [snapshot.movements, techName, days, nowMs]);

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
            onClick={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-background shadow-2xl">
                <div className="flex items-start justify-between border-b px-5 py-4">
                    <div>
                        <h2 className="text-lg font-semibold">{techName}</h2>
                        <p className="text-xs text-muted-foreground">
                            Parts taken in the last {days} days · {moves.length} line
                            {moves.length === 1 ? "" : "s"}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-md p-1 text-muted-foreground hover:bg-muted"
                    >
                        <X className="h-5 w-5" />
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto p-5">
                    {moves.length === 0 ? (
                        <p className="text-sm text-muted-foreground">No usage records found.</p>
                    ) : (
                        <table className="w-full text-xs">
                            <thead className="border-b text-muted-foreground">
                                <tr>
                                    <th className="py-1.5 text-left font-medium">Date</th>
                                    <th className="py-1.5 text-left font-medium">Part</th>
                                    <th className="py-1.5 text-right font-medium">Qty</th>
                                    <th className="py-1.5 pl-3 text-left font-medium">Machine</th>
                                    <th className="py-1.5 text-left font-medium">For</th>
                                    <th className="py-1.5 text-right font-medium">Value</th>
                                </tr>
                            </thead>
                            <tbody>
                                {moves.map((m) => {
                                    const p = partById.get(m.partId);
                                    const ticket = ticketByNo.get(m.refCode);
                                    const sign = m.movementKind === "returned" ? -1 : 1;
                                    const cost = m.unitCost ?? p?.unitCost ?? 0;
                                    return (
                                        <tr key={m.id} className="border-b last:border-0">
                                            <td className="whitespace-nowrap py-1.5 pr-2 text-muted-foreground">
                                                {formatStamp(m.movedAt, nowMs)}
                                            </td>
                                            <td className="py-1.5 pr-2">
                                                {p?.name ?? `#${m.partId}`}{" "}
                                                <span className="font-mono text-muted-foreground">
                                                    {p?.itemCode}
                                                </span>
                                            </td>
                                            <td className="py-1.5 text-right font-mono">
                                                {sign > 0 ? m.qty : `+${m.qty} returned`}{" "}
                                                {p?.unit ?? ""}
                                                {m.fromCustody && (
                                                    <div className="font-sans text-[10px] text-muted-foreground">
                                                        from issued parts
                                                    </div>
                                                )}
                                            </td>
                                            <td className="py-1.5 pl-3 pr-2">
                                                {m.assetId
                                                    ? machineNameById.get(m.assetId) ?? ""
                                                    : "—"}
                                            </td>
                                            <td className="py-1.5 pr-2">
                                                {ticket ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => onViewTicket(ticket.id)}
                                                        className="font-mono underline"
                                                    >
                                                        {m.refCode}
                                                    </button>
                                                ) : (
                                                    <span className="font-mono">{m.refCode}</span>
                                                )}
                                            </td>
                                            <td className="py-1.5 text-right font-mono">
                                                {formatPeso(sign * m.qty * cost)}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    )}
                </div>
            </div>
        </div>
    );
}
