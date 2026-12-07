"use client";

import React from "react";
import { AnimatePresence } from "framer-motion";
import {
    ArrowLeftRight,
    BarChart3,
    Calculator,
    ClipboardCheck,
    FileSpreadsheet,
    RefreshCw,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useRawMaterialsLandedCost } from "./hooks/useRawMaterialsLandedCost";
import { KpiCards } from "./components/KpiCards";
import { RegisterTab } from "./components/RegisterTab";
import { RegisterDetailModal } from "./components/RegisterDetailModal";
import { ItemCostsTab } from "./components/ItemCostsTab";
import { ExcludedLinesDrawer } from "./components/ExcludedLinesDrawer";
import { CreateEditDraftModal } from "./components/CreateEditDraftModal";
import { SheetsTab } from "./components/SheetsTab";
import { SheetDetailModal } from "./components/SheetDetailModal";
import { ReportsTab } from "./components/ReportsTab";
import { ReasonModal } from "./components/ReasonModal";
import { TabPanelMotion } from "./components/MotionPrimitives";
import { formatRate } from "./utils/format";
import type { ModuleTabKey } from "./types";

const MODULE_TABS: Array<{
    key: ModuleTabKey;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
}> = [
    { key: "items", label: "Item Costs (Median)", icon: Calculator },
    { key: "register", label: "Landed Cost Register", icon: FileSpreadsheet },
    { key: "sheets", label: "Reference Cost Sheets", icon: ClipboardCheck },
    { key: "reports", label: "Reports & Analytics", icon: BarChart3 },
];

export default function RawMaterialsLandedCostModule() {
    const state = useRawMaterialsLandedCost();

    const foreignCurrencies = (state.filters?.currencies || []).filter(
        (c) => c.currencyCode.toUpperCase() !== "PHP"
    );
    const pendingSheetCount = state.itemData?.kpis.pendingSheetCount ?? 0;

    return (
        <div className="mx-auto flex w-full max-w-[1520px] flex-col gap-5 pb-8">
            {/* Hero Banner */}
            <section className="relative overflow-hidden rounded-2xl border-b-4 border-blue-500 bg-[#142c50] bg-linear-to-r from-[#0f2444] via-[#15315b] to-[#1b3d70] px-6 py-6 text-white shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="max-w-2xl">
                        <p className="text-xs font-semibold uppercase tracking-wider text-blue-200">
                            Financials &amp; Costing
                        </p>
                        <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">
                            Raw Materials Landed Cost
                        </h1>
                        <p className="mt-1.5 text-sm text-blue-100/90">
                            Median landed costing, finalized purchase-order register, and charge breakdowns for Raw Materials and Packaging Items.
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={state.refreshCurrent}
                            className="border-white/25 bg-white/10 text-white hover:bg-white/20 hover:text-white"
                        >
                            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                            Refresh
                        </Button>
                    </div>
                </div>

                {/* Exchange Rates Strip (Forex Manager DB rates + optional on-demand live refresh) */}
                {foreignCurrencies.length > 0 ? (
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/15 pt-3.5">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="inline-flex items-center gap-1.5 font-medium text-blue-200">
                                <ArrowLeftRight className="h-3.5 w-3.5" />
                                {state.liveForex ? "Live Exchange Rates (PHP):" : "Forex Manager Rates (PHP):"}
                            </span>
                            {foreignCurrencies.map((cur) => {
                                const code = cur.currencyCode.toUpperCase();
                                const liveVal = state.liveForex?.ratesToBase?.[code];
                                const displayRate =
                                    typeof liveVal === "number" && liveVal > 0
                                        ? `₱${formatRate(liveVal)}`
                                        : cur.exchangeRate
                                          ? `₱${formatRate(cur.exchangeRate)}`
                                          : "-";
                                return (
                                    <span
                                        key={code}
                                        className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/10 px-2 py-0.5 font-mono text-[11px] tabular-nums"
                                        title={cur.currencyName}
                                    >
                                        <span className="font-semibold text-white">{code}</span>
                                        <span className="text-blue-100">{displayRate}</span>
                                    </span>
                                );
                            })}
                            {state.liveForex?.date ? (
                                <span className="text-[11px] text-blue-200/80">
                                    Live as of {state.liveForex.date}
                                </span>
                            ) : state.forexError ? (
                                <span className="text-[11px] text-amber-200" title={state.forexError}>
                                    Live feed unavailable (-)
                                </span>
                            ) : (
                                <span className="text-[11px] text-blue-200/80">
                                    Configured in Forex Manager
                                </span>
                            )}
                        </div>
                        <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={state.forexLoading}
                            onClick={state.refreshLiveForex}
                            className="h-7 px-2.5 text-xs text-blue-100 hover:bg-white/15 hover:text-white"
                        >
                            <RefreshCw
                                className={`mr-1.5 h-3 w-3 ${state.forexLoading ? "animate-spin" : ""}`}
                            />
                            Check Live Rates
                        </Button>
                    </div>
                ) : null}
            </section>

            {/* KPI Strip */}
            <KpiCards
                kpis={state.itemData?.kpis ?? null}
                driftThresholdPct={state.driftThresholdPct}
                loading={state.itemLoading}
            />

            {/* Segmented Tab Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border bg-muted/50 p-1">
                    {MODULE_TABS.map((tab) => {
                        const Icon = tab.icon;
                        const isActive = state.activeTab === tab.key;
                        return (
                            <Button
                                key={tab.key}
                                type="button"
                                size="sm"
                                variant={isActive ? "default" : "ghost"}
                                onClick={() => state.setActiveTab(tab.key)}
                                className={`h-9 gap-1.5 rounded-lg px-3.5 text-xs font-medium ${
                                    isActive ? "shadow-xs" : "text-muted-foreground hover:text-foreground"
                                }`}
                            >
                                <Icon className="h-4 w-4" />
                                {tab.label}
                                {tab.key === "sheets" && pendingSheetCount > 0 ? (
                                    <Badge
                                        variant="secondary"
                                        className="ml-1 h-5 rounded-full px-1.5 font-mono text-[10px] tabular-nums"
                                    >
                                        {pendingSheetCount}
                                    </Badge>
                                ) : null}
                            </Button>
                        );
                    })}
                </div>
            </div>

            {/* Active Tab Content */}
            <AnimatePresence mode="wait">
                {state.activeTab === "items" ? (
                    <TabPanelMotion tabKey="tab-items">
                        <ItemCostsTab
                            items={state.itemData?.items ?? []}
                            totalItems={state.itemData?.totalItems ?? 0}
                            page={state.itemPage}
                            pageSize={state.itemPageSize}
                            loading={state.itemLoading}
                            filters={state.filters}
                            excluded={state.itemData?.excluded ?? null}
                            windowValue={state.itemWindow}
                            dateFrom={state.itemDateFrom}
                            dateTo={state.itemDateTo}
                            productTypeId={state.itemProductType}
                            query={state.itemQuery}
                            driftThresholdPct={state.driftThresholdPct}
                            onlyWithPrices={state.onlyWithPrices}
                            selectedProductIds={state.selectedProductIds}
                            timeZone={state.timeZone}
                            trendByProduct={state.trendByProduct}
                            onWindowChange={state.setItemWindow}
                            onDateFromChange={state.setItemDateFrom}
                            onDateToChange={state.setItemDateTo}
                            onProductTypeChange={state.setItemProductType}
                            onQueryChange={state.setItemQuery}
                            onDriftThresholdChange={state.setDriftThresholdPct}
                            onOnlyWithPricesChange={state.setOnlyWithPrices}
                            onToggleSelect={state.toggleSelectProduct}
                            onToggleSelectAllOnPage={state.toggleSelectAllOnPage}
                            onPageChange={state.setItemPage}
                            onPageSizeChange={state.setItemPageSize}
                            onLoadTrend={state.loadTrendForProduct}
                            onOpenExcluded={() => state.setExcludedOpen(true)}
                            onRequestExclude={state.requestExcludeLine}
                            onOpenCreateDraft={state.openCreateDraftFromSelection}
                            onExportExcel={() => void state.exportItemsExcel()}
                        />
                    </TabPanelMotion>
                ) : null}

                {state.activeTab === "register" ? (
                    <TabPanelMotion tabKey="tab-register">
                        <RegisterTab
                            rows={state.regRows}
                            total={state.regTotal}
                            page={state.regPage}
                            pageSize={state.regPageSize}
                            loading={state.regLoading}
                            filters={state.filters}
                            liveForex={state.liveForex}
                            query={state.regQuery}
                            supplierId={state.regSupplierId}
                            branchId={state.regBranchId}
                            poCurrencyCode={state.regCurrency}
                            dateFrom={state.regDateFrom}
                            dateTo={state.regDateTo}
                            timeZone={state.timeZone}
                            onQueryChange={state.setRegQuery}
                            onSupplierChange={state.setRegSupplierId}
                            onBranchChange={state.setRegBranchId}
                            onCurrencyChange={state.setRegCurrency}
                            onDateFromChange={state.setRegDateFrom}
                            onDateToChange={state.setRegDateTo}
                            onResetFilters={state.resetRegisterFilters}
                            onPageChange={state.setRegPage}
                            onPageSizeChange={state.setRegPageSize}
                            onOpenDetail={(id) => void state.openRegisterDetail(id)}
                            onExportExcel={() => void state.exportRegisterExcel()}
                        />
                    </TabPanelMotion>
                ) : null}

                {state.activeTab === "sheets" ? (
                    <TabPanelMotion tabKey="tab-sheets">
                        <SheetsTab
                            rows={state.sheetRows}
                            total={state.sheetTotal}
                            page={state.sheetPage}
                            pageSize={state.sheetPageSize}
                            loading={state.sheetLoading}
                            statusFilter={state.sheetStatusFilter}
                            query={state.sheetQuery}
                            timeZone={state.timeZone}
                            onStatusChange={state.setSheetStatusFilter}
                            onQueryChange={state.setSheetQuery}
                            onPageChange={state.setSheetPage}
                            onPageSizeChange={state.setSheetPageSize}
                            onOpenDetail={(id) => void state.openSheetDetail(id)}
                            onExportExcel={() => void state.exportSheetsExcel()}
                        />
                    </TabPanelMotion>
                ) : null}

                {state.activeTab === "reports" ? (
                    <TabPanelMotion tabKey="tab-reports">
                        <ReportsTab
                            data={state.reportData}
                            loading={state.reportLoading}
                            filters={state.filters}
                            liveForex={state.liveForex}
                            windowValue={state.reportWindow}
                            dateFrom={state.reportDateFrom}
                            dateTo={state.reportDateTo}
                            supplierId={state.reportSupplierId}
                            branchId={state.reportBranchId}
                            poCurrencyCode={state.reportCurrency}
                            onWindowChange={state.setReportWindow}
                            onDateFromChange={state.setReportDateFrom}
                            onDateToChange={state.setReportDateTo}
                            onSupplierChange={state.setReportSupplierId}
                            onBranchChange={state.setReportBranchId}
                            onCurrencyChange={state.setReportCurrency}
                            onExportComponentsExcel={() => void state.exportComponentsExcel()}
                        />
                    </TabPanelMotion>
                ) : null}
            </AnimatePresence>

            {/* Modals */}
            <RegisterDetailModal
                detail={state.regDetail}
                open={state.regDetailOpen}
                timeZone={state.timeZone}
                configuredCurrencies={state.filters?.currencies || []}
                liveForex={state.liveForex}
                onClose={() => state.setRegDetailOpen(false)}
                onRequestExclude={state.requestExcludeLine}
                onRequestRestore={state.requestRestoreLine}
            />

            <ExcludedLinesDrawer
                open={state.excludedOpen}
                excluded={state.itemData?.excluded ?? null}
                timeZone={state.timeZone}
                onClose={() => state.setExcludedOpen(false)}
                onRequestRestore={state.requestRestoreLine}
            />

            <CreateEditDraftModal
                mode={state.draftModalMode}
                timeZone={state.timeZone}
                onClose={() => state.setDraftModalMode(null)}
                onSaved={(detail) => void state.handleDraftSaved(detail)}
            />

            <SheetDetailModal
                detail={state.sheetDetail}
                open={state.sheetDetailOpen}
                timeZone={state.timeZone}
                actionBusy={state.actionSubmitting}
                onClose={() => state.setSheetDetailOpen(false)}
                onReloadDetail={state.reloadSheetDetail}
                onEditDraft={state.openEditDraft}
                onRequestTransition={state.requestSheetTransition}
                onReviseRejected={state.openReviseRejected}
                onExportExcel={(detail) => void state.exportSheetDetailExcel(detail)}
            />

            <ReasonModal
                open={state.reasonConfig !== null}
                config={state.reasonConfig}
                submitting={state.actionSubmitting}
                onClose={state.closeReasonModal}
                onConfirm={state.confirmPendingAction}
            />
        </div>
    );
}
