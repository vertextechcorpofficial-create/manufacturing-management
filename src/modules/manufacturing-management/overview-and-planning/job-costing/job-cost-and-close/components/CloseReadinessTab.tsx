"use client";

import React, { useState } from "react";
import {
    AlertTriangle,
    CheckCircle2,
    Lock,
    RotateCcw,
    XCircle,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import type { CloseReadinessData, MaterialReturnPreviewData } from "../types";
import { formatNumber } from "../utils/formatting";

interface CloseReadinessTabProps {
    jobOrderId: number;
    jobOrderNo: string;
    uomName: string;
    readiness: CloseReadinessData;
    actionLoading: boolean;
    onPreviewReturn: (jobOrderId: number) => Promise<MaterialReturnPreviewData | null>;
    onConfirmReturn: (jobOrderId: number, reservationIds?: number[]) => Promise<boolean>;
    onCloseJob: (jobOrderId: number, remarks?: string) => Promise<boolean>;
}

export function CloseReadinessTab({
    jobOrderId,
    jobOrderNo,
    uomName,
    readiness,
    actionLoading,
    onPreviewReturn,
    onConfirmReturn,
    onCloseJob,
}: CloseReadinessTabProps) {
    const [returnPreview, setReturnPreview] =
        useState<MaterialReturnPreviewData | null>(null);
    const [closeModalOpen, setCloseModalOpen] = useState(false);

    const handleOpenReturnPreview = async () => {
        const preview = await onPreviewReturn(jobOrderId);
        if (preview) setReturnPreview(preview);
    };

    const handleConfirmReturn = async () => {
        if (!returnPreview) return;
        const ok = await onConfirmReturn(
            jobOrderId,
            returnPreview.lines.map((l) => l.reservationId)
        );
        if (ok) setReturnPreview(null);
    };

    const handleConfirmClose = async () => {
        const remarks = readiness.isShortClose
            ? `Short close confirmed (${formatNumber(readiness.shortfallUnits)} ${uomName} shortfall)`
            : "Closed via Job Cost & Close";
        const ok = await onCloseJob(jobOrderId, remarks);
        if (ok) setCloseModalOpen(false);
    };

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4">
                <div className="space-y-1">
                    <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold">Closure Readiness:</span>
                        <Badge
                            variant={
                                readiness.readiness === "Closed"
                                    ? "default"
                                    : readiness.readiness === "Ready to close"
                                      ? "secondary"
                                      : "destructive"
                            }
                        >
                            {readiness.readiness}
                        </Badge>
                    </div>
                    {readiness.isShortClose && (
                        <p className="text-xs text-amber-700 dark:text-amber-400">
                            Short-close warning: released quantity is{" "}
                            {formatNumber(readiness.shortfallUnits)} {uomName} below the
                            planned target.
                        </p>
                    )}
                </div>

                <div className="flex items-center gap-2">
                    {readiness.wipRows.some((r) => r.needsReturn) && (
                        <Button
                            variant="outline"
                            size="sm"
                            disabled={actionLoading}
                            onClick={() => void handleOpenReturnPreview()}
                        >
                            <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                            Preview Return to Main Store
                        </Button>
                    )}
                    <Button
                        size="sm"
                        disabled={!readiness.canClose || actionLoading}
                        onClick={() => setCloseModalOpen(true)}
                    >
                        <Lock className="mr-1.5 h-3.5 w-3.5" />
                        Close Job Order
                    </Button>
                </div>
            </div>

            {readiness.blockers.length > 0 && (
                <Card className="border-destructive/40">
                    <CardHeader className="pb-2">
                        <CardTitle className="text-sm font-semibold text-destructive">
                            Active Closure Blockers ({readiness.blockers.length})
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                        {readiness.blockers.map((b) => (
                            <div
                                key={b.code}
                                className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm"
                            >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="font-semibold">{b.title}</div>
                                    <Badge variant="outline" className="font-mono text-[11px]">
                                        {b.code}
                                    </Badge>
                                </div>
                                <p className="mt-1 text-xs text-muted-foreground">{b.message}</p>
                                <p className="mt-1 text-xs font-medium">
                                    Resolution: {b.remediation}
                                </p>
                            </div>
                        ))}
                    </CardContent>
                </Card>
            )}

            <Card>
                <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-semibold">
                        Mandatory Closure Gates
                    </CardTitle>
                </CardHeader>
                <CardContent className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {readiness.gates.map((gate) => (
                        <div
                            key={gate.key}
                            className="flex items-start gap-2.5 rounded-md border p-3 text-sm"
                        >
                            {gate.passed ? (
                                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                            ) : (
                                <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                            )}
                            <div>
                                <div className="font-medium">{gate.label}</div>
                                <div className="text-xs text-muted-foreground">
                                    {gate.detail}
                                </div>
                            </div>
                        </div>
                    ))}
                </CardContent>
            </Card>

            <Card>
                <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-semibold">
                        Material WIP Reconciliation
                    </CardTitle>
                </CardHeader>
                <CardContent className="overflow-x-auto">
                    {readiness.wipRows.length === 0 ? (
                        <p className="py-4 text-center text-sm text-muted-foreground">
                            No live material reservations found for this job order.
                        </p>
                    ) : (
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="border-b text-left text-xs text-muted-foreground">
                                    <th className="py-2 pr-3">Material / Batch</th>
                                    <th className="py-2 pr-3 text-right">Issued</th>
                                    <th className="py-2 pr-3 text-right">Consumed</th>
                                    <th className="py-2 pr-3 text-right">Returned</th>
                                    <th className="py-2 pr-3 text-right">Remaining WIP</th>
                                    <th className="py-2 text-right">Status</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y">
                                {readiness.wipRows.map((row) => (
                                    <tr key={row.reservationId}>
                                        <td className="py-2 pr-3">
                                            <div className="font-medium">{row.productName}</div>
                                            <div className="text-xs text-muted-foreground">
                                                Batch {row.batchNo} · {row.branchName}
                                            </div>
                                        </td>
                                        <td className="py-2 pr-3 text-right font-mono">
                                            {formatNumber(row.issuedQuantity)} {row.uomName}
                                        </td>
                                        <td className="py-2 pr-3 text-right font-mono">
                                            {formatNumber(row.consumedQuantity)}
                                        </td>
                                        <td className="py-2 pr-3 text-right font-mono">
                                            {formatNumber(row.returnedQuantity)}
                                        </td>
                                        <td className="py-2 pr-3 text-right font-mono font-semibold">
                                            {formatNumber(row.remainingWipQuantity)}
                                        </td>
                                        <td className="py-2 text-right">
                                            {!row.isBalanced ? (
                                                <Badge variant="destructive">Unbalanced</Badge>
                                            ) : row.needsReturn ? (
                                                <Badge variant="outline" className="border-amber-400 text-amber-700">
                                                    Open WIP
                                                </Badge>
                                            ) : (
                                                <Badge variant="secondary">Reconciled</Badge>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </CardContent>
            </Card>

            {/* Material Return Preview Modal */}
            <Dialog
                open={Boolean(returnPreview)}
                onOpenChange={(open) => !open && setReturnPreview(null)}
            >
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Preview Material Return to Main Store</DialogTitle>
                        <DialogDescription>
                            Confirm returning unused WIP for {returnPreview?.jobOrderNo} to{" "}
                            {returnPreview?.returnDestination}.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="max-h-60 space-y-2 overflow-y-auto text-sm">
                        {returnPreview?.lines.map((line) => (
                            <div
                                key={line.reservationId}
                                className="flex items-center justify-between rounded border px-3 py-2"
                            >
                                <div>
                                    <div className="font-medium">{line.productName}</div>
                                    <div className="text-xs text-muted-foreground">
                                        Batch {line.batchNo}
                                    </div>
                                </div>
                                <div className="font-mono font-semibold">
                                    {formatNumber(line.returnQuantity)} {line.uomName}
                                </div>
                            </div>
                        ))}
                    </div>
                    <DialogFooter>
                        <Button
                            variant="outline"
                            onClick={() => setReturnPreview(null)}
                            disabled={actionLoading}
                        >
                            Cancel
                        </Button>
                        <Button
                            onClick={() => void handleConfirmReturn()}
                            disabled={actionLoading}
                        >
                            Confirm Return
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Close Job Order Confirmation Modal */}
            <Dialog open={closeModalOpen} onOpenChange={setCloseModalOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Close Job Order {jobOrderNo}?</DialogTitle>
                        <DialogDescription>
                            This will transition the job order to Closed and record an auditable
                            entry in Close History.
                        </DialogDescription>
                    </DialogHeader>
                    {readiness.isShortClose && (
                        <div className="flex items-start gap-2.5 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                            <div>
                                <strong>Short-Close Confirmation:</strong> Released quantity is{" "}
                                <strong>
                                    {formatNumber(readiness.shortfallUnits)} {uomName}
                                </strong>{" "}
                                below the planned target. Proceed only if this shortfall is
                                approved.
                            </div>
                        </div>
                    )}
                    <DialogFooter>
                        <Button
                            variant="outline"
                            onClick={() => setCloseModalOpen(false)}
                            disabled={actionLoading}
                        >
                            Cancel
                        </Button>
                        <Button
                            onClick={() => void handleConfirmClose()}
                            disabled={actionLoading}
                        >
                            Confirm Closure
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
