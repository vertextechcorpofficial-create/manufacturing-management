"use client";

import React, { useRef, useState } from "react";
import { AnimatePresence } from "framer-motion";
import {
    AlertTriangle,
    ChevronDown,
    ChevronRight,
    Clock,
    ExternalLink,
    FileText,
    Info,
    Loader2,
    Lock,
    Pencil,
    RefreshCw,
    Trash2,
    Upload,
} from "lucide-react";
import { toast } from "sonner";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import { formatInZone } from "@/lib/datetime";
import {
    attachmentDownloadUrl,
    removeAttachmentApi,
    uploadAttachmentApi,
} from "../services/api";
import {
    formatPct,
    formatPhp,
    formatQty,
    formatWindowLabel,
    sheetStatusStyle,
} from "../utils/format";
import { AnimatedEmptyState, TabPanelMotion } from "./MotionPrimitives";
import type { SheetAction, SheetDetailPayload } from "../types";

type SheetTab = "overview" | "items" | "documents" | "history";

interface SheetDetailModalProps {
    detail: SheetDetailPayload | null;
    open: boolean;
    timeZone: string | null;
    actionBusy: boolean;
    onClose: () => void;
    onReloadDetail: (snapshotId: number) => Promise<void>;
    onEditDraft: (detail: SheetDetailPayload) => void;
    onRequestTransition: (action: SheetAction, detail: SheetDetailPayload) => void;
    onReviseRejected: (detail: SheetDetailPayload) => void;
}

/**
 * Waits until `detail` is loaded before opening (`open && detail !== null`).
 */
export function SheetDetailModal({
    detail,
    open,
    timeZone,
    actionBusy,
    onClose,
    onReloadDetail,
    onEditDraft,
    onRequestTransition,
    onReviseRejected,
}: SheetDetailModalProps) {
    const [activeTab, setActiveTab] = useState<SheetTab>("overview");
    const [expandedProductId, setExpandedProductId] = useState<number | null>(null);
    const [uploading, setUploading] = useState(false);
    const [removingAttachmentId, setRemovingAttachmentId] = useState<number | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);

    const handleOpenChange = (next: boolean) => {
        if (!next && !actionBusy && !uploading) {
            setActiveTab("overview");
            setExpandedProductId(null);
            onClose();
        }
    };

    const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file || !detail) return;
        setUploading(true);
        try {
            const res = await uploadAttachmentApi(detail.sheet.id, file);
            if (res.warning) toast.warning(res.warning);
            toast.success(`Attached "${file.name}".`);
            await onReloadDetail(detail.sheet.id);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to upload document.");
        } finally {
            setUploading(false);
            if (fileInputRef.current) fileInputRef.current.value = "";
        }
    };

    const handleRemoveAttachment = async (attachmentId: number, fileName: string) => {
        if (!detail) return;
        setRemovingAttachmentId(attachmentId);
        try {
            const res = await removeAttachmentApi(detail.sheet.id, attachmentId);
            if (res.warning) toast.warning(res.warning);
            toast.success(`Removed "${fileName}".`);
            await onReloadDetail(detail.sheet.id);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to remove document.");
        } finally {
            setRemovingAttachmentId(null);
        }
    };

    const sheet = detail?.sheet;
    const isDraftComplete = sheet?.status === "Draft" && sheet.isSaveComplete;
    const isDraftIncomplete = sheet?.status === "Draft" && !sheet.isSaveComplete;
    const isLocked = Boolean(sheet && sheet.status !== "Draft");
    const isPostedOrFinalized = sheet?.status === "Posted" || sheet?.status === "Finalized";
    const isUnpostedWorkflow =
        sheet?.status === "Draft" ||
        sheet?.status === "For Review" ||
        sheet?.status === "For Approval" ||
        sheet?.status === "Approved";

    const tabs: Array<{ key: SheetTab; label: string }> = [
        { key: "overview", label: "Overview" },
        { key: "items", label: `Items & Prices (${detail?.items.length ?? 0})` },
        { key: "documents", label: `Documents (${detail?.attachments.length ?? 0})` },
        { key: "history", label: `Activity Log (${detail?.history.length ?? 0})` },
    ];

    return (
        <Dialog open={open && detail !== null} onOpenChange={handleOpenChange}>
            <DialogContent className="flex max-h-[92vh] w-[96vw] max-w-[96vw] flex-col overflow-hidden p-0 sm:max-w-6xl">
                {detail && sheet ? (
                    <>
                        <DialogHeader className="border-b bg-muted/15 px-6 py-4">
                            <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
                                <div>
                                    <DialogTitle className="flex flex-wrap items-center gap-2 text-lg">
                                        {sheet.sheetNo}
                                        <Badge variant="outline" className={sheetStatusStyle(sheet.status)}>
                                            {sheet.status}
                                        </Badge>
                                        <Badge variant="outline" className="font-mono text-[11px]">
                                            Version {sheet.currentRevision}
                                        </Badge>
                                        {isLocked ? (
                                            <Badge
                                                variant="outline"
                                                className={
                                                    isPostedOrFinalized
                                                        ? "gap-1 bg-teal-50 text-teal-800 border-teal-200 text-[11px] dark:bg-teal-950/50 dark:text-teal-200 dark:border-teal-800"
                                                        : "gap-1 bg-slate-100 text-slate-700 border-slate-300 text-[11px] dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700"
                                                }
                                            >
                                                <Lock className="h-3 w-3" />
                                                Locked — Read Only
                                            </Badge>
                                        ) : null}
                                        {sheet.sameUserApproved ? (
                                            <Badge
                                                variant="outline"
                                                className="bg-slate-100 text-slate-700 border-slate-300 text-[11px]"
                                            >
                                                Prepared &amp; approved by same user
                                            </Badge>
                                        ) : null}
                                    </DialogTitle>
                                    <DialogDescription className="mt-1">
                                        {formatWindowLabel(sheet.windowMonths)} • {sheet.itemCount} item
                                        {sheet.itemCount === 1 ? "" : "s"}
                                        {sheet.postingRef ? ` • Posting Ref: ${sheet.postingRef}` : ""}
                                    </DialogDescription>
                                </div>
                            </div>
                        </DialogHeader>

                        <div className="border-b bg-muted/30 px-6 py-2.5">
                            <div className="inline-flex flex-wrap gap-1 rounded-lg bg-muted/60 p-1">
                                {tabs.map((tab) => (
                                    <Button
                                        key={tab.key}
                                        type="button"
                                        size="sm"
                                        variant={activeTab === tab.key ? "default" : "ghost"}
                                        onClick={() => setActiveTab(tab.key)}
                                        className="h-8 text-xs"
                                    >
                                        {tab.label}
                                    </Button>
                                ))}
                            </div>
                        </div>

                        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
                            {isPostedOrFinalized ? (
                                <div className="flex items-start gap-2.5 rounded-lg border border-teal-200 bg-teal-50/70 p-3 text-xs text-teal-900 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-200">
                                    <Lock className="mt-0.5 h-4 w-4 shrink-0" />
                                    <span>
                                        {sheet.status === "Finalized" ? (
                                            <>
                                                This cost sheet is <strong>Finalized</strong> and permanently locked. All item prices, remarks, and supporting documents are read-only and cannot be edited or reversed.
                                            </>
                                        ) : (
                                            <>
                                                This cost sheet is <strong>Posted</strong> and locked for editing. Finalize &amp; Lock to make it permanent, or Reverse before finalizing if a correction is needed.
                                            </>
                                        )}
                                    </span>
                                </div>
                            ) : null}

                            {isDraftIncomplete ? (
                                <div className="flex items-start gap-2.5 rounded-lg border border-rose-300 bg-rose-50 p-3 text-xs text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
                                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                                    <span>
                                        {sheet.incompleteSave
                                            ? `Unfinished draft (started ${sheet.incompleteAgeMinutes ?? 5}+ minutes ago). This draft cannot be edited or submitted — cancel it and start a fresh draft.`
                                            : "This draft is still saving. Wait a few moments and refresh before taking action."}
                                    </span>
                                </div>
                            ) : null}

                            {isUnpostedWorkflow && detail.newerFinalizedCount > 0 ? (
                                <div className="flex items-start gap-2.5 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
                                    <Clock className="mt-0.5 h-4 w-4 shrink-0" />
                                    <span>
                                        <strong>{detail.newerFinalizedCount}</strong> newer finalized PO price line
                                        {detail.newerFinalizedCount === 1 ? " has" : "s have"} arrived since this sheet was created (age:{" "}
                                        <strong>{detail.sheetAgeHours ?? 0}h</strong>). Approving or posting keeps the saved figures as prepared; return to Draft if you want to refresh prices.
                                    </span>
                                </div>
                            ) : null}

                            {detail.excludedAfterSaveCount > 0 ? (
                                <div className="flex items-start gap-2.5 rounded-lg border border-rose-300 bg-rose-50/80 p-3 text-xs text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
                                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                                    <span>
                                        <strong>{detail.excludedAfterSaveCount}</strong> contributing price line
                                        {detail.excludedAfterSaveCount === 1 ? " was" : "s were"} manually excluded{" "}
                                        <strong>after</strong> this sheet was saved. Existing sheet figures stay unchanged; check the highlighted rows in Items &amp; Prices or return to Draft to refresh.
                                    </span>
                                </div>
                            ) : null}

                            <AnimatePresence mode="wait">
                                {activeTab === "overview" ? (
                                    <TabPanelMotion tabKey="sheet-overview">
                                        <div className="space-y-4">
                                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                                                <InfoBox label="Cost Sheet No." value={sheet.sheetNo} />
                                                <InfoBox label="Status" value={sheet.status} />
                                                <InfoBox label="Posting Reference" value={sheet.postingRef || "-"} />
                                                <InfoBox label="Price Window" value={formatWindowLabel(sheet.windowMonths)} />
                                                <InfoBox
                                                    label="Window Start"
                                                    value={sheet.windowFromUtc ? formatInZone(sheet.windowFromUtc, timeZone) : "All time"}
                                                />
                                                <InfoBox
                                                    label="As-Of Cutoff Date"
                                                    value={formatInZone(sheet.windowToUtc, timeZone)}
                                                />
                                                <InfoBox
                                                    label="Prepared By"
                                                    value={`${sheet.createdByName} (${formatInZone(sheet.createdAtUtc, timeZone)})`}
                                                />
                                                <InfoBox
                                                    label="Approved By"
                                                    value={
                                                        sheet.approvedByName
                                                            ? `${sheet.approvedByName} (${formatInZone(sheet.approvedAtUtc, timeZone)})`
                                                            : "-"
                                                    }
                                                />
                                                <InfoBox
                                                    label="Posted By"
                                                    value={
                                                        sheet.postedByName
                                                            ? `${sheet.postedByName} (${formatInZone(sheet.postedAtUtc, timeZone)})`
                                                            : "-"
                                                    }
                                                />
                                            </div>

                                            <div className="rounded-lg border bg-card p-3.5 text-xs">
                                                <p className="font-medium text-muted-foreground">Remarks</p>
                                                <p className="mt-1 whitespace-pre-wrap text-sm text-foreground">
                                                    {sheet.remarks || "-"}
                                                </p>
                                            </div>

                                            {sheet.rejectionReason || sheet.reversalReason || sheet.cancelReason ? (
                                                <div className="rounded-lg border border-rose-200 bg-rose-50/60 p-3.5 text-xs text-rose-900 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">
                                                    <p className="font-semibold">
                                                        {sheet.rejectionReason
                                                            ? "Rejection Reason"
                                                            : sheet.reversalReason
                                                              ? "Reversal Reason"
                                                              : "Cancellation Reason"}
                                                    </p>
                                                    <p className="mt-1">
                                                        {sheet.rejectionReason || sheet.reversalReason || sheet.cancelReason}
                                                    </p>
                                                </div>
                                            ) : null}

                                            <div className="flex items-start gap-2 rounded-lg border bg-muted/20 p-3 text-xs text-muted-foreground">
                                                <Info className="mt-0.5 h-4 w-4 shrink-0" />
                                                <span>
                                                    Posting a Reference Cost Sheet sets its median unit costs as the active landed costs for those items. It does not create accounting journals or change inventory stock quantities.
                                                </span>
                                            </div>
                                        </div>
                                    </TabPanelMotion>
                                ) : null}

                                {activeTab === "items" ? (
                                    <TabPanelMotion tabKey="sheet-items">
                                        {detail.items.length === 0 ? (
                                            <AnimatedEmptyState
                                                title="No item rows available"
                                                description={
                                                    isDraftIncomplete
                                                        ? "Item rows are hidden because this draft did not finish saving."
                                                        : "No items were stored on this version."
                                                }
                                            />
                                        ) : (
                                            <div className="overflow-x-auto rounded-xl border">
                                                <Table className="min-w-[820px]">
                                                    <TableHeader>
                                                        <TableRow className="bg-muted/30">
                                                            <TableHead className="w-8" />
                                                            <TableHead>Item / Type</TableHead>
                                                            <TableHead className="text-right">Prices</TableHead>
                                                            <TableHead className="text-right">Median Purchase</TableHead>
                                                            <TableHead className="text-right">Median Landed Cost</TableHead>
                                                            <TableHead className="text-right">Change vs. Prior Cost</TableHead>
                                                            <TableHead className="text-right">Current Active Cost</TableHead>
                                                            <TableHead className="text-right">Weighted Average</TableHead>
                                                        </TableRow>
                                                    </TableHeader>
                                                    <TableBody>
                                                        {detail.items.map((item) => {
                                                            const isExp = expandedProductId === item.productId;
                                                            const hasExclSample = item.samples.some((s) => s.excludedAfterSave);
                                                            return (
                                                                <React.Fragment key={item.id}>
                                                                    <TableRow>
                                                                        <TableCell>
                                                                            <button
                                                                                type="button"
                                                                                onClick={() =>
                                                                                    setExpandedProductId(isExp ? null : item.productId)
                                                                                }
                                                                                className="rounded p-1 text-muted-foreground hover:bg-muted"
                                                                            >
                                                                                {isExp ? (
                                                                                    <ChevronDown className="h-4 w-4" />
                                                                                ) : (
                                                                                    <ChevronRight className="h-4 w-4" />
                                                                                )}
                                                                            </button>
                                                                        </TableCell>
                                                                        <TableCell>
                                                                            <div className="flex items-center gap-1.5 font-medium text-xs">
                                                                                <span>{item.productName}</span>
                                                                                {hasExclSample ? (
                                                                                    <Badge
                                                                                        variant="outline"
                                                                                        className="bg-rose-50 text-rose-700 border-rose-200 text-[10px]"
                                                                                    >
                                                                                        Excluded after save
                                                                                    </Badge>
                                                                                ) : null}
                                                                            </div>
                                                                            <div className="text-[11px] text-muted-foreground">
                                                                                {item.productCode} • {item.productTypeName} • {item.uom}
                                                                            </div>
                                                                        </TableCell>
                                                                        <TableCell className="text-right font-mono text-xs tabular-nums">
                                                                            {item.sampleCount}
                                                                        </TableCell>
                                                                        <TableCell className="text-right font-mono text-xs tabular-nums">
                                                                            {formatPhp(item.medianPurchaseUnitCost, 4)}
                                                                        </TableCell>
                                                                        <TableCell className="text-right font-mono text-xs font-bold text-blue-700 tabular-nums dark:text-blue-400">
                                                                            {formatPhp(item.medianLandedUnitCost, 4)}
                                                                        </TableCell>
                                                                        <TableCell className="text-right font-mono text-xs tabular-nums">
                                                                            {formatPct(item.changeVsSavedPreviousPct, { signed: true })}
                                                                        </TableCell>
                                                                        <TableCell className="text-right font-mono text-xs tabular-nums">
                                                                            {formatPhp(item.liveReferenceLandedUnitCost, 4)}
                                                                        </TableCell>
                                                                        <TableCell className="text-right font-mono text-xs text-muted-foreground tabular-nums">
                                                                            {formatPhp(item.weightedAvgLandedUnitCost, 4)}
                                                                        </TableCell>
                                                                    </TableRow>
                                                                    {isExp ? (
                                                                        <TableRow className="bg-muted/20">
                                                                            <TableCell colSpan={8} className="p-3">
                                                                                <p className="mb-2 text-xs font-semibold">
                                                                                    Saved Contributing Prices ({item.samples.length}) • Range:{" "}
                                                                                    {formatPhp(item.minLandedUnitCost, 4)} –{" "}
                                                                                    {formatPhp(item.maxLandedUnitCost, 4)}
                                                                                </p>
                                                                                <div className="overflow-x-auto rounded border bg-card">
                                                                                    <Table>
                                                                                        <TableHeader>
                                                                                            <TableRow className="bg-muted/20">
                                                                                                <TableHead>Purchase Order</TableHead>
                                                                                                <TableHead className="text-right">Accepted Qty</TableHead>
                                                                                                <TableHead className="text-right">Purchase / Unit</TableHead>
                                                                                                <TableHead className="text-right">Landed / Unit</TableHead>
                                                                                                <TableHead>Finalized Date</TableHead>
                                                                                                <TableHead>Current Status</TableHead>
                                                                                            </TableRow>
                                                                                        </TableHeader>
                                                                                        <TableBody>
                                                                                            {item.samples.map((s) => (
                                                                                                <TableRow key={s.id}>
                                                                                                    <TableCell className="text-xs font-medium">
                                                                                                        {s.purchaseOrderNo}
                                                                                                    </TableCell>
                                                                                                    <TableCell className="text-right font-mono text-xs">
                                                                                                        {formatQty(s.eligibleQuantity)}
                                                                                                    </TableCell>
                                                                                                    <TableCell className="text-right font-mono text-xs">
                                                                                                        {formatPhp(s.purchaseUnitCost, 4)}
                                                                                                    </TableCell>
                                                                                                    <TableCell className="text-right font-mono text-xs font-semibold">
                                                                                                        {formatPhp(s.landedUnitCost, 4)}
                                                                                                    </TableCell>
                                                                                                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                                                                                                        {formatInZone(s.finalizedAtUtc, timeZone)}
                                                                                                    </TableCell>
                                                                                                    <TableCell>
                                                                                                        {s.excludedAfterSave ? (
                                                                                                            <Badge
                                                                                                                variant="outline"
                                                                                                                className="bg-rose-50 text-rose-700 border-rose-200 text-[10px]"
                                                                                                                title={s.excludedAfterSaveNote || undefined}
                                                                                                            >
                                                                                                                Excluded after save
                                                                                                            </Badge>
                                                                                                        ) : (
                                                                                                            <span className="text-xs text-muted-foreground">Active</span>
                                                                                                        )}
                                                                                                    </TableCell>
                                                                                                </TableRow>
                                                                                            ))}
                                                                                        </TableBody>
                                                                                    </Table>
                                                                                </div>
                                                                            </TableCell>
                                                                        </TableRow>
                                                                    ) : null}
                                                                </React.Fragment>
                                                            );
                                                        })}
                                                    </TableBody>
                                                </Table>
                                            </div>
                                        )}
                                    </TabPanelMotion>
                                ) : null}

                                {activeTab === "documents" ? (
                                    <TabPanelMotion tabKey="sheet-docs">
                                        <div className="space-y-4">
                                            {isDraftComplete ? (
                                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed bg-muted/20 p-3.5">
                                                    <div>
                                                        <p className="text-xs font-semibold">Upload Supporting Document</p>
                                                        <p className="text-[11px] text-muted-foreground">
                                                            PDF, XLSX, PNG, or JPG (up to 25 MB). Editable only while in Draft.
                                                        </p>
                                                    </div>
                                                    <div>
                                                        <input
                                                            ref={fileInputRef}
                                                            type="file"
                                                            accept=".pdf,.xlsx,.png,.jpg,.jpeg"
                                                            onChange={handleUploadFile}
                                                            className="hidden"
                                                        />
                                                        <Button
                                                            type="button"
                                                            size="sm"
                                                            variant="outline"
                                                            disabled={uploading}
                                                            onClick={() => fileInputRef.current?.click()}
                                                        >
                                                            {uploading ? (
                                                                <>
                                                                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                                                    Uploading...
                                                                </>
                                                            ) : (
                                                                <>
                                                                    <Upload className="mr-1.5 h-3.5 w-3.5" />
                                                                    Choose File
                                                                </>
                                                            )}
                                                        </Button>
                                                    </div>
                                                </div>
                                            ) : null}

                                            {detail.attachments.length === 0 ? (
                                                <AnimatedEmptyState
                                                    title="No supporting documents attached"
                                                    description={
                                                        isDraftComplete
                                                            ? "Attach pricing approvals, supplier memos, or spreadsheets to support this cost sheet."
                                                            : "No supporting documents were attached to this cost sheet."
                                                    }
                                                />
                                            ) : (
                                                <div className="space-y-2">
                                                    {detail.attachments.map((doc) => (
                                                        <div
                                                            key={doc.id}
                                                            className="flex items-center justify-between gap-3 rounded-lg border px-4 py-3"
                                                        >
                                                            <div className="flex min-w-0 items-center gap-3">
                                                                <FileText className="h-4 w-4 shrink-0 text-blue-600" />
                                                                <div className="min-w-0">
                                                                    <p className="truncate text-sm font-medium">{doc.fileName}</p>
                                                                    <p className="text-xs text-muted-foreground">
                                                                        Uploaded by {doc.uploadedByName} •{" "}
                                                                        {formatInZone(doc.uploadedAtUtc, timeZone)}
                                                                    </p>
                                                                </div>
                                                            </div>
                                                            <div className="flex items-center gap-2">
                                                                <Button asChild size="sm" variant="outline" className="h-8 text-xs">
                                                                    <a
                                                                        href={attachmentDownloadUrl(doc.directusFileId, doc.fileName)}
                                                                        target="_blank"
                                                                        rel="noopener noreferrer"
                                                                    >
                                                                        Open
                                                                        <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
                                                                    </a>
                                                                </Button>
                                                                {isDraftComplete ? (
                                                                    <Button
                                                                        type="button"
                                                                        size="sm"
                                                                        variant="ghost"
                                                                        className="h-8 px-2 text-xs text-rose-700 hover:bg-rose-50"
                                                                        disabled={removingAttachmentId === doc.id}
                                                                        onClick={() => handleRemoveAttachment(doc.id, doc.fileName)}
                                                                    >
                                                                        <Trash2 className="h-3.5 w-3.5" />
                                                                    </Button>
                                                                ) : null}
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    </TabPanelMotion>
                                ) : null}

                                {activeTab === "history" ? (
                                    <TabPanelMotion tabKey="sheet-history">
                                        {detail.history.length === 0 ? (
                                            <AnimatedEmptyState
                                                title="No activity recorded yet"
                                                description="Every status change and edit on this sheet is recorded here."
                                            />
                                        ) : (
                                            <div className="overflow-x-auto rounded-xl border">
                                                <Table className="min-w-[680px]">
                                                    <TableHeader>
                                                        <TableRow className="bg-muted/30">
                                                            <TableHead>Date &amp; Time</TableHead>
                                                            <TableHead>Action</TableHead>
                                                            <TableHead>Status Change</TableHead>
                                                            <TableHead>Version</TableHead>
                                                            <TableHead>By</TableHead>
                                                            <TableHead>Note</TableHead>
                                                        </TableRow>
                                                    </TableHeader>
                                                    <TableBody>
                                                        {detail.history.map((h) => (
                                                            <TableRow key={h.id}>
                                                                <TableCell className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                                                                    {formatInZone(h.createdAtUtc, timeZone)}
                                                                </TableCell>
                                                                <TableCell className="text-xs font-semibold">{h.eventType}</TableCell>
                                                                <TableCell className="whitespace-nowrap text-xs">
                                                                    {h.fromStatus ? `${h.fromStatus} → ${h.toStatus}` : h.toStatus}
                                                                </TableCell>
                                                                <TableCell className="font-mono text-xs">v{h.revisionNo}</TableCell>
                                                                <TableCell className="text-xs">{h.actorName}</TableCell>
                                                                <TableCell className="text-xs text-muted-foreground">
                                                                    {h.note || "-"}
                                                                </TableCell>
                                                            </TableRow>
                                                        ))}
                                                    </TableBody>
                                                </Table>
                                            </div>
                                        )}
                                    </TabPanelMotion>
                                ) : null}
                            </AnimatePresence>
                        </div>

                        <DialogFooter className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/20 px-6 py-3.5 sm:justify-between">
                            <div className="flex flex-wrap items-center gap-2">
                                {isDraftComplete ? (
                                    <>
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            disabled={actionBusy}
                                            onClick={() => onEditDraft(detail)}
                                        >
                                            <Pencil className="mr-1.5 h-3.5 w-3.5" />
                                            Edit Draft
                                        </Button>
                                        <Button
                                            type="button"
                                            size="sm"
                                            disabled={actionBusy}
                                            onClick={() => onRequestTransition("submit", detail)}
                                        >
                                            Submit for Review
                                        </Button>
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            className="text-rose-700 hover:text-rose-800"
                                            disabled={actionBusy}
                                            onClick={() => onRequestTransition("cancel", detail)}
                                        >
                                            Cancel Draft
                                        </Button>
                                    </>
                                ) : null}

                                {isDraftIncomplete && sheet.incompleteSave ? (
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="destructive"
                                        disabled={actionBusy}
                                        onClick={() => onRequestTransition("cancel", detail)}
                                    >
                                        Cancel Unfinished Draft
                                    </Button>
                                ) : null}

                                {sheet.status === "For Review" ? (
                                    <>
                                        <Button
                                            type="button"
                                            size="sm"
                                            disabled={actionBusy}
                                            onClick={() => onRequestTransition("forward", detail)}
                                        >
                                            Forward for Approval
                                        </Button>
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            disabled={actionBusy}
                                            onClick={() => onRequestTransition("return", detail)}
                                        >
                                            Return for Revision
                                        </Button>
                                    </>
                                ) : null}

                                {sheet.status === "For Approval" ? (
                                    <>
                                        <Button
                                            type="button"
                                            size="sm"
                                            disabled={actionBusy}
                                            onClick={() => onRequestTransition("approve", detail)}
                                        >
                                            Approve
                                        </Button>
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            disabled={actionBusy}
                                            onClick={() => onRequestTransition("return", detail)}
                                        >
                                            Return for Revision
                                        </Button>
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="destructive"
                                            disabled={actionBusy}
                                            onClick={() => onRequestTransition("reject", detail)}
                                        >
                                            Reject
                                        </Button>
                                    </>
                                ) : null}

                                {sheet.status === "Approved" ? (
                                    <>
                                        <Button
                                            type="button"
                                            size="sm"
                                            disabled={actionBusy}
                                            onClick={() => onRequestTransition("post", detail)}
                                        >
                                            Activate Costs (Post)
                                        </Button>
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            className="text-rose-700 hover:text-rose-800"
                                            disabled={actionBusy}
                                            onClick={() => onRequestTransition("cancel", detail)}
                                        >
                                            Cancel Before Posting
                                        </Button>
                                    </>
                                ) : null}

                                {sheet.status === "Posted" ? (
                                    <>
                                        <Button
                                            type="button"
                                            size="sm"
                                            disabled={actionBusy}
                                            onClick={() => onRequestTransition("finalize", detail)}
                                        >
                                            Finalize &amp; Lock
                                        </Button>
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="destructive"
                                            disabled={actionBusy}
                                            onClick={() => onRequestTransition("reverse", detail)}
                                        >
                                            Reverse
                                        </Button>
                                    </>
                                ) : null}

                                {sheet.status === "Rejected" ? (
                                    <Button
                                        type="button"
                                        size="sm"
                                        disabled={actionBusy}
                                        onClick={() => onReviseRejected(detail)}
                                    >
                                        <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                                        Revise as New Draft
                                    </Button>
                                ) : null}
                            </div>

                            <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => handleOpenChange(false)}
                                disabled={actionBusy}
                            >
                                Close
                            </Button>
                        </DialogFooter>
                    </>
                ) : null}
            </DialogContent>
        </Dialog>
    );
}

function InfoBox({ label, value }: { label: string; value: string }) {
    return (
        <div className="rounded-lg border bg-card px-3 py-2.5">
            <p className="text-[11px] font-medium text-muted-foreground">{label}</p>
            <p className="mt-0.5 break-words text-sm font-semibold text-foreground">{value || "-"}</p>
        </div>
    );
}
