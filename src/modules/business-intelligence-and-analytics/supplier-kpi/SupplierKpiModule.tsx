"use client";

import React, { useState } from "react";
import { AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSupplierKpi } from "@/modules/business-intelligence-and-analytics/supplier-kpi/hooks/useSupplierKpi";
import { KpiHeader } from "@/modules/business-intelligence-and-analytics/supplier-kpi/components/KpiHeader";
import { GlobalFilterBar } from "@/modules/business-intelligence-and-analytics/supplier-kpi/components/GlobalFilterBar";
import { KpiSummaryCards } from "@/modules/business-intelligence-and-analytics/supplier-kpi/components/KpiSummaryCards";
import { PerformanceTendencyChart } from "@/modules/business-intelligence-and-analytics/supplier-kpi/components/PerformanceTendencyChart";
import { SourceOfOriginPanel } from "@/modules/business-intelligence-and-analytics/supplier-kpi/components/SourceOfOriginPanel";
import { SupplierRegistryTable } from "@/modules/business-intelligence-and-analytics/supplier-kpi/components/SupplierRegistryTable";
import { SupplierDetailDrawer } from "@/modules/business-intelligence-and-analytics/supplier-kpi/components/SupplierDetailDrawer";
import { AlertsExceptionsPanel } from "@/modules/business-intelligence-and-analytics/supplier-kpi/components/AlertsExceptionsPanel";
import {
    AlertsExceptionsSkeleton,
    ChartsRowSkeleton,
    FilterBarSkeleton,
    KpiSummaryCardsSkeleton,
    RegistryTableSkeleton
} from "@/modules/business-intelligence-and-analytics/supplier-kpi/components/SupplierKpiSkeletons";
import { DEFAULT_SUPPLIER_KPI_POLICY } from "@/modules/business-intelligence-and-analytics/supplier-kpi/types";

interface SupplierKpiModuleProps {
    apiEndpoint?: string;
}

export default function SupplierKpiModule({
    apiEndpoint = "/api/bia/supplier-kpi"
}: SupplierKpiModuleProps) {
    const {
        workspace,
        computed,
        filters,
        periodLabel,
        hasActiveFilters,
        isLoading,
        isRefreshing,
        isContentLoading,
        error,
        trendMetric,
        setTrendMetric,
        originMetric,
        setOriginMetric,
        selectedSupplier,
        selectedSupplierDetail,
        setSelectedSupplierId,
        setFilter,
        resetFilters,
        toggleCountryFilter,
        refresh,
        exportExcel,
        exportRegistryPdf,
        exportScorecardPdf
    } = useSupplierKpi(apiEndpoint);

    const [activeViewTab, setActiveViewTab] = useState<"registry" | "alerts">("registry");
    const policy = workspace?.policy || DEFAULT_SUPPLIER_KPI_POLICY;

    return (
        <div className="space-y-4 pb-8">
            {/* Header */}
            <KpiHeader
                periodLabel={periodLabel}
                dataCutoffAt={workspace?.dataCutoffAt ?? null}
                lastRefreshedAt={workspace?.lastRefreshedAt ?? null}
                leadTimeMode={filters.leadTimeMode}
                onLeadTimeModeChange={(mode) => setFilter("leadTimeMode", mode)}
                onRefresh={refresh}
                onExportExcel={exportExcel}
                onExportPdf={exportRegistryPdf}
                isLoading={isLoading}
                isRefreshing={isRefreshing}
                hasRows={computed.rows.length > 0}
            />

            {/* Error Banner */}
            {error && (
                <div className="flex items-center justify-between rounded-xl border border-destructive/50 bg-destructive/10 p-3.5 text-xs text-destructive">
                    <div className="flex items-center gap-2">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        <span>{error}</span>
                    </div>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={refresh}
                        className="h-7 text-xs border-destructive/30 hover:bg-destructive/20"
                    >
                        Retry
                    </Button>
                </div>
            )}

            {/* Global Filter Bar (skeleton on initial load; stays interactive during filter changes) */}
            {isLoading ? (
                <FilterBarSkeleton />
            ) : (
                <GlobalFilterBar
                    filters={filters}
                    branches={workspace?.branches ?? []}
                    supplierTypes={workspace?.supplierTypes ?? []}
                    itemCategories={workspace?.itemCategories ?? []}
                    countries={workspace?.countries ?? []}
                    hasActiveFilters={hasActiveFilters}
                    onFilterChange={setFilter}
                    onResetFilters={resetFilters}
                />
            )}

            {/* Executive KPI Cards */}
            {isContentLoading ? (
                <KpiSummaryCardsSkeleton />
            ) : (
                <KpiSummaryCards
                    summary={computed.summary}
                    policy={policy}
                    filters={filters}
                    leadTimeMode={filters.leadTimeMode}
                    onStatusFilterToggle={(status) => setFilter("status", status)}
                    onTendencyFilterToggle={(tendency) => setFilter("tendency", tendency)}
                />
            )}

            {/* Charts Row: Performance Tendency & Source of Origin */}
            {isContentLoading ? (
                <ChartsRowSkeleton />
            ) : (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-stretch">
                    <div className="lg:col-span-7 flex flex-col">
                        <PerformanceTendencyChart
                            data={computed.trendSeries}
                            metric={trendMetric}
                            policy={policy}
                            onMetricChange={setTrendMetric}
                        />
                    </div>
                    <div className="lg:col-span-5 flex flex-col">
                        <SourceOfOriginPanel
                            items={computed.originBreakdown}
                            metric={originMetric}
                            selectedCountry={filters.country}
                            totalSuppliers={computed.summary.totalSuppliers}
                            onMetricChange={setOriginMetric}
                            onCountryClick={toggleCountryFilter}
                        />
                    </div>
                </div>
            )}

            {/* Registry vs Alerts & Exceptions Switcher */}
            <div className="space-y-3">
                <div className="inline-flex items-center rounded-lg border bg-muted/40 p-1 text-xs">
                    <button
                        type="button"
                        onClick={() => setActiveViewTab("registry")}
                        className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors ${
                            activeViewTab === "registry"
                                ? "bg-background text-foreground shadow-2xs"
                                : "text-muted-foreground hover:text-foreground"
                        }`}
                    >
                        <span>Supplier Registry</span>
                        {isContentLoading ? (
                            <span className="inline-block h-3.5 w-6 rounded bg-muted animate-pulse" />
                        ) : (
                            <span>({computed.rows.length})</span>
                        )}
                    </button>
                    <button
                        type="button"
                        onClick={() => setActiveViewTab("alerts")}
                        className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors ${
                            activeViewTab === "alerts"
                                ? "bg-background text-foreground shadow-2xs"
                                : "text-muted-foreground hover:text-foreground"
                        }`}
                    >
                        <span>Alerts & Exceptions</span>
                        {isContentLoading ? (
                            <span className="inline-block h-3.5 w-6 rounded bg-muted animate-pulse" />
                        ) : (
                            <span>({computed.alerts.length + computed.exceptions.length})</span>
                        )}
                    </button>
                </div>

                {isContentLoading ? (
                    activeViewTab === "registry" ? (
                        <RegistryTableSkeleton />
                    ) : (
                        <AlertsExceptionsSkeleton />
                    )
                ) : activeViewTab === "registry" ? (
                    <SupplierRegistryTable
                        rows={computed.rows}
                        onSelectSupplier={setSelectedSupplierId}
                    />
                ) : (
                    <AlertsExceptionsPanel
                        alerts={computed.alerts}
                        exceptions={computed.exceptions}
                        onSelectSupplier={setSelectedSupplierId}
                    />
                )}
            </div>

            {/* Supplier Detail & Scorecard Drawer */}
            {selectedSupplier && selectedSupplierDetail && (
                <SupplierDetailDrawer
                    supplier={selectedSupplier}
                    master={selectedSupplierDetail.master}
                    poLines={selectedSupplierDetail.poLines}
                    receipts={selectedSupplierDetail.receipts}
                    quarantines={selectedSupplierDetail.quarantines}
                    memos={selectedSupplierDetail.memos}
                    exceptions={selectedSupplierDetail.exceptions}
                    onClose={() => setSelectedSupplierId(null)}
                    onExportPdf={exportScorecardPdf}
                />
            )}
        </div>
    );
}
