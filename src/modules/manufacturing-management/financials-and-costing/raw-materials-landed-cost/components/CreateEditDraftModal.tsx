"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
    ApiClientError,
    createDraftSheetApi,
    previewSheet,
    updateDraftSheetApi,
} from "../services/api";
import {
    calendarDateToUtcSql,
    formatPhp,
    formatQty,
    generateIdempotencyKey,
    utcToCalendarDate,
} from "../utils/format";
import { FilterCombobox } from "./FilterCombobox";
import type { ComboboxOption, SheetDetailPayload, SheetPreviewPayload } from "../types";

const WINDOW_OPTIONS: ComboboxOption[] = [
    { value: "3", label: "Last 3 months" },
    { value: "6", label: "Last 6 months" },
    { value: "12", label: "Last 12 months" },
    { value: "all", label: "All time" },
    { value: "custom", label: "Custom date range" },
];

export interface DraftModalMode {
    kind: "create" | "edit";
    snapshotId?: number;
    sheetNo?: string;
    expectedRevision?: number;
    initialRemarks?: string | null;
    initialWindowMonths: number | null;
    initialWindowFromUtc?: string | null;
    initialWindowToUtc?: string | null;
    initialCustomDateFrom?: string;
    initialCustomDateTo?: string;
    productIds: number[];
    revisedFromSnapshotId?: number | null;
    reversesSnapshotId?: number | null;
}

interface CreateEditDraftModalProps {
    mode: DraftModalMode | null;
    timeZone: string | null;
    onClose: () => void;
    onSaved: (detail: SheetDetailPayload) => void;
}

/**
 * Waits for the server preview to load before displaying the modal (`ready && preview !== null`).
 * Automatically revalidates whenever window changes or the server returns `409 PREVIEW_CHANGED`.
 */
export function CreateEditDraftModal({
    mode,
    timeZone,
    onClose,
    onSaved,
}: CreateEditDraftModalProps) {
    const [windowVal, setWindowVal] = useState<string>("12");
    const [customDateFrom, setCustomDateFrom] = useState<string>("");
    const [customDateTo, setCustomDateTo] = useState<string>("");
    const [remarks, setRemarks] = useState<string>("");
    const [preview, setPreview] = useState<SheetPreviewPayload | null>(null);
    const [loadingPreview, setLoadingPreview] = useState(false);
    const [revalidatedNotice, setRevalidatedNotice] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [idempotencyKey, setIdempotencyKey] = useState<string>(() => generateIdempotencyKey());
    const [didChangeWindow, setDidChangeWindow] = useState(false);

    useEffect(() => {
        if (!mode) {
            setPreview(null);
            setRevalidatedNotice(null);
            setRemarks("");
            setCustomDateFrom("");
            setCustomDateTo("");
            setDidChangeWindow(false);
            return;
        }

        const isInitialCustom =
            mode.initialWindowMonths === null &&
            Boolean(mode.initialCustomDateFrom || mode.initialCustomDateTo || mode.initialWindowFromUtc);
        const initialWinStr =
            mode.initialWindowMonths !== null
                ? String(mode.initialWindowMonths)
                : isInitialCustom
                  ? "custom"
                  : "all";
        const initFromDate =
            mode.initialCustomDateFrom ||
            (isInitialCustom ? utcToCalendarDate(mode.initialWindowFromUtc, timeZone) : "");
        const initToDate =
            mode.initialCustomDateTo ||
            (isInitialCustom ? utcToCalendarDate(mode.initialWindowToUtc, timeZone) : "");

        setWindowVal(initialWinStr);
        setCustomDateFrom(initFromDate);
        setCustomDateTo(initToDate);
        // Never auto-fill on Create; only load persisted remarks when explicitly editing an existing Draft
        setRemarks(mode.kind === "edit" ? mode.initialRemarks || "" : "");
        setRevalidatedNotice(null);
        setDidChangeWindow(false);
        setIdempotencyKey(generateIdempotencyKey());

        let cancelled = false;
        const loadInitialPreview = async () => {
            setLoadingPreview(true);
            try {
                const initFromUtc = isInitialCustom
                    ? initFromDate
                        ? calendarDateToUtcSql(initFromDate, "00:00:00", timeZone)
                        : mode.initialWindowFromUtc ?? null
                    : null;
                const initToUtc = isInitialCustom
                    ? initToDate
                        ? calendarDateToUtcSql(initToDate, "23:59:59", timeZone, true)
                        : mode.initialWindowToUtc ?? null
                    : null;

                const data = await previewSheet({
                    windowMonths: mode.initialWindowMonths,
                    windowFromUtc: initFromUtc,
                    windowToUtc: initToUtc,
                    productIds: mode.productIds,
                });
                if (!cancelled) {
                    setPreview(data);
                }
            } catch (err) {
                if (!cancelled) {
                    toast.error(err instanceof Error ? err.message : "Failed to prepare cost sheet preview.");
                    onClose();
                }
            } finally {
                if (!cancelled) setLoadingPreview(false);
            }
        };

        void loadInitialPreview();
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mode]);

    const runRevalidation = async (
        nextWindowVal: string,
        nextFromDate = customDateFrom,
        nextToDate = customDateTo
    ) => {
        if (!mode) return;
        const isCustom = nextWindowVal === "custom";
        if (isCustom && nextFromDate && nextToDate && nextFromDate > nextToDate) {
            toast.error("Start date must be on or before the end date.");
            return;
        }
        const months = nextWindowVal === "all" || isCustom ? null : Number(nextWindowVal);
        const windowFromUtc =
            isCustom && nextFromDate
                ? calendarDateToUtcSql(nextFromDate, "00:00:00", timeZone) ?? null
                : null;
        const windowToUtc =
            isCustom && nextToDate
                ? calendarDateToUtcSql(nextToDate, "23:59:59", timeZone, true) ?? null
                : null;

        setLoadingPreview(true);
        setRevalidatedNotice(null);
        try {
            const data = await previewSheet({
                windowMonths: months,
                windowFromUtc,
                windowToUtc,
                productIds: mode.productIds,
            });
            setPreview(data);
            setIdempotencyKey(generateIdempotencyKey());
            setDidChangeWindow(true);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to revalidate median preview.");
        } finally {
            setLoadingPreview(false);
        }
    };

    const handleWindowChange = (nextVal: string) => {
        setWindowVal(nextVal);
        void runRevalidation(nextVal, customDateFrom, customDateTo);
    };

    const handleCustomDateFromChange = (nextFrom: string) => {
        setCustomDateFrom(nextFrom);
        void runRevalidation("custom", nextFrom, customDateTo);
    };

    const handleCustomDateToChange = (nextTo: string) => {
        setCustomDateTo(nextTo);
        void runRevalidation("custom", customDateFrom, nextTo);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!mode || !preview || loadingPreview || submitting) return;

        // Halt posting if any row has null/zero sample count or cost
        const hasInvalid = preview.items.some(
            (i) => !i.medianLandedUnitCost || i.sampleCount <= 0
        );
        if (hasInvalid) {
            toast.error("One or more items have missing prices. Saving halted.");
            return;
        }

        setSubmitting(true);
        try {
            if (mode.kind === "create") {
                const res = await createDraftSheetApi({
                    windowMonths: preview.windowMonths,
                    windowFromUtc: preview.windowFromUtc,
                    windowToUtc: preview.windowToUtc,
                    productIds: preview.items.map((i) => i.productId),
                    previewHash: preview.previewHash,
                    remarks: remarks.trim() || null,
                    idempotencyKey,
                    revisedFromSnapshotId: mode.revisedFromSnapshotId ?? null,
                    reversesSnapshotId: mode.reversesSnapshotId ?? null,
                });
                if (res.warning) toast.warning(res.warning);
                toast.success(`Draft ${res.data.sheet.sheetNo} saved.`);
                onSaved(res.data);
                onClose();
            } else if (mode.snapshotId && mode.expectedRevision) {
                const res = await updateDraftSheetApi({
                    snapshotId: mode.snapshotId,
                    expectedRevision: mode.expectedRevision,
                    remarks: remarks.trim() || null,
                    refresh: true,
                    windowMonths: preview.windowMonths,
                    windowFromUtc: preview.windowFromUtc,
                    windowToUtc: preview.windowToUtc,
                    productIds: preview.items.map((i) => i.productId),
                    previewHash: preview.previewHash,
                });
                if (res.warning) toast.warning(res.warning);
                toast.success(
                    `Draft ${res.data.sheet.sheetNo} updated to Version ${res.data.sheet.currentRevision}.`
                );
                onSaved(res.data);
                onClose();
            }
        } catch (err) {
            if (err instanceof ApiClientError && err.code === "PREVIEW_CHANGED") {
                const fresh = err.details?.preview as SheetPreviewPayload | undefined;
                if (fresh) {
                    setPreview(fresh);
                    setIdempotencyKey(generateIdempotencyKey());
                    setRevalidatedNotice(
                        "Finalized prices or exclusions changed while this window was open. The table below has been recalculated — please review and click Save again."
                    );
                    toast.warning("Prices refreshed due to recent updates. Please review and save again.");
                    return;
                }
            }
            if (
                err instanceof ApiClientError &&
                (err.code === "CLOSED_USE_NEW_KEY" || err.code === "KEY_REUSED")
            ) {
                setIdempotencyKey(generateIdempotencyKey());
            }
            toast.error(err instanceof Error ? err.message : "Failed to save cost sheet draft.");
        } finally {
            setSubmitting(false);
        }
    };

    const isOpen = mode !== null && preview !== null;

    return (
        <Dialog open={isOpen} onOpenChange={(next) => !next && !submitting && onClose()}>
            <DialogContent className="flex max-h-[90vh] w-[96vw] max-w-[96vw] flex-col overflow-hidden p-0 sm:max-w-5xl">
                {mode && preview ? (
                    <form onSubmit={handleSubmit} className="flex max-h-[90vh] flex-col">
                        <DialogHeader className="border-b bg-muted/15 px-6 py-4">
                            <DialogTitle className="text-lg">
                                {mode.kind === "edit"
                                    ? `Edit Draft ${mode.sheetNo} (Version ${mode.expectedRevision})`
                                    : mode.revisedFromSnapshotId
                                      ? "Create Revised Reference Cost Sheet (Draft)"
                                      : mode.reversesSnapshotId
                                        ? "Create Replacement Reference Cost Sheet (Draft)"
                                        : "Create Reference Cost Sheet (Draft)"}
                            </DialogTitle>
                            <DialogDescription>
                                Review the median landed unit costs below before saving. Saving creates a Draft that goes through Review, Approval, and Posting.
                            </DialogDescription>
                        </DialogHeader>

                        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
                            {revalidatedNotice ? (
                                <div className="flex items-start gap-2.5 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
                                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                                    <span>{revalidatedNotice}</span>
                                </div>
                            ) : null}

                            <div className="space-y-3 rounded-xl border bg-muted/20 p-4">
                                <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
                                    <div className="space-y-1.5 md:col-span-4">
                                        <Label className="text-xs font-medium text-muted-foreground">Price Window</Label>
                                        <FilterCombobox
                                            value={windowVal}
                                            onValueChange={handleWindowChange}
                                            options={WINDOW_OPTIONS}
                                            placeholder="Select window"
                                            disabled={loadingPreview || submitting}
                                            className="w-full bg-background"
                                        />
                                    </div>
                                    <div className="space-y-1 md:col-span-5">
                                        <p className="text-xs font-medium text-muted-foreground">Date Range</p>
                                        <p className="pt-1.5 text-xs font-semibold text-foreground tabular-nums">
                                            {preview.windowFromUtc
                                                ? `${formatInZone(preview.windowFromUtc, timeZone)} → ${formatInZone(preview.windowToUtc, timeZone)}`
                                                : `All finalized up to ${formatInZone(preview.windowToUtc, timeZone)}`}
                                        </p>
                                    </div>
                                    <div className="flex items-end justify-between gap-3 md:col-span-3">
                                        <div>
                                            <p className="text-xs font-medium text-muted-foreground">Included</p>
                                            <p className="mt-0.5 text-xs font-semibold tabular-nums">
                                                {preview.items.length} item{preview.items.length === 1 ? "" : "s"} • {preview.totalSampleRows} price{preview.totalSampleRows === 1 ? "" : "s"}
                                            </p>
                                        </div>
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            disabled={loadingPreview || submitting}
                                            onClick={() => void runRevalidation(windowVal, customDateFrom, customDateTo)}
                                            className="h-9 shrink-0 text-xs"
                                        >
                                            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loadingPreview ? "animate-spin" : ""}`} />
                                            Refresh Prices
                                        </Button>
                                    </div>
                                </div>

                                {windowVal === "custom" ? (
                                    <div className="flex flex-wrap items-center gap-3 border-t pt-3">
                                        <span className="text-xs font-medium text-muted-foreground">Custom Date Range:</span>
                                        <div className="flex items-center gap-1.5">
                                            <span className="text-xs text-muted-foreground">From</span>
                                            <Input
                                                type="date"
                                                aria-label="Draft custom range start date"
                                                value={customDateFrom}
                                                disabled={loadingPreview || submitting}
                                                onChange={(e) => handleCustomDateFromChange(e.target.value)}
                                                className="h-8 w-40 bg-background text-xs"
                                            />
                                        </div>
                                        <div className="flex items-center gap-1.5">
                                            <span className="text-xs text-muted-foreground">To</span>
                                            <Input
                                                type="date"
                                                aria-label="Draft custom range end date"
                                                value={customDateTo}
                                                disabled={loadingPreview || submitting}
                                                onChange={(e) => handleCustomDateToChange(e.target.value)}
                                                className="h-8 w-40 bg-background text-xs"
                                            />
                                        </div>
                                    </div>
                                ) : null}
                            </div>

                            <div className="overflow-x-auto rounded-xl border">
                                <Table className="min-w-[780px]">
                                    <TableHeader>
                                        <TableRow className="bg-muted/30">
                                            <TableHead className="min-w-[220px]">Item</TableHead>
                                            <TableHead className="whitespace-nowrap">Type</TableHead>
                                            <TableHead className="whitespace-nowrap text-right">Prices</TableHead>
                                            <TableHead className="whitespace-nowrap text-right">Accepted Qty</TableHead>
                                            <TableHead className="whitespace-nowrap text-right">Median Base Price</TableHead>
                                            <TableHead className="whitespace-nowrap text-right">Median Landed</TableHead>
                                            <TableHead className="whitespace-nowrap text-right">Weighted Average</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {preview.items.map((item) => (
                                            <TableRow key={item.productId} className="hover:bg-muted/30">
                                                <TableCell>
                                                    <div className="text-sm font-medium text-foreground">{item.productName}</div>
                                                    <div className="text-xs text-muted-foreground">
                                                        {item.productCode} • {item.uom}
                                                    </div>
                                                </TableCell>
                                                <TableCell className="whitespace-nowrap text-xs">{item.productTypeName}</TableCell>
                                                <TableCell className="text-right font-mono text-xs tabular-nums">{item.sampleCount}</TableCell>
                                                <TableCell className="text-right font-mono text-xs tabular-nums">
                                                    {formatQty(item.totalQuantity)}
                                                </TableCell>
                                                <TableCell className="text-right font-mono text-xs tabular-nums">
                                                    {formatPhp(item.medianPurchaseUnitCost, 4)}
                                                </TableCell>
                                                <TableCell className="text-right font-mono text-xs font-bold text-blue-700 tabular-nums dark:text-blue-400">
                                                    {formatPhp(item.medianLandedUnitCost, 4)}
                                                </TableCell>
                                                <TableCell className="text-right font-mono text-xs text-muted-foreground tabular-nums">
                                                    {formatPhp(item.weightedAvgLandedUnitCost, 4)}
                                                </TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </div>

                            <div className="space-y-1.5">
                                <Label htmlFor="rmlc-draft-remarks">Remarks (optional)</Label>
                                <Textarea
                                    id="rmlc-draft-remarks"
                                    value={remarks}
                                    onChange={(e) => setRemarks(e.target.value)}
                                    placeholder="Add context or notes for reviewers..."
                                    rows={2}
                                    maxLength={500}
                                    disabled={submitting}
                                />
                            </div>
                        </div>

                        <DialogFooter className="border-t bg-muted/20 px-6 py-3.5">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={onClose}
                                disabled={submitting}
                            >
                                Cancel
                            </Button>
                            <Button type="submit" disabled={loadingPreview || submitting}>
                                {submitting ? (
                                    <>
                                        <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                                        Saving Draft...
                                    </>
                                ) : mode.kind === "edit" ? (
                                    didChangeWindow ? "Save Updated Version" : "Save Draft Changes"
                                ) : (
                                    "Save as Draft"
                                )}
                            </Button>
                        </DialogFooter>
                    </form>
                ) : null}
            </DialogContent>
        </Dialog>
    );
}
