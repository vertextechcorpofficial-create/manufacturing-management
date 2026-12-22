"use client";

import React from "react";
import {
    AlertTriangle,
    ArrowDown,
    ArrowUp,
    ArrowUpDown,
    History,
    Pencil,
    XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
    Tooltip,
    TooltipContent,
    TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { ItemLandedCostRow, ItemSortBy } from "../types";
import {
    formatPhp,
    formatShortTimestamp,
    formatSignedPercent,
    getMedianBasisLabel,
} from "../utils/format";
import { AnimatedEmptyState } from "./MotionPrimitives";
import { RangeMedianPlot } from "./RangeMedianPlot";

interface ItemsTableProps {
    items: ItemLandedCostRow[];
    isLoading: boolean;
    error: string | null;
    timeZone: string;
    activeProductId: number | null;
    sortBy: ItemSortBy;
    hasActiveFilters: boolean;
    onSortByChange: (sortBy: ItemSortBy) => void;
    onOpenQuotes: (item: ItemLandedCostRow) => void;
    onOpenHistory: (item: ItemLandedCostRow) => void;
    onResetFilters: () => void;
    onRetry: () => void;
}

const TABLE_GRID_CLASS =
    "grid-cols-[minmax(230px,1.5fr)_minmax(130px,160px)_64px_122px_minmax(195px,1.2fr)_170px_148px_136px]";

function SortableHeader({
    label,
    targetSort,
    currentSort,
    direction,
    align = "left",
    className,
    activeClassName,
    onToggle,
}: {
    label: string;
    targetSort: ItemSortBy;
    currentSort: ItemSortBy;
    direction: "asc" | "desc";
    align?: "left" | "right";
    className?: string;
    activeClassName?: string;
    onToggle: (next: ItemSortBy) => void;
}) {
    const isActive = currentSort === targetSort;
    const Icon = !isActive ? ArrowUpDown : direction === "asc" ? ArrowUp : ArrowDown;

    return (
        <Tooltip>
            <TooltipTrigger asChild>
                <button
                    type="button"
                    onClick={() => onToggle(isActive ? "quoted_first" : targetSort)}
                    className={cn(
                        "inline-flex items-center gap-1 py-3 text-[10px] font-semibold uppercase tracking-wider transition-colors hover:text-foreground",
                        align === "right" ? "ml-auto justify-end text-right" : "justify-start text-left",
                        isActive && (activeClassName || "text-foreground"),
                        className
                    )}
                >
                    <span>{label}</span>
                    <Icon
                        className={cn(
                            "h-3 w-3 shrink-0 transition-opacity",
                            isActive ? "opacity-100" : "opacity-45"
                        )}
                    />
                </button>
            </TooltipTrigger>
            <TooltipContent side="top" className="text-xs">
                {isActive
                    ? "Sorted by this column. Click to return to Quoted First."
                    : "Click to sort by this column"}
            </TooltipContent>
        </Tooltip>
    );
}

export function ItemsTable({
    items,
    isLoading,
    error,
    timeZone,
    activeProductId,
    sortBy,
    hasActiveFilters,
    onSortByChange,
    onOpenQuotes,
    onOpenHistory,
    onResetFilters,
    onRetry,
}: ItemsTableProps) {
    if (error && !isLoading) {
        return (
            <div className="min-h-[420px] rounded-xl border bg-card p-6 shadow-xs">
                <div className="flex min-h-[320px] flex-col items-center justify-center rounded-xl border border-dashed border-destructive/40 bg-destructive/5 px-6 py-12 text-center">
                    <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
                        <XCircle className="h-6 w-6" />
                    </div>
                    <p className="text-sm font-semibold text-foreground">
                        Unable to load landed cost data
                    </p>
                    <p className="mt-1.5 max-w-xl text-xs text-muted-foreground">{error}</p>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={onRetry}
                        className="mt-4 h-8 px-4 text-xs"
                    >
                        Try Again
                    </Button>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-[420px] overflow-hidden rounded-xl border bg-card shadow-xs">
            <div className="overflow-x-auto">
                <div className="min-w-[1090px]">
                    {/* Table Header */}
                    <div
                        className={cn(
                            "grid items-center gap-2 border-b bg-muted/40 px-4 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground",
                            TABLE_GRID_CLASS
                        )}
                    >
                        <SortableHeader
                            label="Item Code & Name"
                            targetSort="code_asc"
                            currentSort={sortBy}
                            direction="asc"
                            onToggle={onSortByChange}
                        />
                        <span className="py-3">Type</span>
                        <span className="py-3">UOM</span>
                        <SortableHeader
                            label="Active Suppliers"
                            targetSort="most_suppliers"
                            currentSort={sortBy}
                            direction="desc"
                            onToggle={onSortByChange}
                        />
                        <SortableHeader
                            label="Range & Median Plot (PHP)"
                            targetSort="spread_desc"
                            currentSort={sortBy}
                            direction="desc"
                            onToggle={onSortByChange}
                        />
                        <div className="flex self-stretch items-center justify-end bg-emerald-50/70 px-3 dark:bg-emerald-950/30">
                            <SortableHeader
                                label="Supplier Median (PHP)"
                                targetSort="median_desc"
                                currentSort={sortBy}
                                direction="desc"
                                align="right"
                                className="text-emerald-700 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300"
                                activeClassName="text-emerald-900 dark:text-emerald-200"
                                onToggle={onSortByChange}
                            />
                        </div>
                        <span className="py-3 text-right">PO Reg. Median (Ref)</span>
                        <span className="py-3 text-right">Actions</span>
                    </div>

                    {isLoading ? (
                        <div className="divide-y">
                            {[0, 1, 2, 3, 4, 5].map((idx) => (
                                <div
                                    key={idx}
                                    className={cn(
                                        "grid items-center gap-2 px-4 py-4",
                                        TABLE_GRID_CLASS
                                    )}
                                >
                                    <div className="space-y-1.5">
                                        <Skeleton className="h-4 w-44" />
                                        <Skeleton className="h-3 w-28" />
                                    </div>
                                    <Skeleton className="h-5 w-16 rounded-full" />
                                    <Skeleton className="h-4 w-10" />
                                    <Skeleton className="h-5 w-16 rounded-full" />
                                    <Skeleton className="h-5 w-40" />
                                    <Skeleton className="ml-auto h-5 w-20" />
                                    <Skeleton className="ml-auto h-4 w-16" />
                                    <Skeleton className="ml-auto h-8 w-24" />
                                </div>
                            ))}
                        </div>
                    ) : items.length === 0 ? (
                        <div className="p-6">
                            <AnimatedEmptyState
                                title={
                                    hasActiveFilters
                                        ? "No items match your filters"
                                        : "No eligible RM or Packaging items found"
                                }
                                description={
                                    hasActiveFilters
                                        ? "Try adjusting your search query, item type, supplier filter, or clear active filters."
                                        : "Active Raw Materials and Packaging items will appear here."
                                }
                                action={
                                    hasActiveFilters ? (
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            onClick={onResetFilters}
                                            className="h-8 text-xs"
                                        >
                                            Reset Filters
                                        </Button>
                                    ) : undefined
                                }
                            />
                        </div>
                    ) : (
                        <div className="divide-y">
                            {items.map((item) => {
                                const isActive = activeProductId === item.productId;
                                const isRm = item.productTypeId === 389;
                                const countBadgeClass =
                                    item.activeSupplierCount >= 3
                                        ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                                        : item.activeSupplierCount >= 1
                                          ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
                                          : "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300";

                                return (
                                    <div
                                        key={item.productId}
                                        className={cn(
                                            "grid items-center gap-2 px-4 py-3.5 transition-colors hover:bg-muted/25",
                                            TABLE_GRID_CLASS,
                                            isActive && "bg-muted/35"
                                        )}
                                    >
                                        {/* Item Code & Name */}
                                        <div className="min-w-0">
                                            <p className="truncate text-sm font-semibold text-foreground">
                                                {item.productName}
                                            </p>
                                            <p className="truncate text-[11px] text-muted-foreground">
                                                <span className="font-mono font-medium">
                                                    {item.productCode}
                                                </span>
                                                {" · "}
                                                {item.lastUpdatedAtUtc
                                                    ? `Updated ${formatShortTimestamp(item.lastUpdatedAtUtc, timeZone)}`
                                                    : "No updates yet"}
                                            </p>
                                        </div>

                                        {/* Type badge (product_type.name) */}
                                        <div className="min-w-0">
                                            <Badge
                                                variant="outline"
                                                className={cn(
                                                    "max-w-full truncate px-2 py-0.5 text-[10px] font-semibold",
                                                    isRm
                                                        ? "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300"
                                                        : "border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-800 dark:bg-violet-950/50 dark:text-violet-300"
                                                )}
                                                title={item.productTypeName}
                                            >
                                                {item.productTypeName || "-"}
                                            </Badge>
                                        </div>

                                        {/* UOM */}
                                        <span className="text-xs font-medium text-muted-foreground">
                                            {item.uom}
                                        </span>

                                        {/* Active Suppliers badge */}
                                        <div>
                                            <span
                                                className={cn(
                                                    "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums",
                                                    countBadgeClass
                                                )}
                                            >
                                                {item.activeSupplierCount < 3 ? (
                                                    <AlertTriangle className="h-3 w-3 shrink-0" />
                                                ) : null}
                                                {item.activeSupplierCount} active
                                            </span>
                                        </div>

                                        {/* Range & Median Plot */}
                                        <div>
                                            <RangeMedianPlot
                                                quotes={item.quotes}
                                                minPhp={item.minPhp}
                                                maxPhp={item.maxPhp}
                                                spreadPct={item.spreadPct}
                                                medianPhp={item.supplierMedianPhp}
                                            />
                                        </div>

                                        {/* Supplier Median (PHP) */}
                                        <div className="-my-3.5 flex flex-col items-end justify-center self-stretch bg-emerald-50/50 px-3 py-2 text-right dark:bg-emerald-950/20">
                                            {item.supplierMedianPhp ? (
                                                <>
                                                    <span className="font-mono text-sm font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                                                        {formatPhp(item.supplierMedianPhp, 4)}
                                                    </span>
                                                    <span className="text-[10px] italic text-emerald-700/80 dark:text-emerald-400/80">
                                                        {getMedianBasisLabel(item.activeSupplierCount)}
                                                    </span>
                                                </>
                                            ) : (
                                                <span className="rounded-md bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                                                    No Median
                                                </span>
                                            )}
                                        </div>

                                        {/* PO Reg. Median (Ref) */}
                                        <div className="flex flex-col items-end text-right">
                                            {item.poRegMedianPhp ? (
                                                <>
                                                    <Tooltip>
                                                        <TooltipTrigger asChild>
                                                            <span className="cursor-default font-mono text-xs font-medium tabular-nums text-foreground">
                                                                {formatPhp(item.poRegMedianPhp, 4)}
                                                            </span>
                                                        </TooltipTrigger>
                                                        <TooltipContent side="top" className="text-xs">
                                                            Median of {item.poRegSampleCount} finalized PO landed cost line(s)
                                                        </TooltipContent>
                                                    </Tooltip>
                                                    {item.varianceVsPoPct ? (
                                                        <span
                                                            className={cn(
                                                                "mt-0.5 rounded px-1 py-0 text-[10px] font-medium tabular-nums",
                                                                Number(item.varianceVsPoPct) > 0
                                                                    ? "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300"
                                                                    : Number(item.varianceVsPoPct) < 0
                                                                      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
                                                                      : "bg-muted text-muted-foreground"
                                                            )}
                                                        >
                                                            {formatSignedPercent(item.varianceVsPoPct)} vs PO
                                                        </span>
                                                    ) : null}
                                                </>
                                            ) : (
                                                <span className="text-xs text-muted-foreground">-</span>
                                            )}
                                        </div>

                                        {/* Actions */}
                                        <div className="flex items-center justify-end gap-1.5">
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="outline"
                                                onClick={() => onOpenQuotes(item)}
                                                className="h-8 px-3 text-xs"
                                            >
                                                <Pencil className="mr-1 h-3 w-3" />
                                                Manage
                                            </Button>
                                            <Tooltip>
                                                <TooltipTrigger asChild>
                                                    <Button
                                                        type="button"
                                                        size="icon"
                                                        variant="outline"
                                                        onClick={() => onOpenHistory(item)}
                                                        aria-label={`View quote history for ${item.productName}`}
                                                        className="h-8 w-8 text-muted-foreground hover:text-foreground"
                                                    >
                                                        <History className="h-3.5 w-3.5" />
                                                    </Button>
                                                </TooltipTrigger>
                                                <TooltipContent side="top" className="text-xs">
                                                    View item audit history
                                                </TooltipContent>
                                            </Tooltip>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
