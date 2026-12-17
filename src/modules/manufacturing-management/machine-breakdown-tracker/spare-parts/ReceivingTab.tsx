"use client";

import React, { useMemo, useState } from "react";
import { SearchableCombobox } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/components/shared/SearchableCombobox";
import { Download, Plus } from "lucide-react";
import { toast } from "sonner";
import {
    formatDateShortYmd,
    todayYmd,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/services/spare-parts.helpers";
import { downloadCsv } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/services/spare-parts.export";
import {
    formatPeso,
    parseTs,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/services/breakdown.helpers";
import type { SparePartsSnapshot } from "@/modules/manufacturing-management/machine-breakdown-tracker/spare-parts/types/spare-parts.types";

interface ReceivingTabProps {
    snapshot: SparePartsSnapshot;
    nowMs: number;
    onOpenReceive: () => void;
    onOpenReceipt: (receiptId: number) => void;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function ReceivingTab({
    snapshot,
    nowMs,
    onOpenReceive,
    onOpenReceipt,
}: ReceivingTabProps) {
    const [search, setSearch] = useState("");
    const [supplier, setSupplier] = useState("");
    const [days, setDays] = useState<number>(90);

    const prNoById = useMemo(
        () => new Map(snapshot.purchaseRequests.map((r) => [r.id, r.requestNo])),
        [snapshot.purchaseRequests]
    );

    const suppliers = useMemo(
        () => [...new Set(snapshot.receipts.map((r) => r.supplierName))].sort(),
        [snapshot.receipts]
    );

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        const cutoff = days > 0 ? nowMs - days * DAY_MS : 0;
        return snapshot.receipts.filter((r) => {
            if (cutoff && parseTs(r.createdAt) < cutoff) return false;
            if (supplier && r.supplierName !== supplier) return false;
            if (q) {
                const prNo = r.purchaseRequestId ? prNoById.get(r.purchaseRequestId) ?? "" : "";
                const hay = [
                    r.receiptNo,
                    r.drNo,
                    r.poNo,
                    prNo,
                    r.supplierName,
                    r.receivedByName,
                    ...r.lines.map((l) => `${l.itemCode} ${l.partName}`),
                ]
                    .join(" ")
                    .toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [snapshot.receipts, search, supplier, days, nowMs, prNoById]);

    const handleExport = () => {
        if (filtered.length === 0) {
            toast.info("No receipts to export");
            return;
        }
        downloadCsv(`receipts-${todayYmd()}.csv`, [
            [
                "Receipt no",
                "Date",
                "Supplier",
                "DR no",
                "PO no",
                "Purchase request",
                "Item code",
                "Part",
                "Qty",
                "Unit",
                "Unit cost (PHP)",
                "Amount (PHP)",
                "Received by",
                "Note",
            ],
            ...filtered.flatMap((r) =>
                r.lines.map((l) => [
                    r.receiptNo,
                    r.receivedDate,
                    r.supplierName,
                    r.drNo,
                    r.poNo,
                    r.purchaseRequestId ? prNoById.get(r.purchaseRequestId) ?? "" : "",
                    l.itemCode,
                    l.partName,
                    l.qty,
                    l.unit,
                    l.unitCost,
                    l.qty * l.unitCost,
                    r.receivedByName,
                    r.note,
                ])
            ),
        ]);
        toast.success("Receipts exported");
    };

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
                <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search receipt, DR, PO, supplier or part..."
                    className="h-9 w-64 rounded-md border border-input bg-background px-3 text-sm"
                />
                <SearchableCombobox
                    size="sm"
                    className="w-44"
                    value={supplier}
                    onChange={setSupplier}
                    placeholder="All suppliers"
                    searchPlaceholder="Search supplier..."
                    clearable
                    options={suppliers.map((s) => ({ value: s, label: s }))}
                />
                <SearchableCombobox
                    size="sm"
                    className="w-40"
                    value={String(days)}
                    onChange={(v) => {
                        if (v !== "") setDays(Number(v));
                    }}
                    searchPlaceholder="Period..."
                    options={[
                        { value: "30", label: "Last 30 days" },
                        { value: "90", label: "Last 90 days" },
                        { value: "365", label: "Last 12 months" },
                        { value: "0", label: "All time" },
                    ]}
                />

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
                        onClick={onOpenReceive}
                        className="inline-flex h-9 items-center gap-1.5 rounded-md bg-foreground px-3 text-sm font-semibold text-background hover:opacity-90"
                    >
                        <Plus className="h-4 w-4" />
                        Receive delivery
                    </button>
                </div>
            </div>

            {filtered.length === 0 ? (
                <div className="rounded-xl border border-border bg-card py-10 text-center text-sm text-muted-foreground">
                    No deliveries recorded in this period.
                </div>
            ) : (
                <div className="overflow-x-auto rounded-xl border border-border bg-card">
                    <table className="w-full text-sm">
                        <thead className="border-b bg-muted/50 text-xs text-muted-foreground">
                            <tr>
                                <th className="px-3 py-2.5 text-left font-medium">Receipt</th>
                                <th className="px-3 py-2.5 text-left font-medium">Date</th>
                                <th className="px-3 py-2.5 text-left font-medium">Supplier</th>
                                <th className="px-3 py-2.5 text-left font-medium">DR no.</th>
                                <th className="px-3 py-2.5 text-left font-medium">PO no.</th>
                                <th className="px-3 py-2.5 text-left font-medium">Request</th>
                                <th className="px-3 py-2.5 text-right font-medium">Items</th>
                                <th className="px-3 py-2.5 text-right font-medium">Value</th>
                                <th className="px-3 py-2.5 text-left font-medium">Received by</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filtered.map((r) => {
                                const val = r.lines.reduce((s, l) => s + l.qty * l.unitCost, 0);
                                const prNo = r.purchaseRequestId
                                    ? prNoById.get(r.purchaseRequestId) ?? "—"
                                    : "—";
                                return (
                                    <tr
                                        key={r.id}
                                        onClick={() => onOpenReceipt(r.id)}
                                        className="cursor-pointer border-b last:border-0 hover:bg-muted/40"
                                    >
                                        <td className="px-3 py-2.5 font-mono text-xs font-semibold">
                                            {r.receiptNo}
                                        </td>
                                        <td className="whitespace-nowrap px-3 py-2.5 text-xs text-muted-foreground">
                                            {formatDateShortYmd(r.receivedDate)}
                                        </td>
                                        <td className="px-3 py-2.5">{r.supplierName}</td>
                                        <td className="px-3 py-2.5 font-mono text-xs">{r.drNo}</td>
                                        <td className="px-3 py-2.5 font-mono text-xs">
                                            {r.poNo || "—"}
                                        </td>
                                        <td className="px-3 py-2.5 font-mono text-xs">{prNo}</td>
                                        <td className="px-3 py-2.5 text-right text-xs">
                                            {r.lines.length}
                                        </td>
                                        <td className="px-3 py-2.5 text-right font-mono text-xs">
                                            {formatPeso(val)}
                                        </td>
                                        <td className="px-3 py-2.5 text-xs text-muted-foreground">
                                            {r.receivedByName}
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
