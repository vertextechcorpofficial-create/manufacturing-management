"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useTimeZone } from "@/providers/TimeZoneProvider";
import { formatInZone, isValidTimeZone, nowUtcSql } from "@/lib/datetime";
import {
    excludeAllocationApi,
    fetchComponentAnalysis,
    fetchFilterOptions,
    fetchItemMedians,
    fetchItemTrend,
    fetchLiveForex,
    fetchRegister,
    fetchRegisterDetail,
    fetchSheetDetail,
    fetchSheets,
    restoreExclusionApi,
    transitionSheetApi,
} from "../services/api";
import { downloadCsv, formatWindowLabel } from "../utils/format";
import type { DraftModalMode } from "../components/CreateEditDraftModal";
import type { ReasonModalConfig } from "../components/ReasonModal";
import type {
    ComponentAnalysisPayload,
    FilterOptionsPayload,
    ItemMediansPayload,
    ItemTrendPoint,
    LiveForexPayload,
    ModuleTabKey,
    RegisterDetailPayload,
    RegisterRow,
    RegisterSampleLine,
    SheetAction,
    SheetDetailPayload,
    SheetSummaryRow,
} from "../types";

/**
 * Converts a local calendar date (`YYYY-MM-DD`) + wall clock (`00:00:00` or `23:59:59`)
 * in the configured General Settings timezone into a UTC SQL string (`YYYY-MM-DD HH:mm:ss`).
 */
function calendarDateToUtcSql(
    dateStr: string,
    wallTime: "00:00:00" | "23:59:59",
    timeZone: string | null
): string | undefined {
    const trimmed = dateStr.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return undefined;
    if (!isValidTimeZone(timeZone)) return `${trimmed} ${wallTime}`;

    const [y, m, d] = trimmed.split("-").map(Number);
    const [hh, mm, ss] = wallTime.split(":").map(Number);
    const targetUtcApprox = Date.UTC(y, m - 1, d, hh, mm, ss);

    // Find the offset of `timeZone` at that instant via `formatInZone`
    const zonedAtApprox = formatInZone(new Date(targetUtcApprox), timeZone);
    if (!zonedAtApprox || zonedAtApprox === "-") return `${trimmed} ${wallTime}`;
    const [zDate, zTime] = zonedAtApprox.split(" ");
    const [zy, zm, zd] = zDate.split("-").map(Number);
    const [zhh, zmm, zss] = zTime.split(":").map(Number);
    const zonedMs = Date.UTC(zy, zm - 1, zd, zhh, zmm, zss);
    const offsetMs = zonedMs - targetUtcApprox;
    const exactUtcMs = targetUtcApprox - offsetMs;
    return nowUtcSql(new Date(exactUtcMs)) || undefined;
}

type PendingAction =
    | { kind: "exclude"; line: RegisterSampleLine }
    | { kind: "restore"; line: RegisterSampleLine }
    | { kind: "transition"; action: SheetAction; detail: SheetDetailPayload };

export function useRawMaterialsLandedCost() {
    const { timeZone } = useTimeZone();
    const [activeTab, setActiveTab] = useState<ModuleTabKey>("items");
    const [filters, setFilters] = useState<FilterOptionsPayload | null>(null);
    const [liveForex, setLiveForex] = useState<LiveForexPayload | null>(null);
    const [forexLoading, setForexLoading] = useState(false);
    const [forexError, setForexError] = useState<string | null>(null);

    // Register state
    const [regRows, setRegRows] = useState<RegisterRow[]>([]);
    const [regTotal, setRegTotal] = useState(0);
    const [regPage, setRegPage] = useState(1);
    const [regPageSize, setRegPageSize] = useState(20);
    const [regLoading, setRegLoading] = useState(false);
    const [regQuery, setRegQuery] = useState("");
    const [regSupplierId, setRegSupplierId] = useState("");
    const [regBranchId, setRegBranchId] = useState("");
    const [regCurrency, setRegCurrency] = useState("");
    const [regDateFrom, setRegDateFrom] = useState("");
    const [regDateTo, setRegDateTo] = useState("");
    const [regDetail, setRegDetail] = useState<RegisterDetailPayload | null>(null);
    const [regDetailOpen, setRegDetailOpen] = useState(false);

    // Item Costs (Median) state
    const [itemData, setItemData] = useState<ItemMediansPayload | null>(null);
    const [itemLoading, setItemLoading] = useState(false);
    const [itemPage, setItemPage] = useState(1);
    const [itemPageSize, setItemPageSize] = useState(25);
    const [itemWindow, setItemWindow] = useState("12");
    const [itemProductType, setItemProductType] = useState("");
    const [itemQuery, setItemQuery] = useState("");
    const [driftThresholdPct, setDriftThresholdPct] = useState(10);
    const [onlyWithPrices, setOnlyWithPrices] = useState(false);
    const [selectedProductIds, setSelectedProductIds] = useState<number[]>([]);
    const [excludedOpen, setExcludedOpen] = useState(false);
    const [trendByProduct, setTrendByProduct] = useState<
        Record<number, { loading: boolean; points: ItemTrendPoint[] }>
    >({});

    // Reference Cost Sheets state
    const [sheetRows, setSheetRows] = useState<SheetSummaryRow[]>([]);
    const [sheetTotal, setSheetTotal] = useState(0);
    const [sheetPage, setSheetPage] = useState(1);
    const [sheetPageSize, setSheetPageSize] = useState(20);
    const [sheetLoading, setSheetLoading] = useState(false);
    const [sheetStatusFilter, setSheetStatusFilter] = useState("");
    const [sheetQuery, setSheetQuery] = useState("");
    const [sheetDetail, setSheetDetail] = useState<SheetDetailPayload | null>(null);
    const [sheetDetailOpen, setSheetDetailOpen] = useState(false);

    // Reports state
    const [reportData, setReportData] = useState<ComponentAnalysisPayload | null>(null);
    const [reportLoading, setReportLoading] = useState(false);
    const [reportWindow, setReportWindow] = useState("12");
    const [reportSupplierId, setReportSupplierId] = useState("");
    const [reportBranchId, setReportBranchId] = useState("");
    const [reportCurrency, setReportCurrency] = useState("");

    // Draft & Reason modal state
    const [draftModalMode, setDraftModalMode] = useState<DraftModalMode | null>(null);
    const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
    const [reasonConfig, setReasonConfig] = useState<ReasonModalConfig | null>(null);
    const [actionSubmitting, setActionSubmitting] = useState(false);

    const loadFilters = useCallback(async () => {
        try {
            const data = await fetchFilterOptions();
            setFilters(data);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to load filter options.");
        }
    }, []);

    const loadLiveForex = useCallback(async (force = false) => {
        setForexLoading(true);
        setForexError(null);
        try {
            const data = await fetchLiveForex("PHP", force);
            setLiveForex(data);
            if (force) {
                toast.success(`Live exchange rates updated (as of ${data.date}).`);
            }
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Live exchange rates unavailable.";
            setForexError(msg);
            if (force) toast.error(msg);
        } finally {
            setForexLoading(false);
        }
    }, []);

    const loadRegister = useCallback(async () => {
        setRegLoading(true);
        try {
            const data = await fetchRegister({
                q: regQuery.trim() || undefined,
                supplierId: regSupplierId || undefined,
                branchId: regBranchId || undefined,
                poCurrencyCode: regCurrency || undefined,
                dateFromUtc: regDateFrom ? calendarDateToUtcSql(regDateFrom, "00:00:00", timeZone) : undefined,
                dateToUtc: regDateTo ? calendarDateToUtcSql(regDateTo, "23:59:59", timeZone) : undefined,
                page: regPage,
                pageSize: regPageSize,
            });
            setRegRows(data.rows);
            setRegTotal(data.total);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to load landed cost register.");
        } finally {
            setRegLoading(false);
        }
    }, [regBranchId, regCurrency, regDateFrom, regDateTo, regPage, regPageSize, regQuery, regSupplierId, timeZone]);

    const loadItemMedians = useCallback(async () => {
        setItemLoading(true);
        try {
            const months = itemWindow === "all" ? null : Number(itemWindow);
            const data = await fetchItemMedians({
                windowMonths: months,
                productTypeId: itemProductType || undefined,
                q: itemQuery.trim() || undefined,
                driftThresholdPct,
                onlyWithPrices,
                page: itemPage,
                pageSize: itemPageSize,
            });
            setItemData(data);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to load item median landed costs.");
        } finally {
            setItemLoading(false);
        }
    }, [driftThresholdPct, itemPage, itemPageSize, itemProductType, itemQuery, itemWindow, onlyWithPrices]);

    const loadSheets = useCallback(async () => {
        setSheetLoading(true);
        try {
            const data = await fetchSheets({
                status: sheetStatusFilter || undefined,
                q: sheetQuery.trim() || undefined,
                page: sheetPage,
                pageSize: sheetPageSize,
            });
            setSheetRows(data.rows);
            setSheetTotal(data.total);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to load reference cost sheets.");
        } finally {
            setSheetLoading(false);
        }
    }, [sheetPage, sheetPageSize, sheetQuery, sheetStatusFilter]);

    const loadReports = useCallback(async () => {
        setReportLoading(true);
        try {
            const months = reportWindow === "all" ? null : Number(reportWindow);
            const data = await fetchComponentAnalysis({
                windowMonths: months,
                supplierId: reportSupplierId || undefined,
                branchId: reportBranchId || undefined,
                poCurrencyCode: reportCurrency || undefined,
            });
            setReportData(data);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to load cost component analysis.");
        } finally {
            setReportLoading(false);
        }
    }, [reportBranchId, reportCurrency, reportSupplierId, reportWindow]);

    useEffect(() => {
        void loadFilters();
    }, [loadFilters]);

    // Always load item medians once on mount so KPIs are populated immediately
    useEffect(() => {
        void loadItemMedians();
    }, [loadItemMedians]);

    useEffect(() => {
        if (activeTab === "register") void loadRegister();
    }, [activeTab, loadRegister]);

    useEffect(() => {
        if (activeTab === "sheets") void loadSheets();
    }, [activeTab, loadSheets]);

    useEffect(() => {
        if (activeTab === "reports") void loadReports();
    }, [activeTab, loadReports]);

    const openRegisterDetail = useCallback(async (computationId: number) => {
        const toastId = toast.loading("Loading cost sheet details...");
        try {
            const data = await fetchRegisterDetail(computationId);
            toast.dismiss(toastId);
            setRegDetail(data);
            setRegDetailOpen(true);
        } catch (err) {
            toast.dismiss(toastId);
            toast.error(err instanceof Error ? err.message : "Failed to load cost sheet details.");
        }
    }, []);

    const openSheetDetail = useCallback(async (snapshotId: number) => {
        const toastId = toast.loading("Loading reference cost sheet...");
        try {
            const data = await fetchSheetDetail(snapshotId);
            toast.dismiss(toastId);
            setSheetDetail(data);
            setSheetDetailOpen(true);
        } catch (err) {
            toast.dismiss(toastId);
            toast.error(err instanceof Error ? err.message : "Failed to load reference cost sheet.");
        }
    }, []);

    const reloadSheetDetail = useCallback(async (snapshotId: number) => {
        const data = await fetchSheetDetail(snapshotId);
        setSheetDetail(data);
    }, []);

    const loadTrendForProduct = useCallback(async (productId: number) => {
        setTrendByProduct((prev) => ({
            ...prev,
            [productId]: { loading: true, points: prev[productId]?.points || [] },
        }));
        try {
            const points = await fetchItemTrend(productId);
            setTrendByProduct((prev) => ({ ...prev, [productId]: { loading: false, points } }));
        } catch (err) {
            setTrendByProduct((prev) => ({ ...prev, [productId]: { loading: false, points: [] } }));
            toast.error(err instanceof Error ? err.message : "Failed to load historical trend.");
        }
    }, []);

    const toggleSelectProduct = useCallback((productId: number) => {
        setSelectedProductIds((prev) =>
            prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId]
        );
    }, []);

    const toggleSelectAllOnPage = useCallback(
        (checked: boolean) => {
            const pageIds = (itemData?.items || []).map((i) => i.productId);
            setSelectedProductIds((prev) => {
                if (checked) return Array.from(new Set([...prev, ...pageIds]));
                return prev.filter((id) => !pageIds.includes(id));
            });
        },
        [itemData]
    );

    const openCreateDraftFromSelection = useCallback(() => {
        if (selectedProductIds.length === 0) {
            toast.error("Select at least one Raw Material or Packaging item first.");
            return;
        }
        // Check visible items for zero-price selection immediately before hitting server
        const loadedMap = new Map((itemData?.items || []).map((i) => [i.productId, i]));
        const zeroPriceNames = selectedProductIds
            .map((id) => loadedMap.get(id))
            .filter((row): row is NonNullable<typeof row> => Boolean(row && row.sampleCount === 0))
            .map((row) => row.productName);
        if (zeroPriceNames.length > 0) {
            toast.error(
                `Cannot create cost sheet: ${zeroPriceNames.slice(0, 3).join(", ")} ${zeroPriceNames.length === 1 ? "has" : "have"} no eligible finalized prices in this window.`
            );
            return;
        }
        setDraftModalMode({
            kind: "create",
            initialWindowMonths: itemWindow === "all" ? null : Number(itemWindow),
            productIds: selectedProductIds,
        });
    }, [itemData, itemWindow, selectedProductIds]);

    const openEditDraft = useCallback((detail: SheetDetailPayload) => {
        setSheetDetailOpen(false);
        setDraftModalMode({
            kind: "edit",
            snapshotId: detail.sheet.id,
            sheetNo: detail.sheet.sheetNo,
            expectedRevision: detail.sheet.currentRevision,
            initialRemarks: detail.sheet.remarks,
            initialWindowMonths: detail.sheet.windowMonths,
            productIds: detail.items.map((i) => i.productId),
        });
    }, []);

    const openReviseRejected = useCallback((detail: SheetDetailPayload) => {
        setSheetDetailOpen(false);
        setDraftModalMode({
            kind: "create",
            initialWindowMonths: detail.sheet.windowMonths,
            productIds: detail.items.map((i) => i.productId),
            revisedFromSnapshotId: detail.sheet.id,
        });
    }, []);

    const requestExcludeLine = useCallback((line: RegisterSampleLine) => {
        setPendingAction({ kind: "exclude", line });
        setReasonConfig({
            title: `Exclude price line (${line.productCode})`,
            description: `${line.productName} on ${line.purchaseOrderNo} (${line.landedCostNo}).`,
            notice: "Exclusions affect future median calculations only. Already saved cost sheets and register totals are never modified.",
            confirmLabel: "Exclude Line",
            destructive: true,
            requireReason: true,
            reasonLabel: "Exclusion Reason",
            reasonPlaceholder: "Explain why this finalized price should be excluded from future medians...",
        });
    }, []);

    const requestRestoreLine = useCallback((line: RegisterSampleLine) => {
        setPendingAction({ kind: "restore", line });
        setReasonConfig({
            title: `Restore price line (${line.productCode})`,
            description: `${line.productName} on ${line.purchaseOrderNo} (${line.landedCostNo}).`,
            notice: "Restoring makes this finalized price eligible for future median calculations again.",
            confirmLabel: "Restore Line",
            destructive: false,
            requireReason: true,
            reasonLabel: "Restore Reason",
            reasonPlaceholder: "Explain why this price line is being restored...",
        });
    }, []);

    const requestSheetTransition = useCallback((action: SheetAction, detail: SheetDetailPayload) => {
        const s = detail.sheet;
        const map: Record<SheetAction, ReasonModalConfig> = {
            submit: {
                title: `Submit ${s.sheetNo} for Review`,
                description: `Move ${s.sheetNo} (${s.itemCount} items, ${formatWindowLabel(s.windowMonths)}) from Draft to For Review.`,
                confirmLabel: "Submit for Review",
                requireReason: false,
            },
            forward: {
                title: `Forward ${s.sheetNo} for Approval`,
                description: `Move ${s.sheetNo} from For Review to For Approval.`,
                confirmLabel: "Forward for Approval",
                requireReason: false,
            },
            return: {
                title: `Return ${s.sheetNo} for Revision`,
                description: `Return ${s.sheetNo} back to Draft so items, window, or documents can be edited.`,
                confirmLabel: "Return to Draft",
                requireReason: true,
                reasonLabel: "Revision Note",
                reasonPlaceholder: "Describe what needs to be revised...",
            },
            approve: {
                title: `Approve ${s.sheetNo}`,
                description: `Approve ${s.sheetNo} so it is ready to be activated as active reference costs.`,
                notice:
                    detail.newerFinalizedCount > 0
                        ? `Note: ${detail.newerFinalizedCount} newer PO price line(s) finalized since this sheet was captured. Approval locks this sheet as prepared without recomputing.`
                        : undefined,
                confirmLabel: "Approve Sheet",
                requireReason: false,
            },
            reject: {
                title: `Reject ${s.sheetNo}`,
                description: `Mark ${s.sheetNo} as Rejected. You can create a linked revised Draft afterwards.`,
                confirmLabel: "Reject Sheet",
                destructive: true,
                requireReason: true,
                reasonLabel: "Rejection Reason",
                reasonPlaceholder: "Explain why this cost sheet is rejected...",
            },
            post: {
                title: `Activate Cost Sheet — ${s.sheetNo}`,
                description: `Move ${s.sheetNo} from Approved to Posted and make its median costs the active costs for these items.`,
                notice: "Updates active median landed costs only — does not change inventory quantities or post accounting journal entries.",
                confirmLabel: "Activate Costs (Post)",
                requireReason: false,
            },
            finalize: {
                title: `Finalize & Lock ${s.sheetNo}`,
                description: `Move ${s.sheetNo} from Posted to Finalized. This permanently locks the cost sheet.`,
                notice: "Permanent lock: once Finalized, this sheet cannot be edited, unlocked, or reversed.",
                confirmLabel: "Finalize & Lock",
                requireReason: false,
            },
            reverse: {
                title: `Reverse ${s.sheetNo}`,
                description: `Cancel ${s.sheetNo}'s active costs. Active item costs will automatically return to the prior Posted or Finalized sheet.`,
                confirmLabel: "Confirm Reversal",
                destructive: true,
                requireReason: true,
                reasonLabel: "Reversal Reason",
                reasonPlaceholder: "Explain why this cost sheet is being reversed...",
                showReplacementOption: true,
            },
            cancel: {
                title: `Cancel ${s.sheetNo}`,
                description: `Mark ${s.sheetNo} as Cancelled. The record stays preserved in history and cannot be edited afterwards.`,
                confirmLabel: "Confirm Cancellation",
                destructive: true,
                requireReason: true,
                reasonLabel: "Cancellation Reason",
                reasonPlaceholder: "Explain why this sheet is being cancelled...",
            },
        };
        setPendingAction({ kind: "transition", action, detail });
        setReasonConfig(map[action]);
    }, []);

    const confirmPendingAction = useCallback(
        async (payload: { reason: string; createReplacementDraft: boolean }) => {
            if (!pendingAction) return;
            setActionSubmitting(true);
            try {
                if (pendingAction.kind === "exclude") {
                    await excludeAllocationApi(pendingAction.line.allocationId, payload.reason);
                    toast.success("Price line excluded from future medians.");
                    await loadItemMedians();
                    if (regDetailOpen && regDetail) {
                        const refreshed = await fetchRegisterDetail(regDetail.header.computationId);
                        setRegDetail(refreshed);
                    }
                    if (activeTab === "register") await loadRegister();
                } else if (pendingAction.kind === "restore") {
                    if (!pendingAction.line.exclusionId) {
                        toast.error("Missing exclusion record ID.");
                        return;
                    }
                    await restoreExclusionApi(pendingAction.line.exclusionId, payload.reason);
                    toast.success("Price line restored for future medians.");
                    await loadItemMedians();
                    if (regDetailOpen && regDetail) {
                        const refreshed = await fetchRegisterDetail(regDetail.header.computationId);
                        setRegDetail(refreshed);
                    }
                    if (activeTab === "register") await loadRegister();
                } else if (pendingAction.kind === "transition") {
                    const { action, detail } = pendingAction;
                    const res = await transitionSheetApi({
                        snapshotId: detail.sheet.id,
                        action,
                        note: payload.reason || null,
                    });
                    if (res.warning) toast.warning(res.warning);
                    toast.success(`${res.data.sheet.sheetNo} moved to ${res.data.sheet.status}.`);
                    setSheetDetail(res.data);
                    await Promise.all([loadSheets(), loadItemMedians()]);

                    if (action === "reverse" && payload.createReplacementDraft) {
                        setSheetDetailOpen(false);
                        setDraftModalMode({
                            kind: "create",
                            initialWindowMonths: detail.sheet.windowMonths,
                            productIds: detail.items.map((i) => i.productId),
                            reversesSnapshotId: detail.sheet.id,
                        });
                    }
                }
                setPendingAction(null);
                setReasonConfig(null);
            } catch (err) {
                toast.error(err instanceof Error ? err.message : "Action failed.");
            } finally {
                setActionSubmitting(false);
            }
        },
        [activeTab, loadItemMedians, loadRegister, loadSheets, pendingAction, regDetail, regDetailOpen]
    );

    const handleDraftSaved = useCallback(
        async (detail: SheetDetailPayload) => {
            setSelectedProductIds([]);
            setSheetDetail(detail);
            setSheetDetailOpen(true);
            setActiveTab("sheets");
            await Promise.all([loadSheets(), loadItemMedians()]);
        },
        [loadItemMedians, loadSheets]
    );

    // Type-aware CSV exports (numeric columns stay numeric; text columns are formula-escaped)
    const exportRegisterCsv = useCallback(async () => {
        try {
            const data = await fetchRegister({
                q: regQuery.trim() || undefined,
                supplierId: regSupplierId || undefined,
                branchId: regBranchId || undefined,
                poCurrencyCode: regCurrency || undefined,
                dateFromUtc: regDateFrom ? calendarDateToUtcSql(regDateFrom, "00:00:00", timeZone) : undefined,
                dateToUtc: regDateTo ? calendarDateToUtcSql(regDateTo, "23:59:59", timeZone) : undefined,
                page: 1,
                pageSize: 100,
            });
            downloadCsv(
                "raw-materials-landed-cost-register.csv",
                [
                    { header: "Landed Cost No.", value: (r) => r.landedCostNo },
                    { header: "PO No.", value: (r) => r.purchaseOrderNo },
                    { header: "Supplier", value: (r) => r.supplierName },
                    { header: "Branch / Warehouse", value: (r) => r.branchName },
                    { header: "PO Currency", value: (r) => r.poCurrencyCode },
                    { header: "PO Exchange Rate (to PHP)", numeric: true, value: (r) => r.poExchangeRate ?? "" },
                    { header: "Materials & Packaging Purchase (PHP)", numeric: true, value: (r) => r.rmPkgPurchaseValue },
                    { header: "Materials & Packaging Added Cost (PHP)", numeric: true, value: (r) => r.rmPkgAdditionalCost },
                    { header: "Added Cost %", numeric: true, value: (r) => r.addedCostPct ?? "" },
                    { header: "Materials & Packaging Landed Total (PHP)", numeric: true, value: (r) => r.rmPkgLandedTotal },
                    { header: "Full PO Purchase (PHP)", numeric: true, value: (r) => r.poTotalShipmentValue },
                    { header: "Full PO Charges (PHP)", numeric: true, value: (r) => r.poTotalLandedFee },
                    { header: "Finished Goods Lines on PO", numeric: true, value: (r) => r.fgLineCount },
                    { header: "Excluded Material/Packaging Lines", numeric: true, value: (r) => r.excludedLineCount },
                    { header: "Finalized Date", value: (r) => formatInZone(r.finalizedAtUtc, timeZone) },
                ],
                data.rows
            );
            toast.success(`Exported ${data.rows.length} register rows.`);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to export register CSV.");
        }
    }, [regBranchId, regCurrency, regDateFrom, regDateTo, regQuery, regSupplierId, timeZone]);

    const exportItemsCsv = useCallback(async () => {
        try {
            const months = itemWindow === "all" ? null : Number(itemWindow);
            const data = await fetchItemMedians({
                windowMonths: months,
                productTypeId: itemProductType || undefined,
                q: itemQuery.trim() || undefined,
                driftThresholdPct,
                onlyWithPrices,
                page: 1,
                pageSize: 100,
            });
            downloadCsv(
                "raw-materials-median-landed-costs.csv",
                [
                    { header: "Item Code", value: (r) => r.productCode },
                    { header: "Item Name", value: (r) => r.productName },
                    { header: "Product Type", value: (r) => r.productTypeName },
                    { header: "UOM", value: (r) => r.uom },
                    { header: "Eligible Prices", numeric: true, value: (r) => r.sampleCount },
                    { header: "Total Eligible Qty", numeric: true, value: (r) => r.totalQuantity ?? "" },
                    { header: "Lowest Landed (PHP)", numeric: true, value: (r) => r.minLandedUnitCost ?? "" },
                    { header: "Highest Landed (PHP)", numeric: true, value: (r) => r.maxLandedUnitCost ?? "" },
                    { header: "Spread %", numeric: true, value: (r) => r.spreadPct ?? "" },
                    { header: "Latest Landed (PHP)", numeric: true, value: (r) => r.latestLandedUnitCost ?? "" },
                    { header: "Median Landed Cost (PHP)", numeric: true, value: (r) => r.medianLandedUnitCost ?? "" },
                    { header: "Median Purchase Cost (PHP)", numeric: true, value: (r) => r.medianPurchaseUnitCost ?? "" },
                    { header: "Weighted Avg Landed (PHP)", numeric: true, value: (r) => r.weightedAvgLandedUnitCost ?? "" },
                    { header: "Active Reference Cost (PHP)", numeric: true, value: (r) => r.referenceLandedUnitCost ?? "" },
                    { header: "Change vs Reference %", numeric: true, value: (r) => r.changeVsReferencePct ?? "" },
                    { header: "Item Master Cost (PHP)", numeric: true, value: (r) => r.itemMasterCost ?? "" },
                ],
                data.items
            );
            toast.success(`Exported ${data.items.length} item cost rows.`);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to export item costs CSV.");
        }
    }, [driftThresholdPct, itemProductType, itemQuery, itemWindow, onlyWithPrices]);

    const exportComponentsCsv = useCallback(() => {
        if (!reportData || reportData.rows.length === 0) {
            toast.error("No cost component rows to export.");
            return;
        }
        downloadCsv(
            "raw-materials-cost-components.csv",
            [
                { header: "Expense Type", value: (r) => r.expenseType },
                { header: "PO Count", numeric: true, value: (r) => r.poCount },
                { header: "Total Amount (PHP)", numeric: true, value: (r) => r.totalAmountPhp },
                { header: "Average per PO (PHP)", numeric: true, value: (r) => r.avgPerPoPhp },
                { header: "Share of Additional Cost %", numeric: true, value: (r) => r.shareOfAdditionalCostPct ?? "" },
                { header: "% of PO Purchase Value", numeric: true, value: (r) => r.pctOfPoPurchaseValue ?? "" },
            ],
            reportData.rows
        );
        toast.success(`Exported ${reportData.rows.length} cost component rows.`);
    }, [reportData]);

    const resetRegisterFilters = useCallback(() => {
        setRegQuery("");
        setRegSupplierId("");
        setRegBranchId("");
        setRegCurrency("");
        setRegDateFrom("");
        setRegDateTo("");
        setRegPage(1);
    }, []);

    return {
        timeZone,
        activeTab,
        setActiveTab,
        filters,
        liveForex,
        forexLoading,
        forexError,
        refreshLiveForex: () => void loadLiveForex(true),
        // Register
        regRows,
        regTotal,
        regPage,
        setRegPage,
        regPageSize,
        setRegPageSize: (size: number) => {
            setRegPageSize(size);
            setRegPage(1);
        },
        regLoading,
        regQuery,
        setRegQuery: (v: string) => {
            setRegQuery(v);
            setRegPage(1);
        },
        regSupplierId,
        setRegSupplierId: (v: string) => {
            setRegSupplierId(v);
            setRegPage(1);
        },
        regBranchId,
        setRegBranchId: (v: string) => {
            setRegBranchId(v);
            setRegPage(1);
        },
        regCurrency,
        setRegCurrency: (v: string) => {
            setRegCurrency(v);
            setRegPage(1);
        },
        regDateFrom,
        setRegDateFrom: (v: string) => {
            setRegDateFrom(v);
            setRegPage(1);
        },
        regDateTo,
        setRegDateTo: (v: string) => {
            setRegDateTo(v);
            setRegPage(1);
        },
        resetRegisterFilters,
        regDetail,
        regDetailOpen,
        setRegDetailOpen,
        openRegisterDetail,
        // Items
        itemData,
        itemLoading,
        itemPage,
        setItemPage,
        itemPageSize,
        setItemPageSize: (size: number) => {
            setItemPageSize(size);
            setItemPage(1);
        },
        itemWindow,
        setItemWindow: (v: string) => {
            setItemWindow(v);
            setItemPage(1);
        },
        itemProductType,
        setItemProductType: (v: string) => {
            setItemProductType(v);
            setItemPage(1);
        },
        itemQuery,
        setItemQuery: (v: string) => {
            setItemQuery(v);
            setItemPage(1);
        },
        driftThresholdPct,
        setDriftThresholdPct,
        onlyWithPrices,
        setOnlyWithPrices: (v: boolean) => {
            setOnlyWithPrices(v);
            setItemPage(1);
        },
        selectedProductIds,
        toggleSelectProduct,
        toggleSelectAllOnPage,
        excludedOpen,
        setExcludedOpen,
        trendByProduct,
        loadTrendForProduct,
        // Sheets
        sheetRows,
        sheetTotal,
        sheetPage,
        setSheetPage,
        sheetPageSize,
        setSheetPageSize: (size: number) => {
            setSheetPageSize(size);
            setSheetPage(1);
        },
        sheetLoading,
        sheetStatusFilter,
        setSheetStatusFilter: (v: string) => {
            setSheetStatusFilter(v);
            setSheetPage(1);
        },
        sheetQuery,
        setSheetQuery: (v: string) => {
            setSheetQuery(v);
            setSheetPage(1);
        },
        sheetDetail,
        sheetDetailOpen,
        setSheetDetailOpen,
        openSheetDetail,
        reloadSheetDetail,
        // Reports
        reportData,
        reportLoading,
        reportWindow,
        setReportWindow,
        reportSupplierId,
        setReportSupplierId,
        reportBranchId,
        setReportBranchId,
        reportCurrency,
        setReportCurrency,
        // Modals & Actions
        draftModalMode,
        setDraftModalMode,
        openCreateDraftFromSelection,
        openEditDraft,
        openReviseRejected,
        handleDraftSaved,
        reasonConfig,
        actionSubmitting,
        closeReasonModal: () => {
            setPendingAction(null);
            setReasonConfig(null);
        },
        requestExcludeLine,
        requestRestoreLine,
        requestSheetTransition,
        confirmPendingAction,
        // CSV
        exportRegisterCsv,
        exportItemsCsv,
        exportComponentsCsv,
        // Refresh all
        refreshCurrent: () => {
            void loadItemMedians();
            if (activeTab === "register") void loadRegister();
            if (activeTab === "sheets") void loadSheets();
            if (activeTab === "reports") void loadReports();
        },
    };
}
