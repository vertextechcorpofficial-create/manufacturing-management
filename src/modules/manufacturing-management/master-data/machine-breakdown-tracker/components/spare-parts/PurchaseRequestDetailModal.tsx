"use client";

import React, { useState } from "react";
import { Download, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { PR_STATUS_CONFIG } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/types/spare-parts.constants";
import {
    adjustmentSignedAmount,
    daysBetweenYmd,
    formatDateShortYmd,
    formatMoney,
    isPrOpen,
    prLineOutstanding,
    prTotals,
    todayYmd,
} from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/services/spare-parts.helpers";
import {
    exportPurchaseRequestExcel,
    exportPurchaseRequestPdf,
} from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/services/spare-parts.export";
import {
    formatPeso,
    formatStamp,
    mediaFileUrl,
} from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/services/breakdown.helpers";
import type {
    PurchaseRequest,
    SparePartReceipt,
} from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/types/spare-parts.types";
import type { PurchaseRequestPatchInput } from "@/modules/manufacturing-management/master-data/machine-breakdown-tracker/types/spare-parts.schema";

interface PurchaseRequestDetailModalProps {
    pr: PurchaseRequest;
    receipts: SparePartReceipt[];
    nowMs: number;
    onClose: () => void;
    onEdit: (pr: PurchaseRequest) => void;
    onReceive: (prId: number) => void;
    onOpenReceipt: (receiptId: number) => void;
    onOpenPart: (partId: number) => void;
    onPatch: (prId: number, input: PurchaseRequestPatchInput) => Promise<PurchaseRequest>;
}

export function PurchaseRequestDetailModal({
    pr,
    receipts,
    nowMs,
    onClose,
    onEdit,
    onReceive,
    onOpenReceipt,
    onOpenPart,
    onPatch,
}: PurchaseRequestDetailModalProps) {
    const [cancelOpen, setCancelOpen] = useState(false);
    const [cancelReason, setCancelReason] = useState("");
    const [cancelling, setCancelling] = useState(false);

    const linkedReceipts = receipts.filter((r) => r.purchaseRequestId === pr.id);
    const open = isPrOpen(pr);
    const editable = pr.status === "open" && linkedReceipts.length === 0;
    const late = open && pr.neededByDate < todayYmd();
    const totals = prTotals(pr.lines, pr.adjustments);
    const buffer = daysBetweenYmd(pr.plannedPurchaseDate, pr.neededByDate);
    const stCfg = PR_STATUS_CONFIG[pr.status];

    const handleCancel = async () => {
        if (!cancelReason.trim()) {
            toast.error("Enter a cancellation reason.");
            return;
        }
        setCancelling(true);
        try {
            await onPatch(pr.id, { action: "cancel", reason: cancelReason.trim() });
            toast.success(`${pr.requestNo} cancelled`);
            setCancelOpen(false);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to cancel request.");
        } finally {
            setCancelling(false);
        }
    };

    const handleExportExcel = async () => {
        try {
            await exportPurchaseRequestExcel(pr);
            toast.success(`${pr.requestNo} exported to Excel`);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Excel export failed.");
        }
    };

    const handleExportPdf = () => {
        try {
            exportPurchaseRequestPdf(pr);
            toast.success(`${pr.requestNo} exported to PDF`);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "PDF export failed.");
        }
    };

    return (
        <div
            className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/40 sm:items-center sm:p-6"
            onClick={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            <div className="flex h-full w-full flex-col overflow-hidden bg-background shadow-2xl sm:h-auto sm:max-h-[90vh] sm:max-w-3xl sm:rounded-2xl">
                <div className="flex items-start justify-between border-b px-5 py-4">
                    <div>
                        <div className="flex items-center gap-2">
                            <span className="font-mono text-xs text-muted-foreground">
                                {pr.requestNo}
                            </span>
                            <span
                                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${stCfg.badgeClass}`}
                            >
                                {stCfg.label}
                            </span>
                            {pr.urgency !== "Normal" && (
                                <span
                                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                        pr.urgency === "Critical"
                                            ? "bg-red-100 text-red-700"
                                            : "bg-amber-100 text-amber-800"
                                    }`}
                                >
                                    {pr.urgency}
                                </span>
                            )}
                        </div>
                        <h2 className="mt-1 text-lg font-semibold">
                            Purchase order request · {pr.supplierName}
                        </h2>
                        <p className="text-xs text-muted-foreground">
                            {pr.subtitle} · requested {formatDateShortYmd(pr.requestDate)} by{" "}
                            {pr.requestedByName}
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
                        {[
                            ["Requesting dept", pr.requestingDept],
                            ["Source", pr.sourceType],
                            ["PO / Reference No.", pr.poRefNo || pr.requestNo],
                            ["Planned purchase", formatDateShortYmd(pr.plannedPurchaseDate)],
                            ["Target delivery", formatDateShortYmd(pr.targetDeliveryDate)],
                            [
                                "Need date",
                                `${formatDateShortYmd(pr.neededByDate)}${late ? " · late" : ""}`,
                            ],
                            ["Days buffer", buffer !== null ? String(buffer) : "—"],
                            ["Urgency", pr.urgency],
                            ["Payment terms", pr.paymentTerms],
                        ].map(([l, v]) => (
                            <div key={l} className="rounded-md bg-muted/50 px-3 py-2">
                                <div className="text-[11px] text-muted-foreground">{l}</div>
                                <div
                                    className={`font-medium ${
                                        l === "Need date" && late ? "text-red-600" : ""
                                    }`}
                                >
                                    {v}
                                </div>
                            </div>
                        ))}
                    </div>

                    <table className="w-full text-sm">
                        <thead className="border-b text-xs text-muted-foreground">
                            <tr>
                                <th className="py-1.5 text-left font-medium">Particular</th>
                                <th className="py-1.5 text-right font-medium">Qty</th>
                                <th className="py-1.5 text-right font-medium">Unit cost</th>
                                <th className="py-1.5 text-right font-medium">Total</th>
                                <th className="py-1.5 text-right font-medium">Received</th>
                                <th className="py-1.5 text-right font-medium">Outstanding</th>
                            </tr>
                        </thead>
                        <tbody>
                            {pr.lines.map((l) => (
                                <tr key={l.partId} className="border-b">
                                    <td className="py-1.5">
                                        <div>{l.particular}</div>
                                        <button
                                            type="button"
                                            onClick={() => onOpenPart(l.partId)}
                                            className="font-mono text-[10px] text-muted-foreground underline"
                                        >
                                            {l.itemCode}
                                        </button>
                                    </td>
                                    <td className="py-1.5 text-right font-mono">
                                        {l.qty} {l.unit}
                                    </td>
                                    <td className="py-1.5 text-right font-mono text-xs">
                                        {formatMoney(l.unitCost)}
                                    </td>
                                    <td className="py-1.5 text-right font-mono text-xs">
                                        {formatMoney(l.qty * l.unitCost)}
                                    </td>
                                    <td className="py-1.5 text-right font-mono text-emerald-700">
                                        {l.receivedQty || "—"}
                                    </td>
                                    <td className="py-1.5 text-right font-mono">
                                        {prLineOutstanding(l) || "—"}
                                    </td>
                                </tr>
                            ))}
                            {pr.adjustments.map((a, idx) => (
                                <tr key={idx} className="border-b">
                                    <td colSpan={3} className="py-1.5 italic text-muted-foreground">
                                        {a.label}
                                    </td>
                                    <td className="py-1.5 text-right font-mono text-xs">
                                        {formatMoney(adjustmentSignedAmount(a))}
                                    </td>
                                    <td colSpan={2} />
                                </tr>
                            ))}
                            <tr>
                                <td
                                    colSpan={3}
                                    className="py-2 text-right text-xs font-semibold text-muted-foreground"
                                >
                                    TOTAL REQUEST
                                </td>
                                <td className="py-2 text-right font-mono font-semibold">
                                    {formatPeso(totals.total)}
                                </td>
                                <td colSpan={2} />
                            </tr>
                        </tbody>
                    </table>

                    <section>
                        <h3 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">
                            Justification / remarks
                        </h3>
                        <p className="whitespace-pre-line text-sm">{pr.justification}</p>
                    </section>

                    <section className="grid gap-2 sm:grid-cols-3">
                        {(
                            [
                                ["Requested by", pr.signatories.req],
                                ["Verified by", pr.signatories.ver],
                                ["Noted by", pr.signatories.note],
                            ] as const
                        ).map(([label, sig]) => (
                            <div key={label} className="rounded-md border px-3 py-2 text-center">
                                <div className="text-[11px] text-muted-foreground">{label}</div>
                                <div className="mt-1 text-sm font-semibold">{sig.name || "—"}</div>
                                <div className="text-[11px] italic text-muted-foreground">
                                    {sig.pos}
                                </div>
                            </div>
                        ))}
                    </section>

                    {pr.attachments.length > 0 && (
                        <section>
                            <h3 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">
                                Attachments
                            </h3>
                            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                                {pr.attachments.map((att, idx) => (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                        key={`${att.directusFileId}-${idx}`}
                                        src={mediaFileUrl(att.directusFileId)}
                                        alt={att.fileName}
                                        className="h-24 w-full rounded-md border bg-muted object-contain"
                                    />
                                ))}
                            </div>
                        </section>
                    )}

                    <section>
                        <h3 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">
                            Deliveries
                        </h3>
                        {linkedReceipts.length === 0 ? (
                            <p className="text-sm text-muted-foreground">Nothing received yet.</p>
                        ) : (
                            <ul className="space-y-1 text-sm">
                                {linkedReceipts.map((rc) => (
                                    <li key={rc.id}>
                                        <button
                                            type="button"
                                            onClick={() => onOpenReceipt(rc.id)}
                                            className="font-mono underline"
                                        >
                                            {rc.receiptNo}
                                        </button>{" "}
                                        · DR {rc.drNo} · {formatDateShortYmd(rc.receivedDate)} ·{" "}
                                        {rc.lines.map((l) => `${l.itemCode} × ${l.qty}`).join(", ")}
                                    </li>
                                ))}
                            </ul>
                        )}
                    </section>

                    <section>
                        <h3 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">
                            History
                        </h3>
                        <ul className="space-y-1 border-l-2 border-border pl-3 text-sm">
                            {[...pr.logs].reverse().map((l, idx) => (
                                <li key={idx}>
                                    <span className="mr-2 font-mono text-xs text-muted-foreground">
                                        {formatStamp(l.at, nowMs)}
                                    </span>
                                    {l.text}
                                </li>
                            ))}
                        </ul>
                    </section>
                </div>

                {/* Footer */}
                <div className="border-t bg-background px-5 py-3">
                    {cancelOpen && (
                        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-md border border-red-200 bg-red-50 p-2.5 text-sm">
                            <input
                                value={cancelReason}
                                onChange={(e) => setCancelReason(e.target.value)}
                                placeholder="Reason for cancelling (required)"
                                className="flex-1 rounded-md border border-red-300 bg-white px-2.5 py-1.5 text-sm"
                            />
                            <button
                                type="button"
                                disabled={cancelling}
                                onClick={() => void handleCancel()}
                                className="inline-flex items-center gap-1 rounded-md bg-red-600 px-3 py-1.5 text-xs font-semibold text-white"
                            >
                                {cancelling && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                Confirm cancel
                            </button>
                            <button
                                type="button"
                                onClick={() => setCancelOpen(false)}
                                className="rounded-md border px-2.5 py-1.5 text-xs"
                            >
                                Back
                            </button>
                        </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                        {open && !cancelOpen && (
                            <button
                                type="button"
                                onClick={() => setCancelOpen(true)}
                                className="rounded-md border border-input px-3 py-1.5 text-sm text-muted-foreground hover:text-red-600"
                            >
                                Cancel request...
                            </button>
                        )}
                        {editable && (
                            <button
                                type="button"
                                onClick={() => onEdit(pr)}
                                className="rounded-md border border-input px-3 py-1.5 text-sm"
                            >
                                Edit
                            </button>
                        )}
                        <div className="ml-auto flex flex-wrap gap-2">
                            <button
                                type="button"
                                onClick={() => void handleExportExcel()}
                                className="inline-flex items-center gap-1 rounded-md border border-input px-3 py-2 text-sm hover:bg-muted"
                            >
                                <Download className="h-4 w-4" />
                                Excel
                            </button>
                            <button
                                type="button"
                                onClick={handleExportPdf}
                                className="inline-flex items-center gap-1 rounded-md border border-input px-3 py-2 text-sm hover:bg-muted"
                            >
                                <Download className="h-4 w-4" />
                                PDF
                            </button>
                            {open ? (
                                <button
                                    type="button"
                                    onClick={() => onReceive(pr.id)}
                                    className="rounded-md bg-foreground px-4 py-2 text-sm font-semibold text-background"
                                >
                                    Receive delivery
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    onClick={onClose}
                                    className="rounded-md bg-foreground px-4 py-2 text-sm font-semibold text-background"
                                >
                                    Close
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
