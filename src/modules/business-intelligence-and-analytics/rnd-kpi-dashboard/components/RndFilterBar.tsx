"use client";

import React, { useMemo } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { KpiComboboxFilter } from "@/modules/shared/kpi/components/KpiComboboxFilter";
import type { ComboboxOption, CompareMode, PeriodPreset } from "@/modules/shared/kpi/types";
import type { RndFilterCatalog, RndKpiFilters } from "../types";

const PRESET_OPTIONS: ComboboxOption[] = [
    { value: "daily", label: "Daily (Today)" },
    { value: "weekly", label: "Weekly (Last 7 Days)" },
    { value: "monthly", label: "Monthly (Current Month)" },
    { value: "quarterly", label: "Quarterly (Current Quarter)" },
    { value: "ytd", label: "Year to Date" },
    { value: "custom", label: "Custom Range" },
];

const COMPARE_OPTIONS: ComboboxOption[] = [
    { value: "previous_period", label: "Previous Period" },
    { value: "baseline", label: "Approved Baseline" },
    { value: "none", label: "No Comparison" },
];

interface RndFilterBarProps {
    filters: RndKpiFilters;
    catalog: RndFilterCatalog;
    catalogLoading: boolean;
    onPresetChange: (preset: PeriodPreset) => void;
    onUpdateFilter: <K extends keyof RndKpiFilters>(key: K, value: RndKpiFilters[K]) => void;
    onReset: () => void;
}

export function RndFilterBar({
    filters,
    catalog,
    catalogLoading,
    onPresetChange,
    onUpdateFilter,
    onReset,
}: RndFilterBarProps) {
    const branchOptions = useMemo<ComboboxOption[]>(
        () => [{ value: "all", label: "All Branches" }, ...catalog.branches],
        [catalog.branches]
    );
    const productOptions = useMemo<ComboboxOption[]>(
        () => [{ value: "all", label: "All Products" }, ...catalog.products],
        [catalog.products]
    );
    const supplierOptions = useMemo<ComboboxOption[]>(
        () => [{ value: "all", label: "All Suppliers" }, ...catalog.suppliers],
        [catalog.suppliers]
    );

    return (
        <Card className="shadow-xs border-border/70">
            <CardContent className="p-4 space-y-3">
                <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-4">
                    <KpiComboboxFilter
                        label="Reporting Period"
                        value={filters.periodPreset}
                        onChange={(v) => onPresetChange(v as PeriodPreset)}
                        options={PRESET_OPTIONS}
                        searchPlaceholder="Search period..."
                    />
                    <div className="flex flex-col gap-1">
                        <span className="text-[11px] font-medium text-muted-foreground leading-none">
                            Date From
                        </span>
                        <Input
                            type="date"
                            value={filters.dateFrom}
                            onChange={(e) => onUpdateFilter("dateFrom", e.target.value)}
                            className="h-9 text-xs"
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <span className="text-[11px] font-medium text-muted-foreground leading-none">
                            Date To
                        </span>
                        <Input
                            type="date"
                            value={filters.dateTo}
                            onChange={(e) => onUpdateFilter("dateTo", e.target.value)}
                            className="h-9 text-xs"
                        />
                    </div>
                    <KpiComboboxFilter
                        label="Comparison"
                        value={filters.compareMode}
                        onChange={(v) => onUpdateFilter("compareMode", v as CompareMode)}
                        options={COMPARE_OPTIONS}
                        searchPlaceholder="Search comparison..."
                    />
                </div>

                <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-4 items-end">
                    <KpiComboboxFilter
                        label="Branch"
                        value={filters.branchId}
                        onChange={(v) => onUpdateFilter("branchId", v)}
                        options={branchOptions}
                        disabled={catalogLoading}
                        searchPlaceholder="Search branch..."
                    />
                    <KpiComboboxFilter
                        label="Product"
                        value={filters.productId}
                        onChange={(v) => onUpdateFilter("productId", v)}
                        options={productOptions}
                        disabled={catalogLoading}
                        searchPlaceholder="Search product..."
                    />
                    <KpiComboboxFilter
                        label="Supplier"
                        value={filters.supplierId}
                        onChange={(v) => onUpdateFilter("supplierId", v)}
                        options={supplierOptions}
                        disabled={catalogLoading}
                        searchPlaceholder="Search supplier..."
                    />
                    <div className="flex justify-end">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={onReset}
                            className="h-9 w-full sm:w-auto gap-1.5 text-xs"
                        >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Reset Filters
                        </Button>
                    </div>
                </div>
            </CardContent>
        </Card>
    );
}
