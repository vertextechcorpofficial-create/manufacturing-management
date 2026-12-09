"use client";

import React, { useMemo } from "react";
import { FilterX, Search, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import type {
    BranchOption,
    OriginScope,
    ReportingPeriod,
    SupplierKpiFilters,
    SupplierKpiStatus,
    SupplierTendency
} from "@/modules/business-intelligence-and-analytics/supplier-kpi/types";

interface GlobalFilterBarProps {
    filters: SupplierKpiFilters;
    branches: BranchOption[];
    supplierTypes: string[];
    itemCategories: string[];
    countries: string[];
    hasActiveFilters: boolean;
    onFilterChange: <K extends keyof SupplierKpiFilters>(key: K, value: SupplierKpiFilters[K]) => void;
    onResetFilters: () => void;
}

const PERIOD_OPTIONS: { value: ReportingPeriod; label: string }[] = [
    { value: "12m", label: "Last 12 Months" },
    { value: "ytd", label: "Year to Date (YTD)" },
    { value: "q4", label: "Q4 (Current Year)" },
    { value: "q3", label: "Q3 (Current Year)" },
    { value: "90d", label: "Last 90 Days" },
    { value: "30d", label: "Last 30 Days" },
    { value: "all", label: "All Time" }
];

const ORIGIN_SCOPE_OPTIONS: { value: OriginScope; label: string }[] = [
    { value: "all", label: "Domestic & Imported" },
    { value: "domestic", label: "Domestic Only" },
    { value: "imported", label: "Imported Only" }
];

const STATUS_OPTIONS: { value: "all" | SupplierKpiStatus; label: string }[] = [
    { value: "all", label: "All Statuses" },
    { value: "Preferred", label: "Preferred (≥90)" },
    { value: "Watchlist", label: "Watchlist (80–89)" },
    { value: "At Risk", label: "At Risk (<80)" },
    { value: "Unrated", label: "Unrated" }
];

const TENDENCY_OPTIONS: { value: "all" | SupplierTendency; label: string }[] = [
    { value: "all", label: "All Tendencies" },
    { value: "Improving", label: "Improving" },
    { value: "Stable", label: "Stable" },
    { value: "Declining", label: "Declining" },
    { value: "Unrated", label: "Unrated" }
];

const SELECT_TRIGGER_CLASS = "h-8 w-full text-xs font-normal px-2.5 truncate";

export function GlobalFilterBar({
    filters,
    branches,
    supplierTypes,
    itemCategories,
    countries,
    hasActiveFilters,
    onFilterChange,
    onResetFilters
}: GlobalFilterBarProps) {
    const branchOptions = useMemo(
        () => [
            { value: "all", label: "All Branches" },
            ...branches.map((b) => ({ value: String(b.id), label: b.name }))
        ],
        [branches]
    );

    const itemCategoryOptions = useMemo(
        () => [
            { value: "all", label: "All Item Categories" },
            ...itemCategories.map((c) => ({ value: c, label: c }))
        ],
        [itemCategories]
    );

    const supplierTypeOptions = useMemo(
        () => [
            { value: "all", label: "All Supplier Types" },
            ...supplierTypes.map((st) => ({ value: st, label: st }))
        ],
        [supplierTypes]
    );

    const countryOptions = useMemo(
        () => [
            { value: "all", label: "All Countries" },
            ...countries.map((c) => ({ value: c, label: c }))
        ],
        [countries]
    );

    return (
        <div className="rounded-xl border bg-card p-3.5 shadow-2xs space-y-2.5">
            <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    <span>Filters</span>
                </div>
                {hasActiveFilters && (
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={onResetFilters}
                        className="h-6 px-2 text-[11px] font-medium text-muted-foreground hover:text-destructive gap-1"
                    >
                        <FilterX className="h-3 w-3" />
                        <span>Clear filters</span>
                    </Button>
                )}
            </div>

            {/* Row 1: Supplier Search + Period + Branch + Item Category */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                <div className="relative w-full">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                        value={filters.search}
                        onChange={(e) => onFilterChange("search", e.target.value)}
                        placeholder="Search supplier..."
                        className="h-8 w-full pl-8 text-xs"
                    />
                </div>

                <SearchableSelect
                    options={PERIOD_OPTIONS}
                    value={filters.period}
                    onValueChange={(val) => onFilterChange("period", val as ReportingPeriod)}
                    placeholder="Reporting Period"
                    className={SELECT_TRIGGER_CLASS}
                />

                <SearchableSelect
                    options={branchOptions}
                    value={filters.branchId}
                    onValueChange={(val) => onFilterChange("branchId", val)}
                    placeholder="Branch"
                    className={SELECT_TRIGGER_CLASS}
                />

                <SearchableSelect
                    options={itemCategoryOptions}
                    value={filters.itemCategory}
                    onValueChange={(val) => onFilterChange("itemCategory", val)}
                    placeholder="Item Category"
                    className={SELECT_TRIGGER_CLASS}
                />
            </div>

            {/* Row 2: Supplier Type + Origin Scope + Country + Status + Tendency */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                <SearchableSelect
                    options={supplierTypeOptions}
                    value={filters.supplierType}
                    onValueChange={(val) => onFilterChange("supplierType", val)}
                    placeholder="Supplier Type"
                    className={SELECT_TRIGGER_CLASS}
                />

                <SearchableSelect
                    options={ORIGIN_SCOPE_OPTIONS}
                    value={filters.originScope}
                    onValueChange={(val) => onFilterChange("originScope", val as OriginScope)}
                    placeholder="Origin Scope"
                    className={SELECT_TRIGGER_CLASS}
                />

                <SearchableSelect
                    options={countryOptions}
                    value={filters.country}
                    onValueChange={(val) => onFilterChange("country", val)}
                    placeholder="Country"
                    className={SELECT_TRIGGER_CLASS}
                />

                <SearchableSelect
                    options={STATUS_OPTIONS}
                    value={filters.status}
                    onValueChange={(val) => onFilterChange("status", val as "all" | SupplierKpiStatus)}
                    placeholder="Status"
                    className={SELECT_TRIGGER_CLASS}
                />

                <SearchableSelect
                    options={TENDENCY_OPTIONS}
                    value={filters.tendency}
                    onValueChange={(val) => onFilterChange("tendency", val as "all" | SupplierTendency)}
                    placeholder="Tendency"
                    className={SELECT_TRIGGER_CLASS}
                />
            </div>
        </div>
    );
}
