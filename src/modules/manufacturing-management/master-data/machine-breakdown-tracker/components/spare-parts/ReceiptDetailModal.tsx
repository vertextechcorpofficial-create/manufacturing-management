"use client";

import React from "react";
import { X } from "lucide-react";
import { formatDateShortYmd } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/services/spare-parts.helpers";
import { formatPeso } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/services/breakdown.helpers";
import type {
    PurchaseRequest,
    SparePartReceipt,
} from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/types/spare-parts.types";

interface ReceiptDetailModalProps {
    receipt: SparePartReceipt;
    purchaseRequests: PurchaseRequest[];
    onClose: () => void;
    onOpenPr: (prId: number) => void;
    onOpenPart: (partId: number) => void;
}

export function ReceiptDetailModal({
    receipt,
    purchaseRequests,
    onClose,
    onOpenPr,
    onOpenPart,
}: ReceiptDetailModalProps) {
    const linkedPr = receipt.purchaseRequestId
        ? purchaseRequests.find((r) => r.id === receipt.purchaseRequestId) ?? null
        : null;
    const total = receipt.lines.reduce((s, l) => s + l.qty * l.unitCost, 0);

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
            onClick={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-background shadow-2xl">
                <div className="flex items-start justify-between border-b px-5 py-4">
                    <div>
                        <div className="font-mono text-xs text-muted-foreground">
                            {receipt.receiptNo}
                        </div>
                        <h2 className="text-lg font-semibold">Receipt · {receipt.supplierName}</h2>
                        <p className="text-xs text-muted-foreground">
                            {formatDateShortYmd(receipt.receivedDate)} · received by{" "}
                            {receipt.receivedByName}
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

                <div className="flex-1 space-y-5 overflow-y-auto p-5">
                    <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
                        <div className="rounded-md bg-muted/50 px-3 py-2">
                            <div className="text-[11px] text-muted-foreground">DR no.</div>
                            <div className="font-mono font-medium">{receipt.drNo}</div>
                        </div>
                        <div className="rounded-md bg-muted/50 px-3 py-2">
                            <div className="text-[11px] text-muted-foreground">PO no.</div>
                            <div className="font-mono font-medium">{receipt.poNo || "—"}</div>
                        </div>
                        <div className="rounded-md bg-muted/50 px-3 py-2">
                            <div className="text-[11px] text-muted-foreground">
                                Purchase request
                            </div>
                            <div className="font-mono font-medium">
                                {linkedPr ? (
                                    <button
                                        type="button"
                                        onClick={() => onOpenPr(linkedPr.id)}
                                        className="underline"
                                    >
                                        {linkedPr.requestNo}
                                    </button>
                                ) : (
                                    "—"
                                )}
                            </div>
                        </div>
                    </div>

                    {receipt.note && (
                        <p className="text-sm">
                            <span className="mr-2 text-xs font-semibold uppercase text-muted-foreground">
                                Note
                            </span>
                            {receipt.note}
                        </p>
                    )}

                    <table className="w-full text-sm">
                        <thead className="border-b text-xs text-muted-foreground">
                            <tr>
                                <th className="py-1.5 text-left font-medium">Item</th>
                                <th className="py-1.5 text-right font-medium">Qty</th>
                                <th className="py-1.5 text-right font-medium">Unit cost</th>
                                <th className="py-1.5 text-right font-medium">Amount</th>
                            </tr>
                        </thead>
                        <tbody>
                            {receipt.lines.map((l) => (
                                <tr key={l.partId} className="border-b">
                                    <td className="py-1.5">
                                        <button
                                            type="button"
                                            onClick={() => onOpenPart(l.partId)}
                                            className="font-mono text-xs underline"
                                        >
                                            {l.itemCode}
                                        </button>{" "}
                                        {l.partName}
                                    </td>
                                    <td className="py-1.5 text-right font-mono">
                                        {l.qty} {l.unit}
                                    </td>
                                    <td className="py-1.5 text-right font-mono">
                                        {formatPeso(l.unitCost)}
                                    </td>
                                    <td className="py-1.5 text-right font-mono">
                                        {formatPeso(l.qty * l.unitCost)}
                                    </td>
                                </tr>
                            ))}
                            <tr>
                                <td
                                    colSpan={3}
                                    className="py-2 text-right text-xs text-muted-foreground"
                                >
                                    Total
                                </td>
                                <td className="py-2 text-right font-mono font-semibold">
                                    {formatPeso(total)}
                                </td>
                            </tr>
                        </tbody>
                    </table>
                </div>

                <div className="flex justify-end border-t px-5 py-3">
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-md bg-foreground px-4 py-2 text-sm font-semibold text-background"
                    >
                        Close
                    </button>
                </div>
            </div>
        </div>
    );
}
