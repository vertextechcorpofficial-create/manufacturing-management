"use client";

import React from "react";
import { AlertCircle, History } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {
    formatDateTime,
    formatQuantity,
    getActionBadgeClass,
    getStatusBadgeClass,
} from "../utils/formatting";
import { DispositionActionForm } from "./DispositionActionForm";
import type {
    ActionFeedback,
    BadOrderDetailResponse,
    BadOrderSourceType,
    DispositionAction,
    DispositionLotAllocationInput,
} from "../types";

interface BadOrderDetailModalProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    detail: BadOrderDetailResponse | null;
    loading: boolean;
    error: string | null;
    actionLoading: boolean;
    actionFeedback: ActionFeedback | null;
    onCommit: (payload: {
        sourceType: BadOrderSourceType;
        sourceReferenceId: number;
        sourceDetailId: number;
        action: DispositionAction;
        quantity: number;
        reworkRouteIds?: number[];
        targetBranchId?: number | null;
        targetMmLotId?: number | null;
        targetBatchNo?: string | null;
        targetManufacturingDate?: string | null;
        targetExpiryDate?: string | null;
        allocations?: DispositionLotAllocationInput[];
        rejectionReasonId?: number | null;
        remarks?: string;
        idempotencyKey: string;
    }) => Promise<boolean>;
}

export function BadOrderDetailModal({
    open,
    onOpenChange,
    detail,
    loading,
    error,
    actionLoading,
    actionFeedback,
    onCommit,
}: BadOrderDetailModalProps) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[90vh] w-[95vw] overflow-y-auto sm:max-w-4xl">
                {loading && !detail ? (
                    <div className="space-y-3 py-4">
                        <DialogHeader>
                            <DialogTitle>Loading Bad Order Details...</DialogTitle>
                            <DialogDescription>
                                Fetching source details, product routes, and disposition history.
                            </DialogDescription>
                        </DialogHeader>
                        <div className="h-5 w-48 animate-pulse rounded bg-muted" />
                        <div className="h-24 w-full animate-pulse rounded bg-muted" />
                        <div className="h-32 w-full animate-pulse rounded bg-muted" />
                    </div>
                ) : error ? (
                    <div className="space-y-3 py-2">
                        <DialogHeader>
                            <DialogTitle>Unable to Load Bad Order</DialogTitle>
                            <DialogDescription>
                                An error occurred while loading the bad order record.
                            </DialogDescription>
                        </DialogHeader>
                        <div className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
                            <AlertCircle className="h-4 w-4 shrink-0" />
                            <span>{error}</span>
                        </div>
                    </div>
                ) : detail ? (
                    <div className="space-y-5">
                        <DialogHeader className="pr-6">
                            <div className="flex flex-wrap items-center gap-2">
                                <DialogTitle className="font-mono text-base font-bold">
                                    {detail.item.sourceReferenceNo}
                                </DialogTitle>
                                <Badge
                                    variant="outline"
                                    className={getStatusBadgeClass(detail.item.dispositionStatus)}
                                >
                                    {detail.item.dispositionStatus}
                                </Badge>
                            </div>
                            <DialogDescription className="text-left text-sm">
                                {detail.item.productName}
                                {detail.item.productCode ? ` (${detail.item.productCode})` : ""} •{" "}
                                {detail.item.branchName} • Batch: {detail.item.batchNo || "—"}
                            </DialogDescription>
                        </DialogHeader>

                        {/* Summary Strip */}
                        <div className="grid grid-cols-3 gap-3 rounded-md border bg-muted/30 p-3 text-xs">
                            <div>
                                <div className="text-muted-foreground">Original Rejected</div>
                                <div className="text-sm font-semibold tabular-nums">
                                    {formatQuantity(
                                        detail.item.originalQuantity,
                                        detail.item.uomLabel
                                    )}
                                </div>
                            </div>
                            <div>
                                <div className="text-muted-foreground">Disposed</div>
                                <div className="text-sm font-semibold tabular-nums">
                                    {formatQuantity(
                                        detail.item.disposedQuantity,
                                        detail.item.uomLabel
                                    )}
                                </div>
                            </div>
                            <div>
                                <div className="text-muted-foreground">Remaining</div>
                                <div className="text-sm font-bold text-primary tabular-nums">
                                    {formatQuantity(
                                        detail.item.remainingQuantity,
                                        detail.item.uomLabel
                                    )}
                                </div>
                            </div>
                        </div>

                        {detail.item.sourceReason && (
                            <div className="rounded-md border bg-muted/20 p-3 text-xs">
                                <span className="font-semibold text-muted-foreground">
                                    Source Reason:{" "}
                                </span>
                                <span>{detail.item.sourceReason}</span>
                            </div>
                        )}

                        {actionFeedback && (
                            <div
                                className={`rounded-md border p-3 text-xs ${
                                    actionFeedback.type === "success"
                                        ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                                        : "border-destructive/40 bg-destructive/10 text-destructive"
                                }`}
                            >
                                {actionFeedback.message}
                            </div>
                        )}

                        {/* Action Form */}
                        <DispositionActionForm
                            key={`${detail.item.key}-${detail.item.remainingQuantity}`}
                            detail={detail}
                            loading={actionLoading}
                            onCommit={onCommit}
                        />

                        <Separator />

                        {/* Disposition History */}
                        <div className="space-y-3">
                            <div className="flex items-center gap-2">
                                <History className="h-4 w-4 text-muted-foreground" />
                                <h3 className="text-sm font-semibold">Disposition History</h3>
                            </div>
                            {detail.history.length === 0 ? (
                                <p className="text-xs text-muted-foreground">
                                    No dispositions have been recorded for this item yet.
                                </p>
                            ) : (
                                <div className="space-y-2.5">
                                    {detail.history.map((h) => (
                                        <div
                                            key={h.dispositionId}
                                            className="space-y-1.5 rounded-md border bg-muted/20 p-3 text-xs"
                                        >
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <Badge
                                                        variant="outline"
                                                        className={getActionBadgeClass(h.action)}
                                                    >
                                                        {h.action}
                                                    </Badge>
                                                    <span className="font-mono font-semibold">
                                                        {h.dispositionNo}
                                                    </span>
                                                    <span className="font-semibold">
                                                        {formatQuantity(
                                                            h.quantity,
                                                            detail.item.uomLabel
                                                        )}
                                                    </span>
                                                    {h.reworkJobOrderNo && (
                                                        <Badge
                                                            variant="outline"
                                                            className="border-blue-300 bg-blue-50 font-mono text-[10px] text-blue-800 dark:bg-blue-950/40 dark:text-blue-300"
                                                        >
                                                            Rework JO: {h.reworkJobOrderNo}
                                                        </Badge>
                                                    )}
                                                    {h.reasonName && (
                                                        <Badge
                                                            variant="secondary"
                                                            className="text-[10px]"
                                                        >
                                                            {h.reasonName}
                                                        </Badge>
                                                    )}
                                                </div>
                                                <span className="text-muted-foreground">
                                                    {h.createdByName} •{" "}
                                                    {formatDateTime(h.createdAt)}
                                                </span>
                                            </div>
                                            {h.reworkRoutes.length > 0 && (
                                                <div className="flex flex-wrap gap-1.5">
                                                    {h.reworkRoutes.map((r) => (
                                                        <Badge
                                                            key={r.route_id}
                                                            variant="outline"
                                                            className="text-[10px]"
                                                        >
                                                            Seq {r.sequence_order}:{" "}
                                                            {r.work_center_name ||
                                                                `WC #${r.work_center_id}`}
                                                            {r.production_line_name
                                                                ? ` (${r.production_line_name})`
                                                                : ""}
                                                        </Badge>
                                                    ))}
                                                </div>
                                            )}
                                            {h.targetBranchName && (
                                                <div className="text-muted-foreground">
                                                    Target: <strong>{h.targetBranchName}</strong>
                                                    {h.targetLotName
                                                        ? ` • Lot: ${h.targetLotName}`
                                                        : ""}
                                                </div>
                                            )}
                                            {h.remarks && (
                                                <p className="whitespace-pre-wrap text-foreground">
                                                    {h.remarks}
                                                </p>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                ) : null}
            </DialogContent>
        </Dialog>
    );
}
