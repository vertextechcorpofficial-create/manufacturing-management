"use client";

import React from "react";
import {
    Bar,
    BarChart,
    CartesianGrid,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from "recharts";
import { Download, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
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
import { buildCurrencyComboboxOptions, formatPct, formatPhp } from "../utils/format";
import { FilterCombobox } from "./FilterCombobox";
import { AnimatedEmptyState } from "./MotionPrimitives";
import type {
    ComboboxOption,
    ComponentAnalysisPayload,
    FilterOptionsPayload,
    LiveForexPayload,
} from "../types";

const WINDOW_OPTIONS: ComboboxOption[] = [
    { value: "3", label: "Last 3 months" },
    { value: "6", label: "Last 6 months" },
    { value: "12", label: "Last 12 months" },
    { value: "all", label: "All time" },
    { value: "custom", label: "Custom date range" },
];

interface ReportsTabProps {
    data: ComponentAnalysisPayload | null;
    loading: boolean;
    filters: FilterOptionsPayload | null;
    liveForex: LiveForexPayload | null;
    windowValue: string;
    dateFrom: string;
    dateTo: string;
    supplierId: string;
    branchId: string;
    poCurrencyCode: string;
    onWindowChange: (val: string) => void;
    onDateFromChange: (val: string) => void;
    onDateToChange: (val: string) => void;
    onSupplierChange: (val: string) => void;
    onBranchChange: (val: string) => void;
    onCurrencyChange: (val: string) => void;
    onExportComponentsExcel: () => void;
}

export function ReportsTab({
    data,
    loading,
    filters,
    liveForex,
    windowValue,
    dateFrom,
    dateTo,
    supplierId,
    branchId,
    poCurrencyCode,
    onWindowChange,
    onDateFromChange,
    onDateToChange,
    onSupplierChange,
    onBranchChange,
    onCurrencyChange,
    onExportComponentsExcel,
}: ReportsTabProps) {
    const supplierOptions: ComboboxOption[] = [
        { value: "", label: "All suppliers" },
        ...(filters?.suppliers || []).map((s) => ({ value: String(s.id), label: s.name })),
    ];
    const branchOptions: ComboboxOption[] = [
        { value: "", label: "All branches" },
        ...(filters?.branches || []).map((b) => ({
            value: String(b.id),
            label: b.name,
            hint: b.code || undefined,
        })),
    ];
    const currencyOptions = buildCurrencyComboboxOptions(filters?.currencies, liveForex);

    const chartData = (data?.rows || []).slice(0, 10).map((r) => ({
        name: r.expenseType,
        amount: Number(r.totalAmountPhp),
    }));

    return (
        <div className="space-y-4">
            <div className="rounded-xl border bg-card shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
                    <div>
                        <h2 className="text-base font-bold text-foreground">
                            Cost Component Analysis (PHP)
                        </h2>
                        <p className="text-xs text-muted-foreground">
                            Breakdown of additional landed-cost charges across finalized purchase orders containing Raw Materials or Packaging Items.
                        </p>
                    </div>
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={onExportComponentsExcel}
                        disabled={loading || !data || data.rows.length === 0}
                    >
                        <Download className="mr-1.5 h-3.5 w-3.5" />
                        Export Excel
                    </Button>
                </div>

                <div className="space-y-2.5 border-b bg-muted/20 p-4">
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                        <FilterCombobox
                            value={windowValue}
                            onValueChange={onWindowChange}
                            options={WINDOW_OPTIONS}
                            placeholder="Time Window"
                            className="w-full bg-background"
                        />
                        <FilterCombobox
                            value={supplierId}
                            onValueChange={onSupplierChange}
                            options={supplierOptions}
                            placeholder="All suppliers"
                            searchPlaceholder="Search supplier..."
                            className="w-full bg-background"
                        />
                        <FilterCombobox
                            value={branchId}
                            onValueChange={onBranchChange}
                            options={branchOptions}
                            placeholder="All branches"
                            searchPlaceholder="Search branch..."
                            className="w-full bg-background"
                        />
                        <FilterCombobox
                            value={poCurrencyCode}
                            onValueChange={onCurrencyChange}
                            options={currencyOptions}
                            placeholder="All currencies"
                            searchPlaceholder="Search ISO currency..."
                            className="w-full bg-background"
                        />
                    </div>
                    {windowValue === "custom" ? (
                        <div className="flex flex-wrap items-center gap-2.5 rounded-lg border bg-background/80 px-3 py-2">
                            <span className="text-xs font-medium text-muted-foreground">Custom Date Range:</span>
                            <div className="flex items-center gap-1.5">
                                <span className="text-xs text-muted-foreground">From</span>
                                <Input
                                    type="date"
                                    aria-label="Report custom range start date"
                                    value={dateFrom}
                                    onChange={(e) => onDateFromChange(e.target.value)}
                                    className="h-8 w-40 bg-background text-xs"
                                />
                            </div>
                            <div className="flex items-center gap-1.5">
                                <span className="text-xs text-muted-foreground">To</span>
                                <Input
                                    type="date"
                                    aria-label="Report custom range end date"
                                    value={dateTo}
                                    onChange={(e) => onDateToChange(e.target.value)}
                                    className="h-8 w-40 bg-background text-xs"
                                />
                            </div>
                        </div>
                    ) : null}
                </div>

                <div className="space-y-4 p-5">
                    <div className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50/70 p-3 text-xs text-blue-900 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200">
                        <Info className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>
                            <strong>Purchase-order charges:</strong> Expenses are recorded per purchase order. On mixed orders that also include Finished Goods, these totals cover the full order&apos;s charges. Each order&apos;s purchase value is counted once in the percentage calculation.
                        </span>
                    </div>

                    {loading ? (
                        <div className="space-y-3">
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                                {Array.from({ length: 4 }).map((_, i) => (
                                    <Skeleton key={i} className="h-20 w-full rounded-lg" />
                                ))}
                            </div>
                            <Skeleton className="h-60 w-full rounded-lg" />
                        </div>
                    ) : !data || data.rows.length === 0 ? (
                        <AnimatedEmptyState
                            title="No landed-cost charges found for these filters"
                            description="Widen the date window or clear supplier, branch, or currency filters to see cost component totals."
                        />
                    ) : (
                        <>
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                                <StatTile label="Finalized POs Analyzed" value={String(data.totalPoCount)} />
                                <StatTile
                                    label="Total PO Purchase Value (PHP)"
                                    value={formatPhp(data.dedupedPoPurchaseValuePhp, 2)}
                                />
                                <StatTile
                                    label="Total Additional Charges (PHP)"
                                    value={formatPhp(data.totalAdditionalCostPhp, 2)}
                                />
                                <StatTile
                                    label="Charges as % of Purchase Value"
                                    value={formatPct(data.overallPctOfPoPurchaseValue)}
                                />
                            </div>

                            {chartData.length > 0 ? (
                                <div className="rounded-xl border p-4">
                                    <h3 className="mb-3 text-xs font-semibold text-foreground">
                                        Top Cost Components by Spend (PHP)
                                    </h3>
                                    <div className="h-64 w-full">
                                        <ResponsiveContainer width="100%" height="100%">
                                            <BarChart
                                                data={chartData}
                                                layout="vertical"
                                                margin={{ top: 4, right: 24, left: 16, bottom: 4 }}
                                            >
                                                <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                                                <XAxis
                                                    type="number"
                                                    tick={{ fontSize: 11 }}
                                                    tickFormatter={(v) => `₱${Number(v).toLocaleString("en-PH")}`}
                                                />
                                                <YAxis
                                                    type="category"
                                                    dataKey="name"
                                                    tick={{ fontSize: 11 }}
                                                    width={150}
                                                />
                                                <Tooltip
                                                    formatter={(v: unknown) => [
                                                        formatPhp(
                                                            typeof v === "number" || typeof v === "string" ? v : null,
                                                            2
                                                        ),
                                                        "Total (PHP)",
                                                    ]}
                                                />
                                                <Bar dataKey="amount" fill="#1d4ed8" radius={[0, 6, 6, 0]} />
                                            </BarChart>
                                        </ResponsiveContainer>
                                    </div>
                                </div>
                            ) : null}

                            <div className="overflow-x-auto rounded-xl border">
                                <Table>
                                    <TableHeader>
                                        <TableRow className="bg-muted/30">
                                            <TableHead>Charge / Expense Type</TableHead>
                                            <TableHead className="text-right">PO Count</TableHead>
                                            <TableHead className="text-right">Total Spend (PHP)</TableHead>
                                            <TableHead className="text-right">Avg per PO (PHP)</TableHead>
                                            <TableHead className="text-right">Share of Charges</TableHead>
                                            <TableHead className="text-right">% of Purchase Value</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {data.rows.map((row) => (
                                            <TableRow key={row.expenseType}>
                                                <TableCell className="text-xs font-medium">{row.expenseType}</TableCell>
                                                <TableCell className="text-right font-mono text-xs tabular-nums">{row.poCount}</TableCell>
                                                <TableCell className="text-right font-mono text-xs font-semibold tabular-nums">
                                                    {formatPhp(row.totalAmountPhp, 2)}
                                                </TableCell>
                                                <TableCell className="text-right font-mono text-xs tabular-nums">
                                                    {formatPhp(row.avgPerPoPhp, 2)}
                                                </TableCell>
                                                <TableCell className="text-right font-mono text-xs tabular-nums">
                                                    {formatPct(row.shareOfAdditionalCostPct)}
                                                </TableCell>
                                                <TableCell className="text-right font-mono text-xs font-semibold text-blue-700 tabular-nums dark:text-blue-400">
                                                    {formatPct(row.pctOfPoPurchaseValue)}
                                                </TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </div>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}

function StatTile({ label, value }: { label: string; value: string }) {
    return (
        <div className="rounded-xl border bg-muted/20 px-4 py-3">
            <p className="text-[11px] font-medium text-muted-foreground">{label}</p>
            <p className="mt-1 text-lg font-bold tracking-tight text-foreground tabular-nums">{value}</p>
        </div>
    );
}
