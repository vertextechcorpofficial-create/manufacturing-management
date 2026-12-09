"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchSupplierKpiWorkspace } from "@/modules/business-intelligence-and-analytics/supplier-kpi/services/supplier-kpi-api";
import {
    exportSupplierKpiExcel,
    exportSupplierKpiRegistryPdf,
    exportSupplierScorecardPdf
} from "@/modules/business-intelligence-and-analytics/supplier-kpi/services/supplier-kpi-export";
import {
    computeSupplierKpiEngine,
    getPeriodBounds
} from "@/modules/business-intelligence-and-analytics/supplier-kpi/utils/kpi-calculations";
import { computeOriginBreakdown } from "@/modules/business-intelligence-and-analytics/supplier-kpi/utils/origin-analytics";
import {
    DEFAULT_SUPPLIER_KPI_POLICY,
    type ComputedSupplierKpiDataset,
    type OriginMetric,
    type SupplierKpiFilters,
    type SupplierKpiRow,
    type SupplierKpiWorkspacePayload,
    type TrendMetric
} from "@/modules/business-intelligence-and-analytics/supplier-kpi/types";

const INITIAL_FILTERS: SupplierKpiFilters = {
    search: "",
    period: "12m",
    branchId: "all",
    supplierType: "all",
    itemCategory: "all",
    originScope: "all",
    country: "all",
    status: "all",
    tendency: "all",
    leadTimeMode: "calendar"
};

const FILTER_SKELETON_MS = 220;
const SEARCH_DEBOUNCE_MS = 250;

export function useSupplierKpi(apiEndpoint = "/api/bia/supplier-kpi") {
    const [workspace, setWorkspace] = useState<SupplierKpiWorkspacePayload | null>(null);
    const [isLoading, setIsLoading] = useState<boolean>(true);
    const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
    const [isFiltering, setIsFiltering] = useState<boolean>(false);
    const [error, setError] = useState<string | null>(null);

    const [filters, setFilters] = useState<SupplierKpiFilters>(INITIAL_FILTERS);
    const [debouncedSearch, setDebouncedSearch] = useState<string>("");
    const [trendMetric, setTrendMetricState] = useState<TrendMetric>("score");
    const [originMetric, setOriginMetricState] = useState<OriginMetric>("suppliers");
    const [selectedSupplierId, setSelectedSupplierId] = useState<number | null>(null);

    const abortRef = useRef<AbortController | null>(null);
    const filterTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const triggerFilterSkeleton = useCallback(() => {
        if (filterTimerRef.current) {
            clearTimeout(filterTimerRef.current);
        }
        setIsFiltering(true);
        filterTimerRef.current = setTimeout(() => {
            setIsFiltering(false);
            filterTimerRef.current = null;
        }, FILTER_SKELETON_MS);
    }, []);

    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch((prev) => {
                if (prev !== filters.search) {
                    triggerFilterSkeleton();
                }
                return filters.search;
            });
        }, SEARCH_DEBOUNCE_MS);
        return () => clearTimeout(timer);
    }, [filters.search, triggerFilterSkeleton]);

    const loadData = useCallback(
        async (isManualRefresh = false) => {
            if (abortRef.current) {
                abortRef.current.abort();
            }
            const controller = new AbortController();
            abortRef.current = controller;

            if (isManualRefresh) {
                setIsRefreshing(true);
            } else {
                setIsLoading(true);
            }
            setError(null);

            try {
                const payload = await fetchSupplierKpiWorkspace(apiEndpoint, {
                    signal: controller.signal,
                    forceRefresh: isManualRefresh
                });
                if (!controller.signal.aborted) {
                    setWorkspace(payload);
                }
            } catch (err) {
                if (err instanceof Error && err.name === "AbortError") {
                    return;
                }
                setError(err instanceof Error ? err.message : "Failed to load Supplier KPI data.");
            } finally {
                if (!controller.signal.aborted) {
                    setIsLoading(false);
                    setIsRefreshing(false);
                }
            }
        },
        [apiEndpoint]
    );

    useEffect(() => {
        void loadData(false);
        return () => {
            abortRef.current?.abort();
            if (filterTimerRef.current) {
                clearTimeout(filterTimerRef.current);
            }
        };
    }, [loadData]);

    const setFilter = useCallback(
        <K extends keyof SupplierKpiFilters>(key: K, value: SupplierKpiFilters[K]) => {
            setFilters((prev) => ({ ...prev, [key]: value }));
            if (key !== "search") {
                triggerFilterSkeleton();
            }
        },
        [triggerFilterSkeleton]
    );

    const resetFilters = useCallback(() => {
        setFilters(INITIAL_FILTERS);
        setDebouncedSearch("");
        triggerFilterSkeleton();
    }, [triggerFilterSkeleton]);

    const toggleCountryFilter = useCallback(
        (country: string) => {
            setFilters((prev) => ({
                ...prev,
                country: prev.country === country ? "all" : country
            }));
            triggerFilterSkeleton();
        },
        [triggerFilterSkeleton]
    );

    const setTrendMetric = useCallback(
        (metric: TrendMetric) => {
            setTrendMetricState(metric);
            triggerFilterSkeleton();
        },
        [triggerFilterSkeleton]
    );

    const setOriginMetric = useCallback(
        (metric: OriginMetric) => {
            setOriginMetricState(metric);
            triggerFilterSkeleton();
        },
        [triggerFilterSkeleton]
    );

    const effectiveFilters = useMemo<SupplierKpiFilters>(
        () => ({ ...filters, search: debouncedSearch }),
        [filters, debouncedSearch]
    );

    const periodLabel = useMemo(
        () => getPeriodBounds(effectiveFilters.period).label,
        [effectiveFilters.period]
    );

    const computed: ComputedSupplierKpiDataset = useMemo(() => {
        if (!workspace) {
            return {
                rows: [],
                summary: {
                    avgLeadTimeDays: null,
                    leadTimeDeltaDays: null,
                    avgFulfillmentPct: null,
                    fulfillmentDeltaPct: null,
                    avgOtdPct: null,
                    otdDeltaPct: null,
                    improvingCount: 0,
                    decliningCount: 0,
                    atRiskCount: 0,
                    preferredCount: 0,
                    watchlistCount: 0,
                    unratedCount: 0,
                    totalSuppliers: 0,
                    ratedSuppliers: 0
                },
                trendSeries: [],
                originBreakdown: [],
                alerts: [],
                exceptions: [],
                filteredPoLines: [],
                filteredReceipts: []
            };
        }

        const engineResult = computeSupplierKpiEngine({
            suppliers: workspace.suppliers,
            poLines: workspace.poLines,
            receipts: workspace.receipts,
            quarantines: workspace.quarantines,
            memos: workspace.memos,
            filters: effectiveFilters,
            policy: workspace.policy || DEFAULT_SUPPLIER_KPI_POLICY
        });

        const originResult = computeOriginBreakdown(
            engineResult.rows,
            originMetric,
            workspace.policy || DEFAULT_SUPPLIER_KPI_POLICY
        );

        return {
            rows: engineResult.rows,
            summary: engineResult.summary,
            trendSeries: engineResult.trendSeries,
            originBreakdown: originResult.items,
            alerts: [...originResult.concentrationAlerts, ...engineResult.alerts],
            exceptions: engineResult.exceptions,
            filteredPoLines: engineResult.filteredPoLines,
            filteredReceipts: engineResult.filteredReceipts
        };
    }, [workspace, effectiveFilters, originMetric]);

    const selectedSupplier: SupplierKpiRow | null = useMemo(() => {
        if (selectedSupplierId === null) return null;
        return computed.rows.find((r) => r.supplierId === selectedSupplierId) || null;
    }, [computed.rows, selectedSupplierId]);

    const selectedSupplierDetail = useMemo(() => {
        if (!selectedSupplier || !workspace) return null;
        const sid = selectedSupplier.supplierId;
        const master = workspace.suppliers.find((s) => s.id === sid) || null;
        const poLines = computed.filteredPoLines.filter((l) => l.supplierId === sid);
        const receipts = computed.filteredReceipts.filter((r) => r.supplierId === sid);
        const quarantines = workspace.quarantines.filter((q) => q.supplierId === sid);
        const memos = workspace.memos.filter((m) => m.supplierId === sid);
        const exceptions = computed.exceptions.filter((e) => e.supplierId === sid);
        return { master, poLines, receipts, quarantines, memos, exceptions };
    }, [selectedSupplier, workspace, computed]);

    const handleExportExcel = useCallback(async () => {
        await exportSupplierKpiExcel(
            computed.rows,
            periodLabel,
            workspace?.dataCutoffAt || new Date().toISOString().split("T")[0]
        );
    }, [computed.rows, periodLabel, workspace]);

    const handleExportRegistryPdf = useCallback(() => {
        exportSupplierKpiRegistryPdf({
            rows: computed.rows,
            summary: computed.summary,
            periodLabel,
            dataCutoffAt: workspace?.dataCutoffAt || new Date().toISOString().split("T")[0]
        });
    }, [computed.rows, computed.summary, periodLabel, workspace]);

    const handleExportScorecardPdf = useCallback(() => {
        if (!selectedSupplier || !selectedSupplierDetail) return;
        exportSupplierScorecardPdf({
            supplier: selectedSupplier,
            periodLabel,
            dataCutoffAt: workspace?.dataCutoffAt || new Date().toISOString().split("T")[0],
            poLines: selectedSupplierDetail.poLines,
            receipts: selectedSupplierDetail.receipts,
            quarantines: selectedSupplierDetail.quarantines,
            memos: selectedSupplierDetail.memos,
            exceptions: selectedSupplierDetail.exceptions
        });
    }, [selectedSupplier, selectedSupplierDetail, periodLabel, workspace]);

    const hasActiveFilters = useMemo(() => {
        return (
            filters.search.trim().length > 0 ||
            filters.period !== INITIAL_FILTERS.period ||
            filters.branchId !== "all" ||
            filters.supplierType !== "all" ||
            filters.itemCategory !== "all" ||
            filters.originScope !== "all" ||
            filters.country !== "all" ||
            filters.status !== "all" ||
            filters.tendency !== "all"
        );
    }, [filters]);

    const isContentLoading = isLoading || isRefreshing || isFiltering;

    return {
        workspace,
        computed,
        filters,
        periodLabel,
        hasActiveFilters,
        isLoading,
        isRefreshing,
        isFiltering,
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
        refresh: () => void loadData(true),
        exportExcel: () => void handleExportExcel(),
        exportRegistryPdf: handleExportRegistryPdf,
        exportScorecardPdf: handleExportScorecardPdf
    };
}
