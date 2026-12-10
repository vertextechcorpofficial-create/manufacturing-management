"use client";

import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, RefreshCw, Undo2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { fetchCancellationPreview, submitCancellationOrReturn } from "../services/terminal-api";
import type { CancellationPreviewData, CancellationReturnLine } from "../types";
import { dash, formatQty } from "../labels";
import { SortablePaginatedTable, type TableColumnDef } from "./SortablePaginatedTable";
import { EvidenceCaptureInput } from "./EvidenceCaptureInput";

interface OrderCancellationReturnModalProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    mode: "cancel" | "return";
    jobOrderId: number | null;
    jobOrderNo: string;
    onCompleted: () => void;
}

export function OrderCancellationReturnModal({
    open,
    onOpenChange,
    mode,
    jobOrderId,
    jobOrderNo,
    onCompleted,
}: OrderCancellationReturnModalProps) {
    const [loading, setLoading] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [preview, setPreview] = useState<CancellationPreviewData | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [reason, setReason] = useState("");
    const [files, setFiles] = useState<File[]>([]);
    const [reasonError, setReasonError] = useState(false);
    const [filesError, setFilesError] = useState(false);
    const [confirmed, setConfirmed] = useState(false);

    const loadPreview = async (id: number, signal?: AbortSignal) => {
        setLoading(true);
        setLoadError(null);
        try {
            const data = await fetchCancellationPreview(id, signal);
            if (!signal?.aborted) setPreview(data);
        } catch (err) {
            if (!signal?.aborted) {
                const msg = err instanceof Error ? err.message : "Unable to load material return details.";
                setLoadError(msg);
                toast.error(msg);
            }
        } finally {
            if (!signal?.aborted) setLoading(false);
        }
    };

    useEffect(() => {
        if (!open || !jobOrderId) return;
        const controller = new AbortController();
        setConfirmed(false);
        setReason("");
        setFiles([]);
        setReasonError(false);
        setFilesError(false);
        void loadPreview(jobOrderId, controller.signal);
        return () => controller.abort();
    }, [open, jobOrderId]);

    const columns = useMemo<TableColumnDef<CancellationReturnLine>[]>(
        () => [
            {
                id: "material",
                header: "Material",
                sortable: true,
                sortValue: (row) => row.productDescription || "",
                searchValue: (row) => `${row.productDescription || ""} ${row.batchNo || ""}`,
                render: (row) => (
                    <div className="min-w-[160px]">
                        <p className="font-semibold text-foreground">{dash(row.productDescription)}</p>
                        <p className="text-xs text-muted-foreground">Batch: {dash(row.batchNo)}</p>
                    </div>
                ),
            },
            {
                id: "bins",
                header: "Move Stock",
                sortable: true,
                sortValue: (row) => row.targetBin || "",
                render: (row) => (
                    <span className="text-xs text-muted-foreground">
                        {dash(row.sourceBin)} &rarr; <strong className="text-foreground">{dash(row.targetBin)}</strong>
                    </span>
                ),
            },
            {
                id: "staged",
                header: "Staged",
                sortable: true,
                align: "right",
                sortValue: (row) => row.stagedQuantity,
                render: (row) => (
                    <span className="font-mono text-xs tabular-nums">
                        {formatQty(row.stagedQuantity)} {dash(row.uomShortcut)}
                    </span>
                ),
            },
            {
                id: "used",
                header: "Used",
                sortable: true,
                align: "right",
                sortValue: (row) => row.consumedQuantity,
                render: (row) => (
                    <span className="font-mono text-xs tabular-nums text-amber-700 dark:text-amber-400">
                        {formatQty(row.consumedQuantity)} {dash(row.uomShortcut)}
                    </span>
                ),
            },
            {
                id: "returnable",
                header: "To Return",
                sortable: true,
                align: "right",
                sortValue: (row) => row.returnableQuantity,
                render: (row) => (
                    <span className="font-mono text-xs font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatQty(row.returnableQuantity)} {dash(row.uomShortcut)}
                    </span>
                ),
            },
        ],
        []
    );

    const handleConfirm = async () => {
        if (!jobOrderId || !preview) return;
        const isCancel = mode === "cancel";
        const trimmed = reason.trim();
        const missingReason = isCancel && trimmed.length === 0;
        const missingFile = isCancel && files.length === 0;

        setReasonError(missingReason);
        setFilesError(missingFile);

        if (missingReason) {
            toast.error("Please enter a reason for cancelling this production order.");
            return;
        }
        if (missingFile) {
            toast.error("Please attach at least one photo or video before cancelling.");
            return;
        }

        setSubmitting(true);
        try {
            await submitCancellationOrReturn(jobOrderId, {
                action: isCancel ? "cancel-and-return" : "return-materials",
                reason: trimmed || undefined,
                evidenceFile: files[0] ?? null,
            });
            setConfirmed(true);
            toast.success(
                isCancel
                    ? `Order ${jobOrderNo} cancelled and unused materials returned.`
                    : `Unused materials for ${jobOrderNo} returned to warehouse.`
            );
            onCompleted();
            onOpenChange(false);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Action failed. Please try again.");
        } finally {
            setSubmitting(false);
        }
    };

    const isCancel = mode === "cancel";
    const blocked = preview?.blockedReason || (isCancel ? !preview?.cancellable : !preview?.canReturnMaterials);

    return (
        <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
            <DialogContent className="w-[96vw] sm:max-w-4xl max-h-[92vh] flex flex-col p-0 overflow-hidden">
                <DialogHeader className="border-b border-border/70 bg-muted/20 px-5 py-4">
                    <DialogTitle className="flex items-center gap-2 text-base font-bold sm:text-lg">
                        {isCancel ? (
                            <XCircle className="h-5 w-5 text-destructive" aria-hidden="true" />
                        ) : (
                            <Undo2 className="h-5 w-5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                        )}
                        <span>{isCancel ? "Cancel Production Order & Return Stock" : "Return Unused Floor Materials"}</span>
                    </DialogTitle>
                    <DialogDescription className="text-xs sm:text-sm">
                        Order <strong className="text-foreground">{jobOrderNo}</strong>
                        {preview?.productDescription ? ` — ${preview.productDescription}` : ""}
                    </DialogDescription>
                </DialogHeader>

                <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
                    {loading && !preview ? (
                        <div className="space-y-3" role="status" aria-label="Loading material return preview">
                            <Skeleton className="h-16 w-full rounded-xl" />
                            <Skeleton className="h-48 w-full rounded-xl" />
                        </div>
                    ) : loadError ? (
                        <div className="flex flex-col items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-6 text-center">
                            <AlertTriangle className="h-6 w-6 text-destructive" />
                            <p className="text-sm font-semibold text-destructive">{loadError}</p>
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => jobOrderId && void loadPreview(jobOrderId)}
                                className="min-h-11 gap-2"
                            >
                                <RefreshCw className="h-4 w-4" /> Retry
                            </Button>
                        </div>
                    ) : preview ? (
                        <>
                            {preview.blockedReason ? (
                                <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs font-medium text-amber-800 dark:text-amber-300">
                                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                                    <span>{preview.blockedReason}</span>
                                </div>
                            ) : null}

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                                <div className="rounded-xl border border-border bg-muted/20 p-3">
                                    <p className="text-[11px] font-semibold uppercase text-muted-foreground">Total Staged</p>
                                    <p className="mt-1 font-mono text-lg font-bold text-foreground">
                                        {formatQty(preview.totals.stagedQuantity)}
                                    </p>
                                </div>
                                <div className="rounded-xl border border-border bg-muted/20 p-3">
                                    <p className="text-[11px] font-semibold uppercase text-muted-foreground">Already Used</p>
                                    <p className="mt-1 font-mono text-lg font-bold text-amber-700 dark:text-amber-400">
                                        {formatQty(preview.totals.consumedQuantity)}
                                    </p>
                                </div>
                                <div className="rounded-xl border border-border bg-muted/20 p-3">
                                    <p className="text-[11px] font-semibold uppercase text-muted-foreground">Returnable to Store</p>
                                    <p className="mt-1 font-mono text-lg font-bold text-emerald-700 dark:text-emerald-400">
                                        {formatQty(preview.totals.returnableQuantity)}
                                    </p>
                                </div>
                            </div>

                            <SortablePaginatedTable
                                data={preview.lines}
                                columns={columns}
                                getRowKey={(row, idx) => `${row.joMaterialId}-${row.mmLotId}-${row.batchNo}-${idx}`}
                                searchPlaceholder="Search material or batch..."
                                emptyTitle="No staged floor stock to return"
                                emptyDescription="Any reserved warehouse holds will simply be released."
                                minHeightClass="min-h-[200px]"
                            />

                            <div className="space-y-1.5">
                                <Label htmlFor="cancel-return-reason" className="text-sm font-semibold">
                                    {isCancel ? "Cancellation Reason" : "Return Notes (Optional)"}{" "}
                                    {isCancel ? <span className="text-destructive">*</span> : null}
                                </Label>
                                <Textarea
                                    id="cancel-return-reason"
                                    rows={3}
                                    value={reason}
                                    disabled={submitting || confirmed}
                                    placeholder={isCancel ? "Explain why this order is being cancelled..." : "Optional notes for warehouse return..."}
                                    onChange={(e) => {
                                        setReason(e.target.value);
                                        if (reasonError && e.target.value.trim()) setReasonError(false);
                                    }}
                                    aria-invalid={reasonError}
                                    className={cn(
                                        "text-sm",
                                        reasonError && "border-destructive ring-2 ring-destructive/20 focus-visible:ring-destructive"
                                    )}
                                />
                            </div>

                            {isCancel ? (
                                <EvidenceCaptureInput
                                    files={files}
                                    onChange={(next) => {
                                        setFiles(next);
                                        if (filesError && next.length > 0) setFilesError(false);
                                    }}
                                    multiple={false}
                                    maxFiles={1}
                                    required
                                    hasError={filesError}
                                    disabled={submitting || confirmed}
                                    label="Cancellation Photo or Video Evidence"
                                />
                            ) : null}
                        </>
                    ) : null}
                </div>

                <DialogFooter className="border-t border-border/70 bg-muted/20 px-5 py-3.5 gap-2">
                    <Button
                        type="button"
                        variant="outline"
                        disabled={submitting}
                        onClick={() => onOpenChange(false)}
                        className="min-h-11 px-4 text-xs font-semibold"
                    >
                        Close
                    </Button>
                    <Button
                        type="button"
                        disabled={loading || submitting || confirmed || Boolean(blocked)}
                        onClick={() => void handleConfirm()}
                        className={cn(
                            "min-h-11 gap-2 px-5 text-xs font-semibold",
                            isCancel
                                ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                                : "bg-amber-600 text-white hover:bg-amber-500"
                        )}
                    >
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        {submitting
                            ? "Processing..."
                            : isCancel
                                ? "Confirm Cancel & Return"
                                : "Confirm Material Return"}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
