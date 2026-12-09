"use client";

import React, { useMemo, useState } from "react";
import { Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { CUSTODY_PURPOSE_LABELS } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/types/spare-parts.constants";
import {
    formatPeso,
    formatStamp,
    parseTs,
} from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/services/breakdown.helpers";
import type {
    BreakdownTicket,
    MachineItem,
} from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/types/breakdown.types";
import type {
    SparePartCustodyDoc,
    SparePartsSnapshot,
} from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/types/spare-parts.types";
import type { CustodyActionInput } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/types/spare-parts.schema";

interface TechnicianCustodyModalProps {
    techName: string;
    snapshot: SparePartsSnapshot;
    tickets: BreakdownTicket[];
    machines: MachineItem[];
    nowMs: number;
    onClose: () => void;
    onOpenIssueMore: (techName: string) => void;
    onCustodyAction: (input: CustodyActionInput) => Promise<SparePartCustodyDoc>;
    onViewTicket: (ticketId: number) => void;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function TechnicianCustodyModal({
    techName,
    snapshot,
    tickets,
    machines,
    nowMs,
    onClose,
    onOpenIssueMore,
    onCustodyAction,
    onViewTicket,
}: TechnicianCustodyModalProps) {
    const [returnQtys, setReturnQtys] = useState<Record<number, string>>({});
    const [saving, setSaving] = useState(false);
    const [err, setErr] = useState<string | null>(null);

    const partById = useMemo(
        () => new Map(snapshot.parts.map((p) => [p.id, p])),
        [snapshot.parts]
    );
    const ticketByNo = useMemo(
        () => new Map(tickets.map((t) => [t.ticketNo, t])),
        [tickets]
    );
    const machineNameById = useMemo(
        () => new Map(machines.map((m) => [m.id, m.name])),
        [machines]
    );

    const heldRows = useMemo(
        () =>
            snapshot.custody
                .filter((c) => c.technicianName === techName && c.qty > 0)
                .map((c) => ({ custody: c, part: partById.get(c.partId) }))
                .filter(
                    (x): x is { custody: typeof x.custody; part: NonNullable<typeof x.part> } =>
                        Boolean(x.part)
                ),
        [snapshot.custody, techName, partById]
    );

    const totalValue = heldRows.reduce((s, r) => s + r.custody.qty * r.part.unitCost, 0);

    const usedFromCustody = useMemo(() => {
        const cutoff = nowMs - 90 * DAY_MS;
        return snapshot.movements
            .filter(
                (m) => m.fromCustody && m.actorName === techName && parseTs(m.movedAt) >= cutoff
            )
            .sort((a, b) => parseTs(b.movedAt) - parseTs(a.movedAt));
    }, [snapshot.movements, techName, nowMs]);

    const techDocs = useMemo(
        () => snapshot.custodyDocs.filter((d) => d.technicianName === techName),
        [snapshot.custodyDocs, techName]
    );

    const handleReturn = async () => {
        setErr(null);
        const lines: Array<{ partId: number; qty: number }> = [];
        for (const r of heldRows) {
            const q = parseInt(returnQtys[r.part.id] ?? "0", 10) || 0;
            if (q > 0) {
                if (q > r.custody.qty) {
                    setErr(
                        `${techName} only holds ${r.custody.qty} ${r.part.unit} of ${r.part.itemCode}.`
                    );
                    return;
                }
                lines.push({ partId: r.part.id, qty: q });
            }
        }
        if (lines.length === 0) {
            setErr("Enter the quantity being returned.");
            return;
        }
        setSaving(true);
        try {
            const doc = await onCustodyAction({
                action: "return",
                technicianName: techName,
                lines,
            });
            setReturnQtys({});
            toast.success(`${doc.docNo} — returned to storeroom`);
        } catch (error) {
            setErr(error instanceof Error ? error.message : "Failed to return parts.");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div
            className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/40 sm:items-center sm:p-6"
            onClick={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            <div className="flex h-full w-full flex-col overflow-hidden bg-background shadow-2xl sm:h-auto sm:max-h-[90vh] sm:max-w-2xl sm:rounded-2xl">
                <div className="flex items-start justify-between border-b px-5 py-4">
                    <div>
                        <h2 className="text-lg font-semibold">{techName}</h2>
                        <p className="text-xs text-muted-foreground">
                            {heldRows.length > 0
                                ? `Holding ${heldRows.length} part${heldRows.length > 1 ? "s" : ""} · ${formatPeso(totalValue)}`
                                : "Not holding any parts"}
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

                <div className="flex-1 space-y-6 overflow-y-auto p-5">
                    <section>
                        <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
                            Holding now
                        </h3>
                        {heldRows.length === 0 ? (
                            <p className="text-sm text-muted-foreground">Nothing held.</p>
                        ) : (
                            <>
                                <table className="w-full text-sm">
                                    <thead className="border-b text-xs text-muted-foreground">
                                        <tr>
                                            <th className="py-1.5 text-left font-medium">Part</th>
                                            <th className="py-1.5 text-right font-medium">Held</th>
                                            <th className="py-1.5 pl-4 text-left font-medium">
                                                Last issued
                                            </th>
                                            <th className="py-1.5 text-left font-medium">
                                                Return qty
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {heldRows.map(({ custody, part }) => (
                                            <tr key={part.id} className="border-b">
                                                <td className="py-1.5">
                                                    <span className="font-mono text-xs text-muted-foreground">
                                                        {part.itemCode}
                                                    </span>{" "}
                                                    {part.name}
                                                </td>
                                                <td className="py-1.5 text-right font-mono">
                                                    {custody.qty} {part.unit}
                                                </td>
                                                <td className="py-1.5 pl-4 text-xs text-muted-foreground">
                                                    {custody.lastIssuedAt
                                                        ? formatStamp(custody.lastIssuedAt, nowMs)
                                                        : "—"}
                                                </td>
                                                <td className="py-1.5">
                                                    <input
                                                        type="number"
                                                        min={0}
                                                        max={custody.qty}
                                                        value={returnQtys[part.id] ?? "0"}
                                                        onChange={(e) =>
                                                            setReturnQtys((prev) => ({
                                                                ...prev,
                                                                [part.id]: e.target.value,
                                                            }))
                                                        }
                                                        className="w-20 rounded-md border border-input bg-background px-2 py-1 font-mono text-sm"
                                                    />
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                                <p className="mt-2 text-[11px] text-muted-foreground">
                                    When {techName} logs parts on a repair ticket, these are used
                                    first, before the storeroom.
                                </p>
                            </>
                        )}
                        {err && <p className="mt-2 text-sm text-red-600">{err}</p>}
                    </section>

                    <section>
                        <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
                            Used from issued parts (last 90 days)
                        </h3>
                        {usedFromCustody.length === 0 ? (
                            <p className="text-sm text-muted-foreground">None.</p>
                        ) : (
                            <ul className="space-y-1 text-sm">
                                {usedFromCustody.map((m) => {
                                    const p = partById.get(m.partId);
                                    const ticket = ticketByNo.get(m.refCode);
                                    return (
                                        <li key={m.id}>
                                            <span className="mr-2 font-mono text-xs text-muted-foreground">
                                                {formatStamp(m.movedAt, nowMs)}
                                            </span>
                                            {p?.name ?? `#${m.partId}`} × {m.qty} —{" "}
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
                                            )}{" "}
                                            {m.assetId ? machineNameById.get(m.assetId) ?? "" : ""}
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </section>

                    <section>
                        <h3 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
                            Issue and return history
                        </h3>
                        {techDocs.length === 0 ? (
                            <p className="text-sm text-muted-foreground">None.</p>
                        ) : (
                            <ul className="space-y-1 text-sm">
                                {techDocs.map((d) => (
                                    <li key={d.id}>
                                        <span className="mr-2 font-mono text-xs text-muted-foreground">
                                            {formatStamp(d.createdAt, nowMs)}
                                        </span>
                                        <span className="mr-1 font-mono text-xs">{d.docNo}</span>
                                        {d.docType === "issue" ? "Issued" : "Returned"} —{" "}
                                        {d.lines.map((l) => `${l.partName} × ${l.qty}`).join(", ")}
                                        {d.purpose && (
                                            <span className="text-muted-foreground">
                                                {" "}
                                                ({CUSTODY_PURPOSE_LABELS[d.purpose]}
                                                {d.refCode ? ` · ${d.refCode}` : ""})
                                            </span>
                                        )}{" "}
                                        <span className="text-muted-foreground">
                                            by {d.actorName}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </section>
                </div>

                <div className="flex flex-wrap justify-end gap-2 border-t px-5 py-3">
                    <button
                        type="button"
                        onClick={() => onOpenIssueMore(techName)}
                        className="rounded-md border border-input px-4 py-2 text-sm"
                    >
                        Issue more parts
                    </button>
                    {heldRows.length > 0 && (
                        <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleReturn()}
                            className="inline-flex items-center gap-2 rounded-md bg-foreground px-4 py-2 text-sm font-semibold text-background disabled:opacity-50"
                        >
                            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                            Return to storeroom
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
}
