"use client";

import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
    AlertTriangle,
    Ban,
    ChevronDown,
    ChevronRight,
    Download,
    FilePlus2,
    FilterX,
    Info,
    Search,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import { formatInZone } from "@/lib/datetime";
import { formatPct, formatPhp, formatQty } from "../utils/format";
import { FilterCombobox } from "./FilterCombobox";
import { ItemTrendChart } from "./ItemTrendChart";
import { AnimatedEmptyState } from "./MotionPrimitives";
import { PaginationBar } from "./PaginationBar";
import type {
    ComboboxOption,
    ExcludedSummary,
    FilterOptionsPayload,
    ItemMedianRow,
    ItemTrendPoint,
    RegisterSampleLine,
} from "../types";

const WINDOW_OPTIONS: ComboboxOption[] = [
    { value: "3", label: "Last 3 months" },
    { value: "6", label: "Last 6 months" },
    { value: "12", label: "Last 12 months" },
    { value: "all", label: "All time" },
    { value: "custom", label: "Custom date range" },
];

interface ItemCostsTabProps {
    items: ItemMedianRow[];
    totalItems: number;
    page: number;
    pageSize: number;
    loading: boolean;
    filters: FilterOptionsPayload | null;
    excluded: ExcludedSummary | null;
    windowValue: string;
    dateFrom: string;
    dateTo: string;
    productTypeId: string;
    query: string;
    driftThresholdPct: number;
    onlyWithPrices: boolean;
    selectedProductIds: number[];
    timeZone: string | null;
    trendByProduct: Record<number, { loading: boolean; points: ItemTrendPoint[] }>;
    onWindowChange: (val: string) => void;
    onDateFromChange: (val: string) => void;
    onDateToChange: (val: string) => void;
    onProductTypeChange: (val: string) => void;
    onQueryChange: (val: string) => void;
    onDriftThresholdChange: (val: number) => void;
    onOnlyWithPricesChange: (val: boolean) => void;
    onToggleSelect: (productId: number) => void;
    onToggleSelectAllOnPage: (checked: boolean) => void;
    onPageChange: (p: number) => void;
    onPageSizeChange: (size: number) => void;
    onLoadTrend: (productId: number) => void;
    onOpenExcluded: () => void;
    onRequestExclude: (line: RegisterSampleLine) => void;
    onOpenCreateDraft: () => void;
    onExportExcel: () => void;
}

export function ItemCostsTab({
    items,
    totalItems,
    page,
    pageSize,
    loading,
    filters,
    excluded,
    windowValue,
    dateFrom,
    dateTo,
    productTypeId,
    query,
    driftThresholdPct,
    onlyWithPrices,
    selectedProductIds,
    timeZone,
    trendByProduct,
    onWindowChange,
    onDateFromChange,
    onDateToChange,
    onProductTypeChange,
    onQueryChange,
    onDriftThresholdChange,
    onOnlyWithPricesChange,
    onToggleSelect,
    onToggleSelectAllOnPage,
    onPageChange,
    onPageSizeChange,
    onLoadTrend,
    onOpenExcluded,
    onRequestExclude,
    onOpenCreateDraft,
    onExportExcel,
}: ItemCostsTabProps) {
    const [expandedId, setExpandedId] = useState<number | null>(null);
    const [driftInput, setDriftInput] = useState<string>(String(driftThresholdPct));

    // Dynamically loaded from product_type master table (no hardcoded labels)
    const productTypeOptions: ComboboxOption[] = [
        { value: "", label: "All Product Types" },
        ...(filters?.productTypes || []).map((pt) => ({
            value: String(pt.id),
            label: pt.name,
        })),
    ];

    const handleToggleExpand = (productId: number) => {
        if (expandedId === productId) {
            setExpandedId(null);
            return;
        }
        setExpandedId(productId);
        onLoadTrend(productId);
    };

    // Numeric input guidelines: auto-select on focus/click, allow empty while typing, fallback on blur
    const handleDriftFocusOrClick = (e: React.FocusEvent<HTMLInputElement> | React.MouseEvent<HTMLInputElement>) => {
        e.currentTarget.select();
    };

    const handleDriftChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const raw = e.target.value;
        if (raw === "") {
            setDriftInput("");
            return;
        }
        if (/^\d{0,3}(\.\d{0,2})?$/.test(raw)) {
            setDriftInput(raw);
            const parsed = Number(raw);
            if (Number.isFinite(parsed) && parsed >= 0) {
                onDriftThresholdChange(parsed);
            }
        }
    };

    const handleDriftBlur = () => {
        const parsed = Number(driftInput);
        if (driftInput.trim() === "" || !Number.isFinite(parsed) || parsed < 0) {
            setDriftInput("0");
            onDriftThresholdChange(0);
        } else {
            setDriftInput(String(parsed));
            onDriftThresholdChange(parsed);
        }
    };

    const pageProductIds = items.map((i) => i.productId);
    const allOnPageSelected =
        pageProductIds.length > 0 && pageProductIds.every((id) => selectedProductIds.includes(id));

    return (
        <div className="rounded-xl border bg-card shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
                <div>
                    <h2 className="text-base font-bold text-foreground">Item Landed Costs (Median)</h2>
                    <p className="text-xs text-muted-foreground">
                        Middle (median) landed unit cost from finalized purchase orders. Expand any item to inspect contributing receipts and historical trend.
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {excluded && excluded.total > 0 ? (
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={onOpenExcluded}
                            className="border-rose-200 bg-rose-50/70 text-rose-700 hover:bg-rose-100 hover:text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
                        >
                            <FilterX className="mr-1.5 h-3.5 w-3.5" />
                            {excluded.total} Excluded Line{excluded.total === 1 ? "" : "s"}
                        </Button>
                    ) : null}
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={onExportExcel}
                        disabled={loading || items.length === 0}
                    >
                        <Download className="mr-1.5 h-3.5 w-3.5" />
                        Export Excel
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        onClick={onOpenCreateDraft}
                        disabled={selectedProductIds.length === 0}
                    >
                        <FilePlus2 className="mr-1.5 h-3.5 w-3.5" />
                        {selectedProductIds.length > 0
                            ? `Create Cost Sheet (${selectedProductIds.length})`
                            : "Create Cost Sheet"}
                    </Button>
                </div>
            </div>

            <div className="space-y-2.5 border-b bg-muted/20 p-4">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-12">
                    <div className="relative lg:col-span-4">
                        <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                        <Input
                            value={query}
                            onChange={(e) => onQueryChange(e.target.value)}
                            placeholder="Search item code or name..."
                            className="h-9 bg-background pl-8 text-sm"
                        />
                    </div>
                    <div className="lg:col-span-2">
                        <FilterCombobox
                            value={productTypeId}
                            onValueChange={onProductTypeChange}
                            options={productTypeOptions}
                            placeholder="All Product Types"
                            searchPlaceholder="Filter product type..."
                            className="w-full bg-background"
                        />
                    </div>
                    <div className="lg:col-span-2">
                        <FilterCombobox
                            value={windowValue}
                            onValueChange={onWindowChange}
                            options={WINDOW_OPTIONS}
                            placeholder="Price Window"
                            searchPlaceholder="Select time window..."
                            className="w-full bg-background"
                        />
                    </div>
                    <div
                        className="flex items-center gap-2 rounded-md border bg-background px-2.5 lg:col-span-2"
                        title="Flags items whose Latest PO Landed cost differs from their Posted Sheet Cost by more than this percentage"
                    >
                        <span className="whitespace-nowrap text-xs text-muted-foreground">Latest PO Alert &gt; %</span>
                        <Input
                            type="text"
                            inputMode="decimal"
                            aria-label="Latest PO price alert percentage"
                            value={driftInput}
                            onFocus={handleDriftFocusOrClick}
                            onClick={handleDriftFocusOrClick}
                            onChange={handleDriftChange}
                            onBlur={handleDriftBlur}
                            className="h-8 border-0 px-1 text-right font-mono text-xs shadow-none focus-visible:ring-0"
                        />
                    </div>
                    <label className="flex cursor-pointer items-center gap-2 rounded-md border bg-background px-3 text-xs lg:col-span-2">
                        <Checkbox
                            checked={onlyWithPrices}
                            onCheckedChange={(checked) => onOnlyWithPricesChange(checked === true)}
                        />
                        <span className="truncate">Only items with prices</span>
                    </label>
                </div>

                {windowValue === "custom" ? (
                    <div className="flex flex-wrap items-center gap-2.5 rounded-lg border bg-background/80 px-3 py-2">
                        <span className="text-xs font-medium text-muted-foreground">Custom Date Range:</span>
                        <div className="flex items-center gap-1.5">
                            <span className="text-xs text-muted-foreground">From</span>
                            <Input
                                type="date"
                                aria-label="Custom range start date"
                                value={dateFrom}
                                onChange={(e) => onDateFromChange(e.target.value)}
                                className="h-8 w-40 bg-background text-xs"
                            />
                        </div>
                        <div className="flex items-center gap-1.5">
                            <span className="text-xs text-muted-foreground">To</span>
                            <Input
                                type="date"
                                aria-label="Custom range end date"
                                value={dateTo}
                                onChange={(e) => onDateToChange(e.target.value)}
                                className="h-8 w-40 bg-background text-xs"
                            />
                        </div>
                    </div>
                ) : null}
            </div>

            {loading ? (
                <div className="space-y-2 p-4">
                    {Array.from({ length: 6 }).map((_, i) => (
                        <Skeleton key={i} className="h-12 w-full" />
                    ))}
                </div>
            ) : items.length === 0 ? (
                <div className="p-6">
                    <AnimatedEmptyState
                        title="No matching items found"
                        description="Adjust your product type, search keyword, or date window to see eligible items."
                    />
                </div>
            ) : (
                <div className="overflow-x-auto">
                    <Table className="min-w-[1120px]">
                        <TableHeader>
                            <TableRow className="bg-muted/30">
                                <TableHead className="w-10">
                                    <Checkbox
                                        aria-label="Select all items on this page"
                                        checked={allOnPageSelected}
                                        onCheckedChange={(c) => onToggleSelectAllOnPage(c === true)}
                                    />
                                </TableHead>
                                <TableHead className="w-8" />
                                <TableHead className="min-w-[230px]">Item</TableHead>
                                <TableHead>Unit</TableHead>
                                <TableHead className="text-right">Prices</TableHead>
                                <TableHead className="text-right">Price Range</TableHead>
                                <TableHead
                                    className="text-right"
                                    title="Final landed unit cost from the most recent finalized PO in this window"
                                >
                                    Latest PO Landed
                                </TableHead>
                                <TableHead
                                    className="text-right"
                                    title="Middle (median) landed unit cost across eligible finalized POs"
                                >
                                    Median Landed
                                </TableHead>
                                <TableHead
                                    className="text-right"
                                    title="Middle supplier PO unit price before freight, duties, and landed charges"
                                >
                                    Median Base Price
                                </TableHead>
                                <TableHead
                                    className="text-right"
                                    title="Active reference cost from the latest Posted or Finalized Reference Cost Sheet"
                                >
                                    Posted Sheet Cost
                                </TableHead>
                                <TableHead
                                    className="text-right"
                                    title="Percentage difference between Median Landed and Posted Sheet Cost"
                                >
                                    Median vs. Posted %
                                </TableHead>
                                <TableHead
                                    className="text-right"
                                    title="Current cost_per_unit saved in Product Master"
                                >
                                    Product Master Cost
                                </TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {items.map((item, idx) => {
                                const isExpanded = expandedId === item.productId;
                                const isSelected = selectedProductIds.includes(item.productId);
                                const trendState = trendByProduct[item.productId];
                                const changeNum =
                                    item.changeVsReferencePct !== null
                                        ? Number(item.changeVsReferencePct)
                                        : null;

                                return (
                                    <React.Fragment key={item.productId}>
                                        <motion.tr
                                            initial={{ opacity: 0, y: -5 }}
                                            animate={{ opacity: 1, y: 0 }}
                                            transition={{ duration: 0.14, delay: Math.min(idx * 0.018, 0.2) }}
                                            className={`border-b transition-colors hover:bg-muted/40 ${
                                                isSelected ? "bg-blue-50/40 dark:bg-blue-950/20" : ""
                                            }`}
                                        >
                                            <TableCell>
                                                <Checkbox
                                                    aria-label={`Select ${item.productName}`}
                                                    checked={isSelected}
                                                    onCheckedChange={() => onToggleSelect(item.productId)}
                                                />
                                            </TableCell>
                                            <TableCell>
                                                <button
                                                    type="button"
                                                    onClick={() => handleToggleExpand(item.productId)}
                                                    className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                                                    aria-label={isExpanded ? "Collapse details" : "Expand details"}
                                                >
                                                    {isExpanded ? (
                                                        <ChevronDown className="h-4 w-4" />
                                                    ) : (
                                                        <ChevronRight className="h-4 w-4" />
                                                    )}
                                                </button>
                                            </TableCell>
                                            <TableCell>
                                                <button
                                                    type="button"
                                                    onClick={() => handleToggleExpand(item.productId)}
                                                    className="text-left font-medium text-foreground hover:text-blue-700 dark:hover:text-blue-400"
                                                >
                                                    {item.productName}
                                                </button>
                                                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                                                    <span>{item.productCode}</span>
                                                    <span>•</span>
                                                    <span>{item.productTypeName}</span>
                                                    {item.isDrifting ? (
                                                        <Badge
                                                            variant="outline"
                                                            className="bg-amber-50 text-amber-800 border-amber-200 text-[10px]"
                                                            title={
                                                                item.latestVsReferencePct !== null
                                                                    ? `Latest PO Landed is ${formatPct(item.latestVsReferencePct, { signed: true })} vs. Posted Sheet Cost`
                                                                    : "Latest PO Landed exceeds the alert threshold vs. Posted Sheet Cost"
                                                            }
                                                        >
                                                            Latest PO Alert
                                                            {item.latestVsReferencePct !== null
                                                                ? ` (${formatPct(item.latestVsReferencePct, { signed: true })})`
                                                                : ""}
                                                        </Badge>
                                                    ) : null}
                                                </div>
                                            </TableCell>
                                            <TableCell className="text-xs font-medium">{item.uom}</TableCell>
                                            <TableCell className="text-right tabular-nums">
                                                {item.sampleCount === 0 ? (
                                                    <span className="text-xs text-muted-foreground">-</span>
                                                ) : (
                                                    <div className="flex flex-col items-end">
                                                        <span className="font-mono text-xs font-semibold">
                                                            {item.sampleCount}
                                                        </span>
                                                        {item.fewPricesWarning ? (
                                                            <span className="inline-flex items-center gap-0.5 text-[10px] text-amber-700 dark:text-amber-400">
                                                                <AlertTriangle className="h-2.5 w-2.5" />
                                                                Few prices
                                                            </span>
                                                        ) : null}
                                                    </div>
                                                )}
                                            </TableCell>
                                            <TableCell className="text-right font-mono text-xs tabular-nums">
                                                {item.minLandedUnitCost && item.maxLandedUnitCost ? (
                                                    <div>
                                                        <div>
                                                            {formatPhp(item.minLandedUnitCost, 2)} –{" "}
                                                            {formatPhp(item.maxLandedUnitCost, 2)}
                                                        </div>
                                                        <div className="text-[10px] text-muted-foreground">
                                                            Range {formatPct(item.spreadPct)}
                                                        </div>
                                                    </div>
                                                ) : (
                                                    "-"
                                                )}
                                            </TableCell>
                                            <TableCell className="text-right font-mono text-xs tabular-nums">
                                                {formatPhp(item.latestLandedUnitCost, 4)}
                                            </TableCell>
                                            <TableCell className="text-right font-mono text-xs font-bold text-blue-700 tabular-nums dark:text-blue-400">
                                                {formatPhp(item.medianLandedUnitCost, 4)}
                                            </TableCell>
                                            <TableCell className="text-right font-mono text-xs tabular-nums">
                                                {formatPhp(item.medianPurchaseUnitCost, 4)}
                                            </TableCell>
                                            <TableCell className="text-right font-mono text-xs tabular-nums">
                                                {formatPhp(item.referenceLandedUnitCost, 4)}
                                            </TableCell>
                                            <TableCell className="text-right font-mono text-xs tabular-nums">
                                                {changeNum !== null && Number.isFinite(changeNum) ? (
                                                    <span
                                                        className={`inline-flex rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${
                                                            changeNum > 0
                                                                ? "bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300"
                                                                : changeNum < 0
                                                                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
                                                                  : "text-muted-foreground"
                                                        }`}
                                                    >
                                                        {formatPct(item.changeVsReferencePct, { signed: true })}
                                                    </span>
                                                ) : (
                                                    "-"
                                                )}
                                            </TableCell>
                                            <TableCell className="text-right font-mono text-xs text-muted-foreground tabular-nums">
                                                {formatPhp(item.itemMasterCost, 4)}
                                            </TableCell>
                                        </motion.tr>

                                        <AnimatePresence>
                                            {isExpanded ? (
                                                <tr className="bg-muted/20">
                                                    <td colSpan={12} className="p-4">
                                                        <motion.div
                                                            initial={{ opacity: 0, y: -4 }}
                                                            animate={{ opacity: 1, y: 0 }}
                                                            exit={{ opacity: 0, y: -4 }}
                                                            transition={{ duration: 0.16 }}
                                                            className="space-y-4"
                                                        >
                                                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                                                                <div className="rounded-lg border bg-card p-3">
                                                                    <p className="text-[11px] text-muted-foreground">
                                                                        Total Accepted Quantity (in window)
                                                                    </p>
                                                                    <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                                                                        {item.totalQuantity ? `${formatQty(item.totalQuantity)} ${item.uom}` : "-"}
                                                                    </p>
                                                                </div>
                                                                <div className="rounded-lg border bg-card p-3">
                                                                    <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                                                                        <Info className="h-3 w-3" />
                                                                        Quantity-Weighted Average (for comparison)
                                                                    </p>
                                                                    <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                                                                        {formatPhp(item.weightedAvgLandedUnitCost, 4)}
                                                                    </p>
                                                                </div>
                                                                <div className="rounded-lg border bg-card p-3">
                                                                    <p className="text-[11px] text-muted-foreground">
                                                                        Active Posting Reference
                                                                    </p>
                                                                    <p className="mt-0.5 text-sm font-semibold">
                                                                        {item.referencePostingRef || "-"}
                                                                    </p>
                                                                </div>
                                                            </div>

                                                            <ItemTrendChart
                                                                points={trendState?.points || []}
                                                                loading={Boolean(trendState?.loading)}
                                                                timeZone={timeZone}
                                                            />

                                                            <div className="rounded-lg border bg-card">
                                                                <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
                                                                    <h4 className="text-xs font-semibold">
                                                                        Finalized Prices Included in Window ({item.eligibleSamples.length})
                                                                    </h4>
                                                                    <span className="text-[11px] text-muted-foreground">
                                                                        Excluding a line affects future medians only.
                                                                    </span>
                                                                </div>
                                                                {item.eligibleSamples.length === 0 ? (
                                                                    <p className="p-4 text-xs text-muted-foreground">
                                                                        No finalized receipts in the selected date window.
                                                                    </p>
                                                                ) : (
                                                                    <div className="overflow-x-auto">
                                                                        <Table>
                                                                            <TableHeader>
                                                                                <TableRow className="bg-muted/20">
                                                                                    <TableHead>Cost Sheet / PO</TableHead>
                                                                                    <TableHead>Supplier</TableHead>
                                                                                    <TableHead className="text-right">Accepted Qty</TableHead>
                                                                                    <TableHead className="text-right">Purchase / Unit</TableHead>
                                                                                    <TableHead className="text-right">Landed / Unit</TableHead>
                                                                                    <TableHead>Finalized Date</TableHead>
                                                                                    <TableHead className="text-right">Action</TableHead>
                                                                                </TableRow>
                                                                            </TableHeader>
                                                                            <TableBody>
                                                                                {item.eligibleSamples.map((s) => (
                                                                                    <TableRow key={s.allocationId}>
                                                                                        <TableCell className="text-xs">
                                                                                            <span className="font-medium">{s.landedCostNo}</span>
                                                                                            <span className="text-muted-foreground"> • {s.purchaseOrderNo}</span>
                                                                                        </TableCell>
                                                                                        <TableCell className="text-xs">{s.supplierName}</TableCell>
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
                                                                                        <TableCell className="text-right">
                                                                                            <Button
                                                                                                type="button"
                                                                                                size="sm"
                                                                                                variant="ghost"
                                                                                                className="h-7 px-2 text-xs text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                                                                                                onClick={() => onRequestExclude(s)}
                                                                                            >
                                                                                                <Ban className="mr-1 h-3 w-3" />
                                                                                                Exclude
                                                                                            </Button>
                                                                                        </TableCell>
                                                                                    </TableRow>
                                                                                ))}
                                                                            </TableBody>
                                                                        </Table>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </motion.div>
                                                    </td>
                                                </tr>
                                            ) : null}
                                        </AnimatePresence>
                                    </React.Fragment>
                                );
                            })}
                        </TableBody>
                    </Table>
                </div>
            )}

            <PaginationBar
                page={page}
                pageSize={pageSize}
                total={totalItems}
                onPageChange={onPageChange}
                onPageSizeChange={onPageSizeChange}
                itemLabel="items"
            />
        </div>
    );
}
