"use client";

import React from "react";
import { AlertCircle, ArrowLeftRight, RefreshCw } from "lucide-react";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { FilterToolbar } from "./components/FilterToolbar";
import { ItemsTable } from "./components/ItemsTable";
import { ItemWorkspaceModal } from "./components/ItemWorkspaceModal";
import { KpiCards } from "./components/KpiCards";
import { PaginationBar } from "./components/PaginationBar";
import { useRawMaterialsLandedCost } from "./hooks/useRawMaterialsLandedCost";
import { formatCompactRate } from "./utils/format";

export default function RawMaterialsLandedCostModule() {
    const state = useRawMaterialsLandedCost();

    const foreignCurrencies = (state.filterOptions?.currencies || []).filter(
        (c) => c.currencyCode.toUpperCase() !== "PHP"
    );

    return (
        <TooltipProvider delayDuration={180}>
            <div className="mx-auto flex w-full max-w-[1520px] flex-col gap-4 pb-8">
                {/* Compact workspace header with Forex Manager strip */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                            Raw Materials Landed Cost
                        </h1>
                        <p className="text-xs text-muted-foreground sm:text-sm">
                            Maintain supplier quotes per item, track the live Supplier Median, and compare against finalized PO landed cost medians.
                        </p>
                    </div>

                    {foreignCurrencies.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border bg-card px-2.5 py-1.5 text-[11px] shadow-xs">
                            <ArrowLeftRight className="h-3 w-3 text-muted-foreground" />
                            <span className="font-medium text-muted-foreground">FX (PHP):</span>
                            {foreignCurrencies.map((cur) => (
                                <span
                                    key={cur.currencyCode}
                                    className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-foreground"
                                    title={cur.currencyName}
                                >
                                    {cur.currencyCode} {cur.exchangeRate ? `₱${formatCompactRate(cur.exchangeRate)}` : "-"}
                                </span>
                            ))}
                        </div>
                    ) : null}
                </div>

                {/* Filter Options Error Banner */}
                {state.filtersError && !state.isLoadingFilters ? (
                    <div
                        role="alert"
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/5 px-4 py-2.5 text-xs text-destructive"
                    >
                        <div className="flex min-w-0 items-center gap-2">
                            <AlertCircle className="h-4 w-4 shrink-0" />
                            <span className="min-w-0 truncate font-medium">
                                Unable to load supplier and currency options: {state.filtersError}
                            </span>
                        </div>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => void state.refreshAll()}
                            className="h-7 shrink-0 border-destructive/40 px-2.5 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
                        >
                            <RefreshCw className="mr-1 h-3 w-3" />
                            Retry
                        </Button>
                    </div>
                ) : null}

                {/* KPI Summary Cards */}
                <KpiCards
                    kpis={state.kpis}
                    productTypes={state.filterOptions?.productTypes || []}
                    isLoading={state.isLoadingList}
                    underThreeFiltered={state.filters.underThreeSuppliers}
                    onClearUnderThree={state.clearUnderThreeSuppliers}
                    onToggleUnderThree={state.toggleUnderThreeSuppliers}
                />

                {/* Search & Filter Toolbar */}
                <FilterToolbar
                    searchInput={state.searchInput}
                    onSearchChange={state.setSearchInput}
                    filters={state.filters}
                    productTypes={state.filterOptions?.productTypes || []}
                    suppliers={state.filterOptions?.suppliers || []}
                    isLoadingSuppliers={state.isLoadingFilters}
                    isLoadingList={state.isLoadingList}
                    isExporting={state.isExporting}
                    hasActiveFilters={state.hasActiveFilters}
                    onProductTypeChange={state.setProductTypeFilter}
                    onSupplierChange={state.setSupplierFilter}
                    onOnlyWithQuotesChange={state.setOnlyWithQuotes}
                    onClearUnderThree={state.clearUnderThreeSuppliers}
                    onResetFilters={state.resetFilters}
                    onRefresh={() => void state.refreshAll()}
                    onExportExcel={() => void state.handleExportExcel()}
                />

                {/* Sortable Items Table */}
                <ItemsTable
                    items={state.items}
                    isLoading={state.isLoadingList}
                    error={state.listError}
                    timeZone={state.timeZone}
                    activeProductId={state.activeItem?.productId ?? null}
                    sortBy={state.filters.sortBy}
                    hasActiveFilters={state.hasActiveFilters}
                    onSortByChange={state.setSortBy}
                    onOpenQuotes={state.openItemQuotes}
                    onOpenHistory={state.openItemHistory}
                    onResetFilters={state.resetFilters}
                    onRetry={() => void state.refreshAll()}
                />

                {/* Pagination */}
                <PaginationBar
                    page={state.filters.page}
                    pageSize={state.filters.pageSize}
                    totalItems={state.totalItems}
                    itemLabel="items"
                    onPageChange={state.setPage}
                    onPageSizeChange={state.setPageSize}
                    pageSizeChoices={[10, 20, 50]}
                />

                {/* Unified Wide Centered Workspace Modal (Supplier Quotes + Audit History Tabs) */}
                <ItemWorkspaceModal
                    item={state.activeItem}
                    activeTab={state.workspaceTab}
                    timeZone={state.timeZone}
                    suppliers={state.filterOptions?.suppliers || []}
                    currencies={state.filterOptions?.currencies || []}
                    actorRoleLabel={state.filterOptions?.actorRoleLabel || "User"}
                    onRequestClose={state.requestCloseWorkspace}
                    onRequestTabChange={state.requestWorkspaceTabChange}
                    onDirtyChange={state.handleItemDirtyChange}
                    onSaved={state.handleItemSaved}
                />

                {/* Unsaved Edits Guard Dialog */}
                <AlertDialog
                    open={state.pendingDiscardAction !== null}
                    onOpenChange={(open) => {
                        if (!open) state.cancelDiscardAndSwitch();
                    }}
                >
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>Discard unsaved quote changes?</AlertDialogTitle>
                            <AlertDialogDescription>
                                You have unsaved edits for{" "}
                                {state.activeItem ? (
                                    <strong className="font-semibold text-foreground">
                                        {state.activeItem.productName}
                                    </strong>
                                ) : (
                                    "this item"
                                )}
                                . Switching tabs or closing now will discard those draft changes.
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel onClick={state.cancelDiscardAndSwitch}>
                                Keep Editing
                            </AlertDialogCancel>
                            <AlertDialogAction
                                onClick={state.confirmDiscardAndSwitch}
                                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                            >
                                Discard Changes
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
            </div>
        </TooltipProvider>
    );
}
