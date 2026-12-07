"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useTimeZone } from "@/providers/TimeZoneProvider";
import { formatInZone } from "@/lib/datetime";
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
import { calendarDateToUtcSql, formatWindowLabel } from "../utils/format";
import { downloadExcel } from "../utils/excel";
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
    const [itemDateFrom, setItemDateFrom] = useState("");
    const [itemDateTo, setItemDateTo] = useState("");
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
    const [reportDateFrom, setReportDateFrom] = useState("");
    const [reportDateTo, setReportDateTo] = useState("");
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

    const resolveFilterWindowParams = useCallback(
        (windowVal: string, dateFrom: string, dateTo: string) => {
            if (windowVal === "custom") {
                if (dateFrom && dateTo && dateFrom > dateTo) {
                    throw new Error("Start date must be on or before the end date.");
                }
                return {
                    windowMonths: null as number | null,
                    windowFromUtc: dateFrom
                        ? calendarDateToUtcSql(dateFrom, "00:00:00", timeZone)
                        : undefined,
                    windowToUtc: dateTo
                        ? calendarDateToUtcSql(dateTo, "23:59:59", timeZone, true)
                        : undefined,
                };
            }
            return {
                windowMonths: windowVal === "all" ? null : Number(windowVal),
                windowFromUtc: undefined as string | undefined,
                windowToUtc: undefined as string | undefined,
            };
        },
        [timeZone]
    );

    const loadItemMedians = useCallback(async () => {
        setItemLoading(true);
        try {
            const win = resolveFilterWindowParams(itemWindow, itemDateFrom, itemDateTo);
            const data = await fetchItemMedians({
                windowMonths: win.windowMonths,
                windowFromUtc: win.windowFromUtc,
                windowToUtc: win.windowToUtc,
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
    }, [
        driftThresholdPct,
        itemDateFrom,
        itemDateTo,
        itemPage,
        itemPageSize,
        itemProductType,
        itemQuery,
        itemWindow,
        onlyWithPrices,
        resolveFilterWindowParams,
    ]);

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
            const win = resolveFilterWindowParams(reportWindow, reportDateFrom, reportDateTo);
            const data = await fetchComponentAnalysis({
                windowMonths: win.windowMonths,
                windowFromUtc: win.windowFromUtc,
                windowToUtc: win.windowToUtc,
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
    }, [
        reportBranchId,
        reportCurrency,
        reportDateFrom,
        reportDateTo,
        reportSupplierId,
        reportWindow,
        resolveFilterWindowParams,
    ]);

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
            initialWindowMonths:
                itemWindow === "all" || itemWindow === "custom" ? null : Number(itemWindow),
            initialCustomDateFrom: itemWindow === "custom" ? itemDateFrom : "",
            initialCustomDateTo: itemWindow === "custom" ? itemDateTo : "",
            productIds: selectedProductIds,
        });
    }, [itemData, itemDateFrom, itemDateTo, itemWindow, selectedProductIds]);

    const openEditDraft = useCallback((detail: SheetDetailPayload) => {
        setSheetDetailOpen(false);
        setDraftModalMode({
            kind: "edit",
            snapshotId: detail.sheet.id,
            sheetNo: detail.sheet.sheetNo,
            expectedRevision: detail.sheet.currentRevision,
            initialRemarks: detail.sheet.remarks,
            initialWindowMonths: detail.sheet.windowMonths,
            initialWindowFromUtc: detail.sheet.windowFromUtc,
            initialWindowToUtc: detail.sheet.windowToUtc,
            productIds: detail.items.map((i) => i.productId),
        });
    }, []);

    const openReviseRejected = useCallback((detail: SheetDetailPayload) => {
        setSheetDetailOpen(false);
        setDraftModalMode({
            kind: "create",
            initialWindowMonths: detail.sheet.windowMonths,
            initialWindowFromUtc: detail.sheet.windowFromUtc,
            initialWindowToUtc: detail.sheet.windowToUtc,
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
                description: `Move ${s.sheetNo} (${s.itemCount} items, ${formatWindowLabel(s.windowMonths, s.windowFromUtc)}) from Draft to For Review.`,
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
                            initialWindowFromUtc: detail.sheet.windowFromUtc,
                            initialWindowToUtc: detail.sheet.windowToUtc,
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

    // Styled Excel (.xlsx) exports with auto-fitted column widths and full pagination
    const exportRegisterExcel = useCallback(async () => {
        try {
            const allRows: RegisterRow[] = [];
            let pageNum = 1;
            const pageSize = 100;
            const dateFromUtc = regDateFrom
                ? calendarDateToUtcSql(regDateFrom, "00:00:00", timeZone)
                : undefined;
            const dateToUtc = regDateTo
                ? calendarDateToUtcSql(regDateTo, "23:59:59", timeZone)
                : undefined;

            while (pageNum <= 50) {
                const data = await fetchRegister({
                    q: regQuery.trim() || undefined,
                    supplierId: regSupplierId || undefined,
                    branchId: regBranchId || undefined,
                    poCurrencyCode: regCurrency || undefined,
                    dateFromUtc,
                    dateToUtc,
                    page: pageNum,
                    pageSize,
                });
                allRows.push(...data.rows);
                if (allRows.length >= data.total || data.rows.length < pageSize) break;
                pageNum += 1;
            }

            if (allRows.length === 0) {
                toast.error("No register rows to export.");
                return;
            }

            await downloadExcel(
                "raw-materials-landed-cost-register.xlsx",
                "Landed Cost Register",
                [
                    { header: "Landed Cost No.", minWidth: 18, value: (r) => r.landedCostNo },
                    { header: "PO No.", minWidth: 18, value: (r) => r.purchaseOrderNo },
                    { header: "Supplier", minWidth: 22, value: (r) => r.supplierName },
                    { header: "Branch / Warehouse", minWidth: 20, value: (r) => r.branchName },
                    { header: "PO Currency", minWidth: 13, value: (r) => r.poCurrencyCode },
                    { header: "PO Exchange Rate (to PHP)", format: "rate", value: (r) => r.poExchangeRate },
                    { header: "Materials & Packaging Purchase (PHP)", format: "money4", value: (r) => r.rmPkgPurchaseValue },
                    { header: "Materials & Packaging Added Cost (PHP)", format: "money4", value: (r) => r.rmPkgAdditionalCost },
                    { header: "Added Cost %", format: "percent", value: (r) => r.addedCostPct },
                    { header: "Materials & Packaging Landed Total (PHP)", format: "money4", value: (r) => r.rmPkgLandedTotal },
                    { header: "Full PO Purchase (PHP)", format: "money4", value: (r) => r.poTotalShipmentValue },
                    { header: "Full PO Charges (PHP)", format: "money4", value: (r) => r.poTotalLandedFee },
                    { header: "Finished Goods Lines on PO", format: "integer", value: (r) => r.fgLineCount },
                    { header: "Excluded Material/Packaging Lines", format: "integer", value: (r) => r.excludedLineCount },
                    { header: "Finalized Date", minWidth: 22, value: (r) => formatInZone(r.finalizedAtUtc, timeZone) },
                ],
                allRows
            );
            toast.success(`Exported ${allRows.length} register row${allRows.length === 1 ? "" : "s"} to Excel.`);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to export register Excel.");
        }
    }, [regBranchId, regCurrency, regDateFrom, regDateTo, regQuery, regSupplierId, timeZone]);

    const exportItemsExcel = useCallback(async () => {
        try {
            const win = resolveFilterWindowParams(itemWindow, itemDateFrom, itemDateTo);
            const allItems: ItemMediansPayload["items"] = [];
            let pageNum = 1;
            const pageSize = 100;

            while (pageNum <= 50) {
                const data = await fetchItemMedians({
                    windowMonths: win.windowMonths,
                    windowFromUtc: win.windowFromUtc,
                    windowToUtc: win.windowToUtc,
                    productTypeId: itemProductType || undefined,
                    q: itemQuery.trim() || undefined,
                    driftThresholdPct,
                    onlyWithPrices,
                    page: pageNum,
                    pageSize,
                });
                allItems.push(...data.items);
                if (allItems.length >= data.totalItems || data.items.length < pageSize) break;
                pageNum += 1;
            }

            if (allItems.length === 0) {
                toast.error("No item cost rows to export.");
                return;
            }

            await downloadExcel(
                "raw-materials-median-landed-costs.xlsx",
                "Item Landed Costs",
                [
                    { header: "Item Code", minWidth: 18, value: (r) => r.productCode },
                    { header: "Item Name", minWidth: 26, value: (r) => r.productName },
                    { header: "Product Type", minWidth: 18, value: (r) => r.productTypeName },
                    { header: "UOM", minWidth: 10, value: (r) => r.uom },
                    { header: "Eligible Prices", format: "integer", value: (r) => r.sampleCount },
                    { header: "Total Eligible Qty", format: "qty", value: (r) => r.totalQuantity },
                    { header: "Lowest Landed (PHP)", format: "money4", value: (r) => r.minLandedUnitCost },
                    { header: "Highest Landed (PHP)", format: "money4", value: (r) => r.maxLandedUnitCost },
                    { header: "Spread %", format: "percent", value: (r) => r.spreadPct },
                    { header: "Latest PO Landed (PHP)", format: "money4", value: (r) => r.latestLandedUnitCost },
                    { header: "Median Landed (PHP)", format: "money4", value: (r) => r.medianLandedUnitCost },
                    { header: "Median Base Price (PHP)", format: "money4", value: (r) => r.medianPurchaseUnitCost },
                    { header: "Weighted Avg Landed (PHP)", format: "money4", value: (r) => r.weightedAvgLandedUnitCost },
                    { header: "Posted Sheet Cost (PHP)", format: "money4", value: (r) => r.referenceLandedUnitCost },
                    { header: "Median vs Posted %", format: "percent", value: (r) => r.changeVsReferencePct },
                    { header: "Latest PO vs Posted %", format: "percent", value: (r) => r.latestVsReferencePct },
                    { header: "Product Master Cost (PHP)", format: "money4", value: (r) => r.itemMasterCost },
                ],
                allItems
            );
            toast.success(`Exported ${allItems.length} item cost row${allItems.length === 1 ? "" : "s"} to Excel.`);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to export item costs Excel.");
        }
    }, [
        driftThresholdPct,
        itemDateFrom,
        itemDateTo,
        itemProductType,
        itemQuery,
        itemWindow,
        onlyWithPrices,
        resolveFilterWindowParams,
    ]);

    const exportSheetsExcel = useCallback(async () => {
        try {
            const allSheets: SheetSummaryRow[] = [];
            let pageNum = 1;
            const pageSize = 100;

            while (pageNum <= 50) {
                const data = await fetchSheets({
                    status: sheetStatusFilter || undefined,
                    q: sheetQuery.trim() || undefined,
                    page: pageNum,
                    pageSize,
                });
                allSheets.push(...data.rows);
                if (allSheets.length >= data.total || data.rows.length < pageSize) break;
                pageNum += 1;
            }

            if (allSheets.length === 0) {
                toast.error("No reference cost sheets to export.");
                return;
            }

            await downloadExcel(
                "raw-materials-reference-cost-sheets.xlsx",
                "Reference Cost Sheets",
                [
                    { header: "Sheet No.", minWidth: 20, value: (r) => r.sheetNo },
                    { header: "Version", format: "integer", minWidth: 10, value: (r) => r.currentRevision },
                    { header: "Status", minWidth: 14, value: (r) => r.status },
                    { header: "Price Window", minWidth: 16, value: (r) => formatWindowLabel(r.windowMonths, r.windowFromUtc) },
                    {
                        header: "Window Start",
                        minWidth: 22,
                        value: (r) => (r.windowFromUtc ? formatInZone(r.windowFromUtc, timeZone) : "All time"),
                    },
                    { header: "As-Of Cutoff Date", minWidth: 22, value: (r) => formatInZone(r.windowToUtc, timeZone) },
                    { header: "Items", format: "integer", minWidth: 10, value: (r) => r.itemCount },
                    { header: "Posting Reference", minWidth: 22, value: (r) => r.postingRef || "-" },
                    { header: "Prepared By", minWidth: 20, value: (r) => r.createdByName },
                    { header: "Created Date", minWidth: 22, value: (r) => formatInZone(r.createdAtUtc, timeZone) },
                    { header: "Approved By", minWidth: 20, value: (r) => r.approvedByName || "-" },
                    { header: "Approved Date", minWidth: 22, value: (r) => formatInZone(r.approvedAtUtc, timeZone) },
                    { header: "Posted By", minWidth: 20, value: (r) => r.postedByName || "-" },
                    { header: "Posted Date", minWidth: 22, value: (r) => formatInZone(r.postedAtUtc, timeZone) },
                    { header: "Finalized By", minWidth: 20, value: (r) => r.finalizedByName || "-" },
                    { header: "Finalized Date", minWidth: 22, value: (r) => formatInZone(r.finalizedAtUtc, timeZone) },
                    { header: "Remarks", minWidth: 24, maxWidth: 50, value: (r) => r.remarks || "-" },
                ],
                allSheets
            );
            toast.success(`Exported ${allSheets.length} reference cost sheet${allSheets.length === 1 ? "" : "s"} to Excel.`);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to export reference cost sheets Excel.");
        }
    }, [sheetQuery, sheetStatusFilter, timeZone]);

    const exportSheetDetailExcel = useCallback(
        async (detail: SheetDetailPayload) => {
            if (!detail.items.length) {
                toast.error("No saved item rows to export for this cost sheet.");
                return;
            }
            try {
                const s = detail.sheet;
                const safeSheetNo = s.sheetNo.replace(/[^a-zA-Z0-9_-]/g, "_");
                await downloadExcel(
                    `${safeSheetNo}-v${s.currentRevision}.xlsx`,
                    `${s.sheetNo} v${s.currentRevision}`,
                    [
                        { header: "Sheet No.", minWidth: 20, value: () => s.sheetNo },
                        { header: "Version", format: "integer", minWidth: 10, value: () => s.currentRevision },
                        { header: "Status", minWidth: 14, value: () => s.status },
                        { header: "Posting Reference", minWidth: 22, value: () => s.postingRef || "-" },
                        { header: "Price Window", minWidth: 16, value: () => formatWindowLabel(s.windowMonths, s.windowFromUtc) },
                        { header: "As-Of Cutoff Date", minWidth: 22, value: () => formatInZone(s.windowToUtc, timeZone) },
                        { header: "Item Code", minWidth: 18, value: (i) => i.productCode },
                        { header: "Item Name", minWidth: 26, value: (i) => i.productName },
                        { header: "Product Type", minWidth: 18, value: (i) => i.productTypeName },
                        { header: "UOM", minWidth: 10, value: (i) => i.uom },
                        { header: "Prices Used", format: "integer", value: (i) => i.sampleCount },
                        { header: "Total Accepted Qty", format: "qty", value: (i) => i.totalQuantity },
                        { header: "Lowest Landed (PHP)", format: "money4", value: (i) => i.minLandedUnitCost },
                        { header: "Highest Landed (PHP)", format: "money4", value: (i) => i.maxLandedUnitCost },
                        { header: "Median Base Price (PHP)", format: "money4", value: (i) => i.medianPurchaseUnitCost },
                        { header: "Median Landed (PHP)", format: "money4", value: (i) => i.medianLandedUnitCost },
                        { header: "Weighted Average (PHP)", format: "money4", value: (i) => i.weightedAvgLandedUnitCost },
                        { header: "Latest PO Landed (PHP)", format: "money4", value: (i) => i.latestLandedUnitCost },
                        { header: "Prior Sheet Median (PHP)", format: "money4", value: (i) => i.previousMedianLandedUnitCost },
                        { header: "Change vs Prior %", format: "percent", value: (i) => i.changeVsSavedPreviousPct },
                        { header: "Posted Sheet Cost (PHP)", format: "money4", value: (i) => i.liveReferenceLandedUnitCost },
                    ],
                    detail.items
                );
                toast.success(
                    `Exported ${detail.items.length} item row${detail.items.length === 1 ? "" : "s"} from ${s.sheetNo} to Excel.`
                );
            } catch (err) {
                toast.error(err instanceof Error ? err.message : "Failed to export cost sheet Excel.");
            }
        },
        [timeZone]
    );

    const exportComponentsExcel = useCallback(async () => {
        if (!reportData || reportData.rows.length === 0) {
            toast.error("No cost component rows to export.");
            return;
        }
        try {
            await downloadExcel(
                "raw-materials-cost-components.xlsx",
                "Cost Components",
                [
                    { header: "Charge Type", minWidth: 24, value: (r) => r.expenseType },
                    { header: "PO Count", format: "integer", value: (r) => r.poCount },
                    { header: "Total Amount (PHP)", format: "money4", value: (r) => r.totalAmountPhp },
                    { header: "Average per PO (PHP)", format: "money4", value: (r) => r.avgPerPoPhp },
                    { header: "Share of Additional Cost %", format: "percent", value: (r) => r.shareOfAdditionalCostPct },
                    { header: "% of PO Purchase Value", format: "percent", value: (r) => r.pctOfPoPurchaseValue },
                ],
                reportData.rows
            );
            toast.success(
                `Exported ${reportData.rows.length} cost component row${reportData.rows.length === 1 ? "" : "s"} to Excel.`
            );
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to export cost components Excel.");
        }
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
        itemDateFrom,
        setItemDateFrom: (v: string) => {
            setItemDateFrom(v);
            setItemPage(1);
        },
        itemDateTo,
        setItemDateTo: (v: string) => {
            setItemDateTo(v);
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
        reportDateFrom,
        setReportDateFrom,
        reportDateTo,
        setReportDateTo,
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
        // Excel exports
        exportRegisterExcel,
        exportItemsExcel,
        exportSheetsExcel,
        exportSheetDetailExcel,
        exportComponentsExcel,
        // Refresh all
        refreshCurrent: () => {
            void loadItemMedians();
            if (activeTab === "register") void loadRegister();
            if (activeTab === "sheets") void loadSheets();
            if (activeTab === "reports") void loadReports();
        },
    };
}
