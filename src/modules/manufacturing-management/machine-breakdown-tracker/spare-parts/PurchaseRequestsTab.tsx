"use client";

import React, { useMemo, useState } from "react";
import { SearchableCombobox } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/components/shared/SearchableCombobox";
import { Download, Plus } from "lucide-react";
import { toast } from "sonner";
import { PR_STATUS_CONFIG } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/spare-parts.constants";
import {
    custodyTotalForPart,
    formatDateShortYmd,
    isPartLowStock,
    isPrOpen,
    lastPurchaseForPart,
    onOrderForPart,
    prLineOutstanding,
    prTotals,
    todayYmd,
    toOrderForPart,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/services/spare-parts.helpers";
import { downloadCsv } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/services/spare-parts.export";
import { formatPeso } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/services/breakdown.helpers";
import type {
    SparePart,
    SparePartsSnapshot,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/spare-parts.types";

interface PurchaseRequestsTabProps {
    snapshot: SparePartsSnapshot;
    onOpenPr: (prId: number) => void;
    onOpenCreatePr: (supplierName?: string) => void;
    onOpenPart: (partId: number) => void;
}

export function PurchaseRequestsTab({
    snapshot,
    onOpenPr,
    onOpenCreatePr,
    onOpenPart,
}: PurchaseRequestsTabProps) {
    const [prSearch, setPrSearch] = useState("");
    const [prSupplier, setPrSupplier] = useState("");
    const [prStatus, setPrStatus] = useState<"active" | "received" | "cancelled" | "all">("active");
    const [reorderSearch, setReorderSearch] = useState("");
    const [reorderSupplier, setReorderSupplier] = useState("");

    const today = todayYmd();

    const prSuppliers = useMemo(
        () => [...new Set(snapshot.purchaseRequests.map((r) => r.supplierName))].sort(),
        [snapshot.purchaseRequests]
    );

    const filteredPrs = useMemo(() => {
        const q = prSearch.trim().toLowerCase();
        return snapshot.purchaseRequests.filter((r) => {
            if (prStatus === "active" && !isPrOpen(r)) return false;
            if (prStatus === "received" && r.status !== "received") return false;
            if (prStatus === "cancelled" && r.status !== "cancelled") return false;
            if (prSupplier && r.supplierName !== prSupplier) return false;
            if (q) {
                const hay = [
                    r.requestNo,
                    r.supplierName,
                    r.requestedByName,
                    r.justification,
                    ...r.lines.map((l) => `${l.itemCode} ${l.particular}`),
                ]
                    .join(" ")
                    .toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [snapshot.purchaseRequests, prSearch, prSupplier, prStatus]);

    const lowParts = useMemo(
        () => snapshot.parts.filter((p) => isPartLowStock(p, snapshot.custody)),
        [snapshot.parts, snapshot.custody]
    );

    const reorderSuppliers = useMemo(
        () => [...new Set(lowParts.map((p) => p.supplierName).filter(Boolean))].sort(),
        [lowParts]
    );

    const groupedReorder = useMemo(() => {
        const q = reorderSearch.trim().toLowerCase();
        const matching = lowParts
            .filter((p) => {
                if (reorderSupplier && p.supplierName !== reorderSupplier) return false;
                if (q && !`${p.itemCode} ${p.name} ${p.mfrPartNo} ${p.category}`.toLowerCase().includes(q)) {
                    return false;
                }
                return true;
            })
            .sort(
                (a, b) =>
                    (a.supplierName || "~").localeCompare(b.supplierName || "~") ||
                    a.itemCode.localeCompare(b.itemCode)
            );

        const map = new Map<string, SparePart[]>();
        for (const p of matching) {
            const key = p.supplierName || "";
            const list = map.get(key) ?? [];
            list.push(p);
            map.set(key, list);
        }
        return [...map.entries()];
    }, [lowParts, reorderSearch, reorderSupplier]);

    const handleExportPrs = () => {
        if (filteredPrs.length === 0) {
            toast.info("No purchase requests to export");
            return;
        }
        downloadCsv(`purchase-requests-${today}.csv`, [
            [
                "Request No",
                "Date",
                "Requested by",
                "Supplier",
                "Needed by",
                "Urgency",
                "Status",
                "Item code",
                "Particular",
                "Requested",
                "Received",
                "Outstanding",
                "Unit cost (PHP)",
                "Amount (PHP)",
            ],
            ...filteredPrs.flatMap((r) =>
                r.lines.map((l) => [
                    r.requestNo,
                    r.requestDate,
                    r.requestedByName,
                    r.supplierName,
                    r.neededByDate,
                    r.urgency,
                    PR_STATUS_CONFIG[r.status].label,
                    l.itemCode,
                    l.particular,
                    l.qty,
                    l.receivedQty,
                    isPrOpen(r) ? prLineOutstanding(l) : 0,
                    l.unitCost,
                    l.qty * l.unitCost,
                ])
            ),
        ]);
        toast.success("Purchase requests exported");
    };

    return (
        <div className="space-y-6">
            {/* Requests list */}
            <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                    <input
                        value={prSearch}
                        onChange={(e) => setPrSearch(e.target.value)}
                        placeholder="Search request, supplier or part..."
                        className="h-9 w-56 rounded-md border border-input bg-background px-3 text-sm"
                    />
                    <SearchableCombobox
                        size="sm"
                        className="w-44"
                        value={prSupplier}
                        onChange={setPrSupplier}
                        placeholder="All suppliers"
                        searchPlaceholder="Search supplier..."
                        clearable
                        options={prSuppliers.map((s) => ({ value: s, label: s }))}
                    />
                    <SearchableCombobox
                        size="sm"
                        className="w-60"
                        value={prStatus}
                        onChange={(v) => {
                            if (v)
                                setPrStatus(
                                    v as "active" | "received" | "cancelled" | "all"
                                );
                        }}
                        searchPlaceholder="Search status..."
                        options={[
                            {
                                value: "active",
                                label: "Open (requested + partially received)",
                            },
                            { value: "received", label: "Received" },
                            { value: "cancelled", label: "Cancelled" },
                            { value: "all", label: "All" },
                        ]}
                    />

                    <div className="ml-auto flex items-center gap-2">
                        <button
                            type="button"
                            onClick={handleExportPrs}
                            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-input bg-background px-3 text-sm font-medium hover:bg-muted"
                        >
                            <Download className="h-4 w-4" />
                            Export CSV
                        </button>
                        <button
                            type="button"
                            onClick={() => onOpenCreatePr()}
                            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-foreground px-3 text-sm font-semibold text-background hover:opacity-90"
                        >
                            <Plus className="h-4 w-4" />
                            New purchase request
                        </button>
                    </div>
                </div>

                {filteredPrs.length === 0 ? (
                    <div className="rounded-xl border border-border bg-card py-8 text-center text-sm text-muted-foreground">
                        No purchase requests here.
                    </div>
                ) : (
                    <div className="overflow-x-auto rounded-xl border border-border bg-card">
                        <table className="w-full text-sm">
                            <thead className="border-b bg-muted/50 text-xs text-muted-foreground">
                                <tr>
                                    <th className="px-3 py-2.5 text-left font-medium">Request</th>
                                    <th className="px-3 py-2.5 text-left font-medium">Date</th>
                                    <th className="px-3 py-2.5 text-left font-medium">Supplier</th>
                                    <th className="px-3 py-2.5 text-right font-medium">Items</th>
                                    <th className="px-3 py-2.5 text-right font-medium">Received</th>
                                    <th className="px-3 py-2.5 text-right font-medium">Total</th>
                                    <th className="px-3 py-2.5 text-left font-medium">Needed by</th>
                                    <th className="px-3 py-2.5 text-left font-medium">Urgency</th>
                                    <th className="px-3 py-2.5 text-left font-medium">Status</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredPrs.map((r) => {
                                    const reqQty = r.lines.reduce((s, l) => s + l.qty, 0);
                                    const rcvQty = r.lines.reduce((s, l) => s + l.receivedQty, 0);
                                    const tot = prTotals(r.lines, r.adjustments).total;
                                    const isLate = isPrOpen(r) && r.neededByDate < today;
                                    const stCfg = PR_STATUS_CONFIG[r.status];

                                    return (
                                        <tr
                                            key={r.id}
                                            onClick={() => onOpenPr(r.id)}
                                            className="cursor-pointer border-b last:border-0 hover:bg-muted/40"
                                        >
                                            <td className="px-3 py-2.5 font-mono text-xs font-semibold">
                                                {r.requestNo}
                                            </td>
                                            <td className="whitespace-nowrap px-3 py-2.5 text-xs text-muted-foreground">
                                                {formatDateShortYmd(r.requestDate)}
                                            </td>
                                            <td className="px-3 py-2.5">{r.supplierName}</td>
                                            <td className="px-3 py-2.5 text-right text-xs">
                                                {r.lines.length}
                                            </td>
                                            <td className="px-3 py-2.5 text-right font-mono text-xs">
                                                {rcvQty}/{reqQty}
                                            </td>
                                            <td className="px-3 py-2.5 text-right font-mono text-xs">
                                                {formatPeso(tot)}
                                            </td>
                                            <td
                                                className={`whitespace-nowrap px-3 py-2.5 text-xs ${
                                                    isLate
                                                        ? "font-semibold text-red-600"
                                                        : "text-muted-foreground"
                                                }`}
                                            >
                                                {formatDateShortYmd(r.neededByDate)}
                                                {isLate ? " · late" : ""}
                                            </td>
                                            <td
                                                className={`px-3 py-2.5 text-xs ${
                                                    r.urgency === "Critical"
                                                        ? "font-semibold text-red-600"
                                                        : r.urgency === "Urgent"
                                                          ? "font-semibold text-amber-700"
                                                          : "text-muted-foreground"
                                                }`}
                                            >
                                                {r.urgency}
                                            </td>
                                            <td className="px-3 py-2.5">
                                                <span
                                                    className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${stCfg.badgeClass}`}
                                                >
                                                    {stCfg.label}
                                                </span>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {/* Parts to reorder grouped by supplier */}
            <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                    <h3 className="font-semibold">Parts to reorder</h3>
                    <input
                        value={reorderSearch}
                        onChange={(e) => setReorderSearch(e.target.value)}
                        placeholder="Search part..."
                        className="ml-2 h-8 w-48 rounded-md border border-input bg-background px-2.5 text-xs"
                    />
                    <SearchableCombobox
                        size="xs"
                        className="w-44"
                        value={reorderSupplier}
                        onChange={setReorderSupplier}
                        placeholder="All suppliers"
                        searchPlaceholder="Search supplier..."
                        clearable
                        options={reorderSuppliers.map((s) => ({ value: s, label: s }))}
                    />
                </div>

                <p className="text-xs text-muted-foreground">
                    Below maintaining level. <b>Suggested</b> = maintaining level − (storeroom +
                    with technicians + already on order).
                </p>

                {groupedReorder.length === 0 ? (
                    <div className="rounded-xl border border-border bg-card py-8 text-center text-sm text-emerald-700">
                        {lowParts.length === 0
                            ? "✓ Every part is at or above its maintaining level."
                            : "No low-stock parts match your filter."}
                    </div>
                ) : (
                    <div className="space-y-3">
                        {groupedReorder.map(([sup, ps]) => {
                            const needRequest = ps.filter(
                                (p) =>
                                    toOrderForPart(p, snapshot.custody, snapshot.purchaseRequests) >
                                    0
                            );
                            const estTotal = needRequest.reduce((sum, p) => {
                                const lp = lastPurchaseForPart(p.id, snapshot.receipts);
                                return (
                                    sum +
                                    toOrderForPart(p, snapshot.custody, snapshot.purchaseRequests) *
                                        (lp ? lp.unitCost : p.unitCost)
                                );
                            }, 0);

                            return (
                                <div
                                    key={sup || "no-supplier"}
                                    className="overflow-hidden rounded-xl border border-border bg-card"
                                >
                                    <div className="flex flex-wrap items-center gap-2 border-b bg-muted/50 px-4 py-2.5">
                                        <span className="text-sm font-semibold">
                                            {sup || (
                                                <span className="text-red-600">
                                                    No supplier set
                                                </span>
                                            )}
                                        </span>
                                        <span className="text-xs text-muted-foreground">
                                            {ps.length} part{ps.length > 1 ? "s" : ""}
                                            {needRequest.length > 0
                                                ? ` · ${needRequest.length} to request · est. ${formatPeso(estTotal)}`
                                                : " · covered by open requests"}
                                        </span>
                                        {sup ? (
                                            <button
                                                type="button"
                                                onClick={() => onOpenCreatePr(sup)}
                                                className={`ml-auto rounded-md px-3 py-1.5 text-xs font-semibold ${
                                                    needRequest.length > 0
                                                        ? "bg-foreground text-background"
                                                        : "border border-input bg-background"
                                                }`}
                                            >
                                                Create request
                                            </button>
                                        ) : (
                                            <span className="ml-auto text-xs text-red-600">
                                                Set a supplier on the part first
                                            </span>
                                        )}
                                    </div>
                                    <table className="w-full text-sm">
                                        <thead className="text-[11px] text-muted-foreground">
                                            <tr>
                                                <th className="px-4 py-2 text-left font-medium">
                                                    Part
                                                </th>
                                                <th className="px-3 py-2 text-right font-medium">
                                                    Storeroom
                                                </th>
                                                <th className="px-3 py-2 text-right font-medium">
                                                    With techs
                                                </th>
                                                <th className="px-3 py-2 text-right font-medium">
                                                    On order
                                                </th>
                                                <th className="px-3 py-2 text-right font-medium">
                                                    Maintaining
                                                </th>
                                                <th className="px-3 py-2 text-right font-medium">
                                                    Suggested
                                                </th>
                                                <th className="px-3 py-2 text-right font-medium">
                                                    Last cost
                                                </th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {ps.map((p) => {
                                                const lp = lastPurchaseForPart(
                                                    p.id,
                                                    snapshot.receipts
                                                );
                                                const onOrd = onOrderForPart(
                                                    p.id,
                                                    snapshot.purchaseRequests
                                                );
                                                const sugg = toOrderForPart(
                                                    p,
                                                    snapshot.custody,
                                                    snapshot.purchaseRequests
                                                );
                                                return (
                                                    <tr key={p.id} className="border-t">
                                                        <td className="px-4 py-2">
                                                            <button
                                                                type="button"
                                                                onClick={() => onOpenPart(p.id)}
                                                                className="font-mono text-xs font-semibold underline decoration-dotted"
                                                            >
                                                                {p.itemCode}
                                                            </button>{" "}
                                                            {p.name}
                                                        </td>
                                                        <td
                                                            className={`px-3 py-2 text-right font-mono ${
                                                                p.storeroomQty === 0
                                                                    ? "font-semibold text-red-600"
                                                                    : ""
                                                            }`}
                                                        >
                                                            {p.storeroomQty}
                                                        </td>
                                                        <td className="px-3 py-2 text-right font-mono text-muted-foreground">
                                                            {custodyTotalForPart(
                                                                p.id,
                                                                snapshot.custody
                                                            ) || "—"}
                                                        </td>
                                                        <td
                                                            className={`px-3 py-2 text-right font-mono ${
                                                                onOrd
                                                                    ? "text-sky-700"
                                                                    : "text-muted-foreground"
                                                            }`}
                                                        >
                                                            {onOrd || "—"}
                                                        </td>
                                                        <td className="px-3 py-2 text-right font-mono text-muted-foreground">
                                                            {p.maintainingLevel}
                                                        </td>
                                                        <td
                                                            className={`px-3 py-2 text-right font-mono font-semibold ${
                                                                sugg > 0
                                                                    ? "text-rose-700"
                                                                    : "text-muted-foreground"
                                                            }`}
                                                        >
                                                            {sugg}
                                                        </td>
                                                        <td className="px-3 py-2 text-right font-mono text-xs">
                                                            {formatPeso(
                                                                lp ? lp.unitCost : p.unitCost
                                                            )}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
}
