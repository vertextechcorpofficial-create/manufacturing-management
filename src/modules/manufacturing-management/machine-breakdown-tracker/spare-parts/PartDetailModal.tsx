"use client";

import React, { useMemo, useState } from "react";
import { SearchableCombobox } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/components/shared/SearchableCombobox";
import { Download, X } from "lucide-react";
import { toast } from "sonner";
import { MOVEMENT_KIND_LABEL } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/spare-parts.constants";
import {
    buildLedgerForPart,
    custodyTotalForPart,
    isPartLowStock,
    isPrOpen,
    onHandForPart,
    onOrderForPart,
    prLineOutstanding,
    todayYmd,
    toOrderForPart,
    usedInLastDays,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/services/spare-parts.helpers";
import { downloadCsv } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/services/spare-parts.export";
import {
    formatPeso,
    formatStamp,
    parseTs,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/services/breakdown.helpers";
import type {
    BreakdownTicket,
    MachineItem,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/breakdown.types";
import type {
    SparePart,
    SparePartsSnapshot,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/spare-parts.types";

interface PartDetailModalProps {
    part: SparePart;
    snapshot: SparePartsSnapshot;
    machines: MachineItem[];
    tickets: BreakdownTicket[];
    nowMs: number;
    onClose: () => void;
    onOpenReceive: (partId: number) => void;
    onOpenIssue: (partId: number) => void;
    onOpenAdjust: (partId: number) => void;
    onOpenEdit: (part: SparePart) => void;
    onOpenCreatePr: (supplierName: string) => void;
    onOpenPr: (prId: number) => void;
    onOpenReceipt: (receiptId: number) => void;
    onOpenCustody: (techName: string) => void;
    onViewTicket: (ticketId: number) => void;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function PartDetailModal({
    part,
    snapshot,
    machines,
    tickets,
    nowMs,
    onClose,
    onOpenReceive,
    onOpenIssue,
    onOpenAdjust,
    onOpenEdit,
    onOpenCreatePr,
    onOpenPr,
    onOpenReceipt,
    onOpenCustody,
    onViewTicket,
}: PartDetailModalProps) {
    const [tab, setTab] = useState<"overview" | "report">("overview");
    const [period, setPeriod] = useState<"30" | "90" | "year" | "all" | "custom">("90");
    const [fromDate, setFromDate] = useState(() => todayYmd(new Date(nowMs - 30 * DAY_MS)));
    const [toDate, setToDate] = useState(() => todayYmd(new Date(nowMs)));
    const [kindFilter, setKindFilter] = useState("");
    const [techFilter, setTechFilter] = useState("");

    const machineNameById = useMemo(
        () => new Map(machines.map((m) => [m.id, m.name])),
        [machines]
    );
    const ticketByNo = useMemo(
        () => new Map(tickets.map((t) => [t.ticketNo, t])),
        [tickets]
    );
    const receiptByNo = useMemo(
        () => new Map(snapshot.receipts.map((r) => [r.receiptNo, r])),
        [snapshot.receipts]
    );

    const ledger = useMemo(
        () => buildLedgerForPart(part.id, snapshot.movements),
        [part.id, snapshot.movements]
    );

    const partCustody = useMemo(
        () => snapshot.custody.filter((c) => c.partId === part.id && c.qty > 0),
        [part.id, snapshot.custody]
    );

    const withTechs = custodyTotalForPart(part.id, snapshot.custody);
    const onHand = onHandForPart(part, snapshot.custody);
    const onOrd = onOrderForPart(part.id, snapshot.purchaseRequests);
    const toOrd = toOrderForPart(part, snapshot.custody, snapshot.purchaseRequests);
    const low = isPartLowStock(part, snapshot.custody);
    const used30 = usedInLastDays(part.id, 30, snapshot.movements, nowMs);

    const openPrsForPart = useMemo(
        () =>
            snapshot.purchaseRequests.filter(
                (r) =>
                    isPrOpen(r) &&
                    r.lines.some((l) => l.partId === part.id && prLineOutstanding(l) > 0)
            ),
        [part.id, snapshot.purchaseRequests]
    );

    const report = useMemo(() => {
        const d0 = new Date(nowMs);
        d0.setHours(0, 0, 0, 0);
        let fromMs = 0;
        let toMs = nowMs;
        if (period === "custom") {
            fromMs = fromDate ? Date.parse(`${fromDate}T00:00:00`) : 0;
            toMs = toDate ? Date.parse(`${toDate}T23:59:59`) : nowMs;
        } else if (period === "year") {
            fromMs = new Date(d0.getFullYear(), 0, 1).getTime();
        } else if (period === "30" || period === "90") {
            fromMs = d0.getTime() - (Number(period) - 1) * DAY_MS;
        }

        const before = ledger.filter((m) => parseTs(m.movedAt) < fromMs);
        const inRange = ledger.filter(
            (m) => parseTs(m.movedAt) >= fromMs && parseTs(m.movedAt) <= toMs
        );
        const opening = before.length ? before[before.length - 1].balanceAfter : 0;
        const closing = inRange.length ? inRange[inRange.length - 1].balanceAfter : opening;

        const sumKind = (k: string) =>
            inRange.filter((m) => m.movementKind === k).reduce((a, m) => a + m.qty, 0);
        const received = sumKind("received") + sumKind("opening");
        const used = sumKind("used");
        const usedStore = inRange
            .filter((m) => m.movementKind === "used" && m.movementType === "out")
            .reduce((a, m) => a + m.qty, 0);
        const usedCustody = used - usedStore;
        const issued = sumKind("issued");
        const returned = sumKind("returned") + sumKind("custret");
        const adjNet = inRange
            .filter((m) => m.movementKind === "adjust")
            .reduce((a, m) => a + (m.movementType === "out" ? -m.qty : m.qty), 0);

        const rows = inRange.filter(
            (m) =>
                (!kindFilter ||
                    m.movementKind === kindFilter ||
                    (kindFilter === "received" && m.movementKind === "opening")) &&
                (!techFilter || m.actorName === techFilter)
        );

        const byTech = new Map<string, number>();
        const byMachine = new Map<string, number>();
        for (const m of inRange) {
            if (m.movementKind !== "used" && m.movementKind !== "returned") continue;
            const sign = m.movementKind === "used" ? 1 : -1;
            const tKey = m.actorName || "—";
            byTech.set(tKey, (byTech.get(tKey) ?? 0) + sign * m.qty);
            const mKey = m.assetId ? machineNameById.get(m.assetId) ?? `#${m.assetId}` : "Other";
            byMachine.set(mKey, (byMachine.get(mKey) ?? 0) + sign * m.qty);
        }

        const actors = [...new Set(ledger.map((m) => m.actorName).filter(Boolean))].sort();

        return {
            opening,
            closing,
            received,
            used,
            usedStore,
            usedCustody,
            issued,
            returned,
            adjNet,
            rows,
            byTech: [...byTech.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]),
            byMachine: [...byMachine.entries()]
                .filter(([, v]) => v > 0)
                .sort((a, b) => b[1] - a[1]),
            actors,
        };
    }, [ledger, period, fromDate, toDate, kindFilter, techFilter, nowMs, machineNameById]);

    const handleExportReport = () => {
        downloadCsv(`${part.itemCode}-movements-${todayYmd()}.csv`, [
            ["Stock movement report"],
            ["Item code", part.itemCode],
            ["Name", part.name],
            ["Unit", part.unit],
            [],
            ["Opening balance (storeroom)", report.opening],
            ["Received", report.received],
            ["Used from storeroom", report.usedStore],
            ["Issued to technicians", report.issued],
            ["Returned", report.returned],
            ["Count adjustments (net)", report.adjNet],
            ["Closing balance (storeroom)", report.closing],
            [],
            [
                "Date",
                "Type",
                "Reference",
                "Machine",
                "By",
                "Qty in",
                "Qty out",
                "From custody",
                "Balance after",
                "Note",
            ],
            ...report.rows.map((m) => [
                formatStamp(m.movedAt, nowMs),
                MOVEMENT_KIND_LABEL[m.movementKind],
                m.refCode,
                m.assetId ? machineNameById.get(m.assetId) ?? "" : "",
                m.actorName,
                m.movementType === "in" ? m.qty : "",
                m.movementType === "out" ? m.qty : "",
                m.movementType === "memo" ? m.qty : "",
                m.balanceAfter,
                m.note,
            ]),
        ]);
        toast.success(`${part.itemCode} movement report exported`);
    };

    const renderMovementTable = (rows: typeof ledger) => {
        if (rows.length === 0) {
            return <p className="py-3 text-sm text-muted-foreground">No movements.</p>;
        }
        return (
            <div className="overflow-x-auto">
                <table className="w-full text-xs">
                    <thead className="border-b text-muted-foreground">
                        <tr>
                            <th className="py-1.5 pr-2 text-left font-medium">Date</th>
                            <th className="py-1.5 pr-2 text-left font-medium">Type</th>
                            <th className="py-1.5 pr-2 text-left font-medium">Reference</th>
                            <th className="py-1.5 pr-2 text-left font-medium">By</th>
                            <th className="py-1.5 text-right font-medium">In</th>
                            <th className="py-1.5 text-right font-medium">Out</th>
                            <th className="py-1.5 text-right font-medium">Balance</th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((m) => {
                            const ticket = ticketByNo.get(m.refCode);
                            const rcv = receiptByNo.get(m.refCode);
                            return (
                                <tr key={m.id} className="border-b last:border-0">
                                    <td className="whitespace-nowrap py-1.5 pr-2 text-muted-foreground">
                                        {formatStamp(m.movedAt, nowMs)}
                                    </td>
                                    <td className="whitespace-nowrap py-1.5 pr-2">
                                        {MOVEMENT_KIND_LABEL[m.movementKind]}
                                        {m.fromCustody && (
                                            <div className="text-[10px] text-muted-foreground">
                                                from issued parts
                                            </div>
                                        )}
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
                                        ) : rcv ? (
                                            <button
                                                type="button"
                                                onClick={() => onOpenReceipt(rcv.id)}
                                                className="font-mono underline"
                                            >
                                                {m.refCode}
                                            </button>
                                        ) : (
                                            <span className="font-mono">{m.refCode}</span>
                                        )}
                                        {m.note && !ticket && (
                                            <span className="ml-1.5 text-muted-foreground">
                                                {m.note}
                                            </span>
                                        )}
                                    </td>
                                    <td className="whitespace-nowrap py-1.5 pr-2">
                                        {m.actorName}
                                    </td>
                                    <td className="py-1.5 text-right font-mono text-emerald-700">
                                        {m.movementType === "in" ? `+${m.qty}` : ""}
                                    </td>
                                    <td className="py-1.5 text-right font-mono">
                                        {m.movementType === "out" ? (
                                            `−${m.qty}`
                                        ) : m.movementType === "memo" ? (
                                            <span
                                                className="text-muted-foreground"
                                                title="Used from technician custody — storeroom balance unchanged"
                                            >
                                                ({m.qty})
                                            </span>
                                        ) : (
                                            ""
                                        )}
                                    </td>
                                    <td className="py-1.5 text-right font-mono">
                                        {m.balanceAfter}
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        );
    };

    return (
        <div
            className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/40 sm:items-center sm:p-6"
            onClick={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            <div className="flex h-full w-full flex-col overflow-hidden bg-background shadow-2xl sm:h-auto sm:max-h-[90vh] sm:max-w-3xl sm:rounded-2xl">
                <div className="border-b bg-background">
                    <div className="flex items-start justify-between gap-4 px-5 pb-2 pt-4">
                        <div className="min-w-0">
                            <div className="font-mono text-xs text-muted-foreground">
                                {part.itemCode}
                                {part.mfrPartNo ? ` · Mfr ${part.mfrPartNo}` : ""}
                            </div>
                            <h2 className="text-lg font-semibold">{part.name}</h2>
                            <div className="text-xs text-muted-foreground">
                                {part.category} · {part.storageLocation || "no location"} ·{" "}
                                {part.supplierName || "no supplier"}
                            </div>
                        </div>
                        <div className="shrink-0 text-right">
                            <div className="text-[11px] text-muted-foreground">Storeroom</div>
                            <div
                                className={`font-mono text-lg font-semibold ${
                                    low ? "text-rose-600" : ""
                                }`}
                            >
                                {part.storeroomQty} <span className="text-xs">{part.unit}</span>
                            </div>
                            {withTechs > 0 && (
                                <div className="text-[11px] text-muted-foreground">
                                    +{withTechs} with technicians
                                </div>
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            className="-mt-1 rounded-md p-1 text-muted-foreground hover:bg-muted"
                        >
                            <X className="h-5 w-5" />
                        </button>
                    </div>
                    <nav className="flex gap-5 px-5 text-sm">
                        {(
                            [
                                ["overview", "Overview"],
                                ["report", "Movement report"],
                            ] as const
                        ).map(([k, label]) => (
                            <button
                                key={k}
                                type="button"
                                onClick={() => setTab(k)}
                                className={`-mb-px border-b-2 py-2 ${
                                    tab === k
                                        ? "border-foreground font-semibold text-foreground"
                                        : "border-transparent text-muted-foreground hover:text-foreground"
                                }`}
                            >
                                {label}
                            </button>
                        ))}
                    </nav>
                </div>

                <div className="flex-1 space-y-5 overflow-y-auto p-5">
                    {tab === "overview" ? (
                        <>
                            <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
                                {[
                                    ["Storeroom", `${part.storeroomQty} ${part.unit}`, low ? "text-rose-600" : ""],
                                    ["With technicians", withTechs ? `${withTechs} ${part.unit}` : "—", ""],
                                    ["On order", onOrd ? `${onOrd} ${part.unit}` : "—", onOrd ? "text-sky-700" : ""],
                                    ["To order", toOrd || "—", toOrd ? "text-rose-600" : ""],
                                    ["Maintaining level", `${part.maintainingLevel} ${part.unit}`, ""],
                                    ["Unit cost", formatPeso(part.unitCost), ""],
                                    ["Used 30 days", `${used30} ${part.unit}`, ""],
                                    ["Location", part.storageLocation || "—", "font-sans text-sm"],
                                ].map(([label, val, cls]) => (
                                    <div key={String(label)} className="rounded-md bg-muted/50 py-2">
                                        <div className="text-[11px] text-muted-foreground">
                                            {label}
                                        </div>
                                        <div className={`font-mono font-semibold ${cls}`}>{val}</div>
                                    </div>
                                ))}
                            </div>

                            {low && (
                                <div
                                    className={`rounded-md border px-3 py-2 text-sm ${
                                        toOrd > 0
                                            ? "border-rose-200 bg-rose-50 text-rose-800"
                                            : "border-sky-200 bg-sky-50 text-sky-900"
                                    }`}
                                >
                                    ▼ {onHand > 0 ? "Below maintaining level" : "Out of stock"} (
                                    {onHand} on hand vs {part.maintainingLevel}).{" "}
                                    {toOrd > 0 ? (
                                        <>
                                            Request{" "}
                                            <b>
                                                {toOrd} {part.unit}
                                            </b>{" "}
                                            from {part.supplierName || "supplier"}.{" "}
                                            <button
                                                type="button"
                                                onClick={() => onOpenCreatePr(part.supplierName)}
                                                className="underline"
                                            >
                                                Create request →
                                            </button>
                                        </>
                                    ) : (
                                        "Covered by an open purchase request."
                                    )}
                                    {openPrsForPart.map((r) => (
                                        <button
                                            key={r.id}
                                            type="button"
                                            onClick={() => onOpenPr(r.id)}
                                            className="ml-2 font-mono underline"
                                        >
                                            {r.requestNo}
                                        </button>
                                    ))}
                                </div>
                            )}

                            {partCustody.length > 0 && (
                                <div>
                                    <div className="mb-1 text-xs font-semibold uppercase text-muted-foreground">
                                        With technicians
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                        {partCustody.map((c) => (
                                            <button
                                                key={c.id}
                                                type="button"
                                                onClick={() => onOpenCustody(c.technicianName)}
                                                className="rounded border px-2 py-0.5 text-xs hover:bg-muted"
                                            >
                                                {c.technicianName} · {c.qty} {part.unit}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            <div>
                                <div className="mb-1 text-xs font-semibold uppercase text-muted-foreground">
                                    Registered for
                                </div>
                                <div className="flex flex-wrap gap-1">
                                    {part.isGeneralUse ? (
                                        <span className="text-sm text-muted-foreground">
                                            General use — offered for every machine
                                        </span>
                                    ) : (
                                        part.machineIds.map((id) => (
                                            <span
                                                key={id}
                                                className="rounded border px-2 py-0.5 text-xs"
                                            >
                                                {machineNameById.get(id) ?? `Asset #${id}`}
                                            </span>
                                        ))
                                    )}
                                </div>
                            </div>

                            <div className="flex flex-wrap gap-2">
                                <button
                                    type="button"
                                    onClick={() => onOpenReceive(part.id)}
                                    className="flex-1 rounded-md bg-foreground py-2 text-sm font-semibold text-background"
                                >
                                    + Receive delivery
                                </button>
                                <button
                                    type="button"
                                    disabled={part.storeroomQty <= 0}
                                    onClick={() => onOpenIssue(part.id)}
                                    className="rounded-md border border-input px-3 py-2 text-sm disabled:opacity-40"
                                >
                                    Issue to technician
                                </button>
                                <button
                                    type="button"
                                    onClick={() => onOpenAdjust(part.id)}
                                    className="rounded-md border border-input px-3 py-2 text-sm"
                                >
                                    Adjust count
                                </button>
                                <button
                                    type="button"
                                    onClick={() => onOpenEdit(part)}
                                    className="rounded-md border border-input px-3 py-2 text-sm"
                                >
                                    Edit
                                </button>
                            </div>

                            <div>
                                <div className="mb-2 flex items-center justify-between">
                                    <span className="text-xs font-semibold uppercase text-muted-foreground">
                                        Latest movements
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => setTab("report")}
                                        className="text-xs text-muted-foreground underline hover:text-foreground"
                                    >
                                        Full movement report →
                                    </button>
                                </div>
                                {renderMovementTable([...ledger].reverse().slice(0, 8))}
                            </div>
                        </>
                    ) : (
                        <>
                            <div className="flex flex-wrap items-end gap-2 text-sm">
                                <div>
                                    <label className="mb-0.5 block text-[11px] text-muted-foreground">
                                        Period
                                    </label>
                                    <SearchableCombobox
                                        size="sm"
                                        className="w-36"
                                        value={period}
                                        onChange={(v) => {
                                            if (v)
                                                setPeriod(
                                                    v as
                                                        | "30"
                                                        | "90"
                                                        | "year"
                                                        | "all"
                                                        | "custom"
                                                );
                                        }}
                                        searchPlaceholder="Period..."
                                        options={[
                                            { value: "30", label: "Last 30 days" },
                                            { value: "90", label: "Last 90 days" },
                                            { value: "year", label: "This year" },
                                            { value: "all", label: "All time" },
                                            { value: "custom", label: "Custom range" },
                                        ]}
                                    />
                                </div>
                                {period === "custom" && (
                                    <>
                                        <div>
                                            <label className="mb-0.5 block text-[11px] text-muted-foreground">
                                                From
                                            </label>
                                            <input
                                                type="date"
                                                value={fromDate}
                                                onChange={(e) => setFromDate(e.target.value)}
                                                className="rounded-md border border-input px-2 py-1"
                                            />
                                        </div>
                                        <div>
                                            <label className="mb-0.5 block text-[11px] text-muted-foreground">
                                                To
                                            </label>
                                            <input
                                                type="date"
                                                value={toDate}
                                                onChange={(e) => setToDate(e.target.value)}
                                                className="rounded-md border border-input px-2 py-1"
                                            />
                                        </div>
                                    </>
                                )}
                                <div>
                                    <label className="mb-0.5 block text-[11px] text-muted-foreground">
                                        Type
                                    </label>
                                    <SearchableCombobox
                                        size="sm"
                                        className="w-44"
                                        value={kindFilter}
                                        onChange={setKindFilter}
                                        placeholder="All movements"
                                        searchPlaceholder="Search movement..."
                                        clearable
                                        options={[
                                            { value: "received", label: "Received" },
                                            { value: "used", label: "Used on tickets" },
                                            { value: "returned", label: "Returned from tickets" },
                                            { value: "issued", label: "Issued to technicians" },
                                            { value: "custret", label: "Returned by technicians" },
                                            { value: "adjust", label: "Count adjustments" },
                                        ]}
                                    />
                                </div>
                                <div>
                                    <label className="mb-0.5 block text-[11px] text-muted-foreground">
                                        By
                                    </label>
                                    <SearchableCombobox
                                        size="sm"
                                        className="w-40"
                                        value={techFilter}
                                        onChange={setTechFilter}
                                        placeholder="Everyone"
                                        searchPlaceholder="Search person..."
                                        clearable
                                        options={report.actors.map((a) => ({ value: a, label: a }))}
                                    />
                                </div>
                                <button
                                    type="button"
                                    onClick={handleExportReport}
                                    className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-input px-3 py-1.5 font-medium hover:bg-muted"
                                >
                                    <Download className="h-4 w-4" />
                                    Export CSV
                                </button>
                            </div>

                            <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-5">
                                {[
                                    ["Opening", String(report.opening), ""],
                                    ["Received", `+${report.received}`, "text-emerald-700"],
                                    ["Used / issued", `−${report.usedStore + report.issued}`, ""],
                                    [
                                        "Returned / adj.",
                                        `${report.returned + report.adjNet >= 0 ? "+" : "−"}${Math.abs(report.returned + report.adjNet)}`,
                                        "",
                                    ],
                                    ["Closing", String(report.closing), "font-bold"],
                                ].map(([l, v, c]) => (
                                    <div key={l} className="rounded-md bg-muted/50 py-2">
                                        <div className="text-[11px] text-muted-foreground">{l}</div>
                                        <div className={`font-mono font-semibold ${c}`}>
                                            {v}{" "}
                                            <span className="text-[10px] text-muted-foreground">
                                                {part.unit}
                                            </span>
                                        </div>
                                    </div>
                                ))}
                            </div>

                            <div className="grid gap-4 md:grid-cols-2">
                                <div className="rounded-md border p-3">
                                    <div className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
                                        Used by technician
                                    </div>
                                    {report.byTech.length === 0 ? (
                                        <p className="text-xs text-muted-foreground">
                                            Not used in this period.
                                        </p>
                                    ) : (
                                        <div className="space-y-1.5 text-xs">
                                            {report.byTech.map(([label, val]) => (
                                                <div
                                                    key={label}
                                                    className="flex items-center justify-between"
                                                >
                                                    <span>{label}</span>
                                                    <span className="font-mono">
                                                        {val} {part.unit} ·{" "}
                                                        {formatPeso(val * part.unitCost)}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                                <div className="rounded-md border p-3">
                                    <div className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
                                        Used by machine
                                    </div>
                                    {report.byMachine.length === 0 ? (
                                        <p className="text-xs text-muted-foreground">
                                            Not used in this period.
                                        </p>
                                    ) : (
                                        <div className="space-y-1.5 text-xs">
                                            {report.byMachine.map(([label, val]) => (
                                                <div
                                                    key={label}
                                                    className="flex items-center justify-between"
                                                >
                                                    <span className="truncate">{label}</span>
                                                    <span className="font-mono">
                                                        {val} {part.unit} ·{" "}
                                                        {formatPeso(val * part.unitCost)}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>

                            <div>
                                <div className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
                                    Movements ({report.rows.length})
                                </div>
                                {renderMovementTable([...report.rows].reverse())}
                            </div>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}
