"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
    ArrowRight,
    ChevronLeft,
    ChevronRight,
    Download,
    Loader2,
    RefreshCw,
    Search,
    X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { fetchAuditLog } from "../services/api";
import type {
    AuditActionType,
    AuditLogRow,
    ItemLandedCostRow,
} from "../types";
import { downloadAuditExcel } from "../utils/excel";
import {
    formatCurrencyAmount,
    formatPhp,
    formatRate,
    formatSignedPercent,
    formatTimestamp,
} from "../utils/format";
import { parseDecimalStrict, percentChange } from "../utils/median";
import {
    AnimatedEmptyState,
    ListRevealContainer,
    ModalContentReveal,
} from "./MotionPrimitives";

interface AuditHistoryTabProps {
    item: ItemLandedCostRow;
    timeZone: string;
    active: boolean;
}

type ActionFilterValue = "all" | AuditActionType;

const ACTION_PILLS: Array<{ value: ActionFilterValue; label: string }> = [
    { value: "all", label: "All" },
    { value: "CREATED", label: "Added" },
    { value: "UPDATED", label: "Updated" },
    { value: "DEACTIVATED", label: "Deactivated" },
    { value: "REACTIVATED", label: "Reactivated" },
    { value: "DELETED", label: "Deleted" },
];

const ACTION_META: Record<
    AuditActionType,
    { label: string; badgeClass: string }
> = {
    CREATED: {
        label: "Added",
        badgeClass:
            "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300",
    },
    UPDATED: {
        label: "Updated",
        badgeClass:
            "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300",
    },
    DEACTIVATED: {
        label: "Deactivated",
        badgeClass:
            "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300",
    },
    REACTIVATED: {
        label: "Reactivated",
        badgeClass:
            "border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300",
    },
    DELETED: {
        label: "Deleted",
        badgeClass:
            "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300",
    },
};

interface FieldDiff {
    key: string;
    label: string;
    oldValue: string;
    newValue: string;
    deltaPct?: string | null;
}

function decimalsEqual(a: string | null, b: string | null): boolean {
    if (a === b) return true;
    const dA = parseDecimalStrict(a);
    const dB = parseDecimalStrict(b);
    if (!dA || !dB) return false;
    return dA.compare(dB) === 0;
}

function computeChangedFields(row: AuditLogRow): FieldDiff[] {
    const diffs: FieldDiff[] = [];

    if (row.oldCurrencyCode !== row.newCurrencyCode) {
        diffs.push({
            key: "currency",
            label: "Currency",
            oldValue: row.oldCurrencyCode || "-",
            newValue: row.newCurrencyCode,
        });
    }

    if (!decimalsEqual(row.oldInputAmount, row.newInputAmount)) {
        diffs.push({
            key: "amount",
            label: "Amount",
            oldValue: row.oldInputAmount
                ? formatCurrencyAmount(
                      row.oldInputAmount,
                      row.oldCurrencyCode || row.newCurrencyCode,
                      4
                  )
                : "-",
            newValue: formatCurrencyAmount(row.newInputAmount, row.newCurrencyCode, 4),
        });
    }

    if (!decimalsEqual(row.oldFxRate, row.newFxRate)) {
        diffs.push({
            key: "fx",
            label: "FX Rate",
            oldValue: row.oldFxRate ? formatRate(row.oldFxRate) : "-",
            newValue: formatRate(row.newFxRate),
        });
    }

    if (!decimalsEqual(row.oldPhpEquivalent, row.newPhpEquivalent)) {
        diffs.push({
            key: "php",
            label: "PHP Eq.",
            oldValue: row.oldPhpEquivalent ? formatPhp(row.oldPhpEquivalent, 4) : "-",
            newValue: formatPhp(row.newPhpEquivalent, 4),
            deltaPct:
                row.oldPhpEquivalent && row.newPhpEquivalent
                    ? percentChange(row.newPhpEquivalent, row.oldPhpEquivalent)
                    : null,
        });
    }

    if (row.oldEffectiveDate !== row.newEffectiveDate) {
        diffs.push({
            key: "effectiveDate",
            label: "Effective",
            oldValue: row.oldEffectiveDate || "-",
            newValue: row.newEffectiveDate,
        });
    }

    if (row.oldStatus !== row.newStatus) {
        diffs.push({
            key: "status",
            label: "Status",
            oldValue: row.oldStatus || "-",
            newValue: row.newStatus,
        });
    }

    const oldRem = (row.oldRemarks || "").trim();
    const newRem = (row.newRemarks || "").trim();
    if (oldRem !== newRem) {
        diffs.push({
            key: "remarks",
            label: "Remarks",
            oldValue: oldRem || "-",
            newValue: newRem || "-",
        });
    }

    return diffs;
}

function MedianImpactLine({
    oldMedian,
    newMedian,
}: {
    oldMedian: string | null;
    newMedian: string | null;
}) {
    const hasOld = Boolean(oldMedian && parseDecimalStrict(oldMedian));
    const hasNew = Boolean(newMedian && parseDecimalStrict(newMedian));

    if (!hasOld && !hasNew) {
        return <span className="text-[11px] text-muted-foreground">Median: No active quotes</span>;
    }

    if (hasOld && hasNew && decimalsEqual(oldMedian, newMedian)) {
        return (
            <span className="text-[11px] text-muted-foreground">
                Median unchanged (
                <span className="font-mono font-medium tabular-nums text-foreground">
                    {formatPhp(newMedian, 4)}
                </span>
                )
            </span>
        );
    }

    if (!hasOld && hasNew) {
        return (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-muted-foreground">New median:</span>
                <span className="font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatPhp(newMedian, 4)}
                </span>
            </div>
        );
    }

    if (hasOld && !hasNew) {
        return (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-muted-foreground">Median:</span>
                <span className="font-mono tabular-nums text-muted-foreground line-through">
                    {formatPhp(oldMedian, 4)}
                </span>
                <ArrowRight className="h-3 w-3 text-muted-foreground" />
                <span className="font-medium text-rose-700 dark:text-rose-300">No median</span>
            </div>
        );
    }

    const shiftPct = percentChange(newMedian, oldMedian);
    const shiftNum = Number(shiftPct ?? 0);

    return (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-muted-foreground">Median:</span>
            <span className="font-mono tabular-nums text-muted-foreground line-through">
                {formatPhp(oldMedian, 4)}
            </span>
            <ArrowRight className="h-3 w-3 text-muted-foreground" />
            <span className="font-mono font-semibold tabular-nums text-foreground">
                {formatPhp(newMedian, 4)}
            </span>
            {shiftPct ? (
                <span
                    className={cn(
                        "font-mono text-[10px] font-semibold tabular-nums",
                        shiftNum > 0
                            ? "text-amber-700 dark:text-amber-400"
                            : "text-emerald-700 dark:text-emerald-400"
                    )}
                >
                    ({formatSignedPercent(shiftPct)})
                </span>
            ) : null}
        </div>
    );
}

const PAGE_SIZE = 15;

export function AuditHistoryTab({ item, timeZone, active }: AuditHistoryTabProps) {
    const [rows, setRows] = useState<AuditLogRow[]>([]);
    const [totalRows, setTotalRows] = useState(0);
    const [page, setPage] = useState(1);
    const [searchText, setSearchText] = useState("");
    const [debouncedQuery, setDebouncedQuery] = useState("");
    const [actionFilter, setActionFilter] = useState<ActionFilterValue>("all");
    const [effectiveTz, setEffectiveTz] = useState(timeZone);
    const [isLoading, setIsLoading] = useState(false);
    const [isExporting, setIsExporting] = useState(false);
    const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const productId = item.productId;
    const lastUpdatedKey = item.lastUpdatedAtUtc ?? "";

    useEffect(() => {
        setHasLoadedOnce(false);
        setError(null);
        setPage(1);
        setSearchText("");
        setDebouncedQuery("");
        setActionFilter("all");
    }, [productId]);

    useEffect(() => {
        if (!active) return;
        const timer = window.setTimeout(() => {
            setDebouncedQuery(searchText);
            setPage(1);
        }, 250);
        return () => window.clearTimeout(timer);
    }, [active, searchText]);

    const loadAudit = useCallback(async () => {
        if (!active || !productId) return;
        setIsLoading(true);
        setError(null);
        try {
            const payload = await fetchAuditLog({
                productId,
                actionType: actionFilter === "all" ? null : actionFilter,
                q: debouncedQuery,
                page,
                pageSize: PAGE_SIZE,
            });
            setRows(payload.rows);
            setTotalRows(payload.totalRows);
            setEffectiveTz(payload.timeZone || timeZone);
            setHasLoadedOnce(true);
        } catch (err) {
            const message =
                err instanceof Error ? err.message : "Failed to load audit history.";
            setError(message);
            toast.error(message);
            setHasLoadedOnce(true);
        } finally {
            setIsLoading(false);
        }
    }, [active, productId, actionFilter, debouncedQuery, page, timeZone]);

    useEffect(() => {
        void loadAudit();
    }, [loadAudit, lastUpdatedKey]);

    const handleExportAudit = async () => {
        setIsExporting(true);
        try {
            const payload = await fetchAuditLog({
                productId,
                actionType: actionFilter === "all" ? null : actionFilter,
                q: debouncedQuery,
                exportAll: true,
            });
            if (payload.rows.length === 0) {
                toast.error("No history entries match the current filters to export.");
                return;
            }
            await downloadAuditExcel(
                payload.rows,
                payload.timeZone || effectiveTz,
                item.productCode
            );
            toast.success(`Exported ${payload.rows.length} history entry(ies) to Excel.`);
        } catch (err) {
            const message =
                err instanceof Error ? err.message : "Failed to export history Excel.";
            toast.error(message);
        } finally {
            setIsExporting(false);
        }
    };

    const totalPages = Math.max(1, Math.ceil(totalRows / PAGE_SIZE));
    const safePage = Math.max(1, Math.min(page, totalPages));
    const startIdx = totalRows === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
    const endIdx = Math.min(totalRows, safePage * PAGE_SIZE);

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            {/* Compact Filter Bar */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-b bg-muted/20 px-6 py-3">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                    <div className="relative min-w-[200px] flex-1 sm:max-w-[260px]">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            value={searchText}
                            onChange={(e) => setSearchText(e.target.value)}
                            placeholder="Search supplier, user, or remarks..."
                            aria-label="Search product audit history"
                            className="h-8 bg-background pl-8 pr-8 text-xs"
                        />
                        {searchText ? (
                            <button
                                type="button"
                                onClick={() => setSearchText("")}
                                aria-label="Clear search"
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                            >
                                <X className="h-3.5 w-3.5" />
                            </button>
                        ) : null}
                    </div>

                    <div
                        className="flex flex-wrap items-center gap-1.5"
                        role="group"
                        aria-label="Filter history by action"
                    >
                        {ACTION_PILLS.map((pill) => {
                            const pillActive = actionFilter === pill.value;
                            return (
                                <button
                                    key={pill.value}
                                    type="button"
                                    onClick={() => {
                                        setActionFilter(pill.value);
                                        setPage(1);
                                    }}
                                    className={cn(
                                        "rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                                        pillActive
                                            ? "border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900"
                                            : "border-border bg-background text-muted-foreground hover:bg-accent/50 hover:text-foreground"
                                    )}
                                >
                                    {pill.label}
                                </button>
                            );
                        })}
                    </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        onClick={() => void loadAudit()}
                        disabled={isLoading}
                        aria-label="Refresh history"
                        className="h-8 w-8"
                    >
                        <RefreshCw
                            className={cn("h-3.5 w-3.5", isLoading && "animate-spin")}
                        />
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        onClick={() => void handleExportAudit()}
                        disabled={isLoading || isExporting || totalRows === 0}
                        className="h-8 bg-slate-900 px-3 text-xs text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
                    >
                        {isExporting ? (
                            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                        ) : (
                            <Download className="mr-1.5 h-3.5 w-3.5" />
                        )}
                        Export Excel
                    </Button>
                </div>
            </div>

            {/* Scrollable Per-Product History List */}
            <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50/50 px-6 py-4 dark:bg-slate-900/20">
                {!hasLoadedOnce || (isLoading && rows.length === 0) ? (
                    <div className="flex min-h-[260px] flex-col items-center justify-center gap-2 text-xs text-muted-foreground">
                        <Loader2 className="h-5 w-5 animate-spin text-primary" />
                        <span>Loading history...</span>
                    </div>
                ) : error ? (
                    <div className="flex min-h-[240px] flex-col items-center justify-center rounded-xl border border-dashed border-destructive/40 bg-destructive/5 p-6 text-center">
                        <p className="text-sm font-semibold text-foreground">
                            Could not load history
                        </p>
                        <p className="mt-1 max-w-md text-xs text-muted-foreground">{error}</p>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => void loadAudit()}
                            className="mt-3 h-8 text-xs"
                        >
                            Retry
                        </Button>
                    </div>
                ) : rows.length === 0 ? (
                    <AnimatedEmptyState
                        title="No history entries yet"
                        description={
                            searchText || actionFilter !== "all"
                                ? "Try clearing your search or selecting All actions."
                                : "Quote additions and edits for this product will appear here."
                        }
                    />
                ) : (
                    <ModalContentReveal>
                        <div className="space-y-2.5">
                            {rows.map((row, idx) => {
                                const meta = ACTION_META[row.actionType];
                                const isCreated = row.actionType === "CREATED";
                                const isDeleted = row.actionType === "DELETED";
                                const changedFields =
                                    isCreated || isDeleted ? [] : computeChangedFields(row);

                                return (
                                    <ListRevealContainer key={row.id} index={idx}>
                                        <article className="overflow-hidden rounded-lg border bg-card shadow-xs">
                                            {/* Row 1: Action + Supplier | Time + Actor */}
                                            <div className="flex items-start justify-between gap-3 border-b bg-muted/15 px-4 py-2.5">
                                                <div className="flex min-w-0 items-center gap-2">
                                                    <Badge
                                                        variant="outline"
                                                        className={cn(
                                                            "shrink-0 px-1.5 py-0 text-[10px] font-semibold",
                                                            meta.badgeClass
                                                        )}
                                                    >
                                                        {meta.label}
                                                    </Badge>
                                                    <span className="truncate text-xs font-semibold text-foreground">
                                                        {row.supplierName}
                                                    </span>
                                                    {row.supplierShortcut ? (
                                                        <span className="hidden shrink-0 text-[10px] text-muted-foreground sm:inline">
                                                            {row.supplierShortcut}
                                                        </span>
                                                    ) : null}
                                                </div>

                                                <div className="flex shrink-0 items-center gap-3 text-right">
                                                    <span className="text-[11px] text-muted-foreground">
                                                        {row.actorName}
                                                    </span>
                                                    <span className="font-mono text-[10px] tabular-nums text-foreground">
                                                        {formatTimestamp(
                                                            row.createdAtUtc,
                                                            effectiveTz
                                                        )}
                                                    </span>
                                                </div>
                                            </div>

                                            {/* Row 2: Compact Changes */}
                                            <div className="px-4 py-2.5">
                                                {isDeleted ? (
                                                    <div className="space-y-1.5 text-xs">
                                                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                                                            <div>
                                                                <span className="text-muted-foreground">
                                                                    Removed quote:{" "}
                                                                </span>
                                                                <strong className="font-mono font-semibold tabular-nums text-rose-700 line-through dark:text-rose-400">
                                                                    {formatPhp(
                                                                        row.oldPhpEquivalent ??
                                                                            row.newPhpEquivalent,
                                                                        4
                                                                    )}
                                                                </strong>
                                                            </div>
                                                            {row.newCurrencyCode !== "PHP" ? (
                                                                <div className="text-[11px] text-muted-foreground">
                                                                    {formatCurrencyAmount(
                                                                        row.oldInputAmount ??
                                                                            row.newInputAmount,
                                                                        row.oldCurrencyCode ??
                                                                            row.newCurrencyCode,
                                                                        4
                                                                    )}{" "}
                                                                    @{" "}
                                                                    {formatRate(
                                                                        row.oldFxRate ??
                                                                            row.newFxRate
                                                                    )}
                                                                </div>
                                                            ) : null}
                                                            <div className="text-[11px] text-muted-foreground">
                                                                Eff.{" "}
                                                                <span className="font-mono text-foreground">
                                                                    {row.oldEffectiveDate ??
                                                                        row.newEffectiveDate}
                                                                </span>
                                                            </div>
                                                        </div>
                                                        <p className="rounded-md bg-rose-50/70 px-2.5 py-1.5 text-[11px] text-rose-800 dark:bg-rose-950/30 dark:text-rose-200">
                                                            <span className="font-semibold">
                                                                Reason:
                                                            </span>{" "}
                                                            {row.newRemarks || "-"}
                                                        </p>
                                                    </div>
                                                ) : isCreated ? (
                                                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                                                        <div>
                                                            <span className="text-muted-foreground">
                                                                PHP Eq.:{" "}
                                                            </span>
                                                            <strong className="font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                                                                {formatPhp(
                                                                    row.newPhpEquivalent,
                                                                    4
                                                                )}
                                                            </strong>
                                                        </div>
                                                        {row.newCurrencyCode !== "PHP" ? (
                                                            <div className="text-[11px] text-muted-foreground">
                                                                {formatCurrencyAmount(
                                                                    row.newInputAmount,
                                                                    row.newCurrencyCode,
                                                                    4
                                                                )}{" "}
                                                                @ {formatRate(row.newFxRate)}
                                                            </div>
                                                        ) : null}
                                                        <div className="text-[11px] text-muted-foreground">
                                                            Eff.{" "}
                                                            <span className="font-mono text-foreground">
                                                                {row.newEffectiveDate}
                                                            </span>
                                                        </div>
                                                        {row.newRemarks ? (
                                                            <p className="w-full text-[11px] text-muted-foreground">
                                                                “{row.newRemarks}”
                                                            </p>
                                                        ) : null}
                                                    </div>
                                                ) : changedFields.length === 0 ? (
                                                    <p className="text-xs italic text-muted-foreground">
                                                        No field changes recorded.
                                                    </p>
                                                ) : (
                                                    <div className="space-y-1">
                                                        {changedFields.map((diff) => {
                                                            const deltaNum = Number(
                                                                diff.deltaPct ?? 0
                                                            );
                                                            return (
                                                                <div
                                                                    key={diff.key}
                                                                    className="flex flex-wrap items-center gap-1.5 text-[11px]"
                                                                >
                                                                    <span className="min-w-[68px] font-medium text-muted-foreground">
                                                                        {diff.label}
                                                                    </span>
                                                                    <span className="font-mono tabular-nums text-muted-foreground line-through">
                                                                        {diff.oldValue}
                                                                    </span>
                                                                    <ArrowRight className="h-3 w-3 shrink-0 text-muted-foreground" />
                                                                    <span className="font-mono font-semibold tabular-nums text-foreground">
                                                                        {diff.newValue}
                                                                    </span>
                                                                    {diff.deltaPct &&
                                                                    diff.deltaPct !== "0.00" ? (
                                                                        <span
                                                                            className={cn(
                                                                                "font-mono text-[10px] font-semibold tabular-nums",
                                                                                deltaNum > 0
                                                                                    ? "text-amber-700 dark:text-amber-400"
                                                                                    : "text-emerald-700 dark:text-emerald-400"
                                                                            )}
                                                                        >
                                                                            (
                                                                            {formatSignedPercent(
                                                                                diff.deltaPct
                                                                            )}
                                                                            )
                                                                        </span>
                                                                    ) : null}
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                )}
                                            </div>

                                            {/* Row 3: Median Impact */}
                                            <div className="border-t bg-muted/10 px-4 py-1.5">
                                                <MedianImpactLine
                                                    oldMedian={row.oldItemMedianPhp}
                                                    newMedian={row.newItemMedianPhp}
                                                />
                                            </div>
                                        </article>
                                    </ListRevealContainer>
                                );
                            })}
                        </div>
                    </ModalContentReveal>
                )}
            </div>

            {/* Single-Row Footer Pager */}
            <div className="flex shrink-0 items-center justify-between border-t bg-card px-6 py-3 text-xs text-muted-foreground">
                <span className="tabular-nums">
                    Showing <strong className="font-semibold text-foreground">{startIdx}</strong>–
                    <strong className="font-semibold text-foreground">{endIdx}</strong> of{" "}
                    <strong className="font-semibold text-foreground">{totalRows}</strong>
                </span>
                <div className="flex items-center gap-2">
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setPage(safePage - 1)}
                        disabled={safePage <= 1 || isLoading}
                        className="h-7 px-2 text-xs"
                    >
                        <ChevronLeft className="h-3.5 w-3.5" />
                        Prev
                    </Button>
                    <span className="min-w-[54px] text-center text-[11px] font-medium tabular-nums text-foreground">
                        {safePage} / {totalPages}
                    </span>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setPage(safePage + 1)}
                        disabled={safePage >= totalPages || isLoading}
                        className="h-7 px-2 text-xs"
                    >
                        Next
                        <ChevronRight className="h-3.5 w-3.5" />
                    </Button>
                </div>
            </div>
        </div>
    );
}
