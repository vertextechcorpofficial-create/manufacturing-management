"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { formatInZone, nowUtcSql } from "@/lib/datetime";
import { useTimeZone } from "@/providers/TimeZoneProvider";
import { fetchJsonDeduped } from "@/modules/shared/kpi/client/fetch-deduped";
import type { KpiCardResult, KpiDrilldownPayload, PeriodPreset } from "@/modules/shared/kpi/types";
import type { RndFilterCatalog, RndKpiFilters, RndKpiPayload, RndTabKey } from "../types";

function computePresetRange(preset: PeriodPreset, timeZone: string | null) {
    const formattedToday = formatInZone(new Date(), timeZone);
    const today = formattedToday !== "-" ? formattedToday.slice(0, 10) : nowUtcSql().slice(0, 10);
    const [y, m] = today.split("-").map(Number);

    if (preset === "daily") return { dateFrom: today, dateTo: today };
    if (preset === "weekly") {
        const dt = new Date(Date.UTC(y, m - 1, Number(today.slice(8, 10)) - 6));
        return { dateFrom: nowUtcSql(dt).slice(0, 10), dateTo: today };
    }
    if (preset === "quarterly") {
        const qStart = Math.floor((m - 1) / 3) * 3;
        return {
            dateFrom: nowUtcSql(new Date(Date.UTC(y, qStart, 1))).slice(0, 10),
            dateTo: nowUtcSql(new Date(Date.UTC(y, qStart + 3, 0))).slice(0, 10),
        };
    }
    if (preset === "ytd") return { dateFrom: `${String(y).padStart(4, "0")}-01-01`, dateTo: today };
    return {
        dateFrom: nowUtcSql(new Date(Date.UTC(y, m - 1, 1))).slice(0, 10),
        dateTo: nowUtcSql(new Date(Date.UTC(y, m, 0))).slice(0, 10),
    };
}

export function useRndKpiDashboard() {
    const { timeZone } = useTimeZone();
    const [filters, setFilters] = useState<RndKpiFilters>(() => {
        const initialRange = computePresetRange("monthly", null);
        return {
            periodPreset: "monthly",
            dateFrom: initialRange.dateFrom,
            dateTo: initialRange.dateTo,
            compareMode: "previous_period",
            branchId: "all",
            productId: "all",
            supplierId: "all",
        };
    });

    const [activeTab, setActiveTab] = useState<RndTabKey>("summary");
    const [catalog, setCatalog] = useState<RndFilterCatalog>({
        branches: [],
        products: [],
        suppliers: [],
    });
    const [catalogLoading, setCatalogLoading] = useState(true);

    const [payload, setPayload] = useState<RndKpiPayload | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const [drilldownOpen, setDrilldownOpen] = useState(false);
    const [drilldownTitle, setDrilldownTitle] = useState("KPI Detail");
    const [drilldownLoading, setDrilldownLoading] = useState(false);
    const [drilldownError, setDrilldownError] = useState<string | null>(null);
    const [drilldownPayload, setDrilldownPayload] = useState<KpiDrilldownPayload | null>(null);

    const mountedRef = useRef(true);
    const hasPayloadRef = useRef(false);
    const dashboardReqIdRef = useRef(0);
    const catalogReqIdRef = useRef(0);
    const drilldownReqIdRef = useRef(0);
    const lastToastKeyRef = useRef<string>("");

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
        };
    }, []);

    const buildQuery = useCallback((targetFilters: RndKpiFilters, forceRefresh: boolean) => {
        const qs = new URLSearchParams({
            section: "summary",
            periodPreset: targetFilters.periodPreset,
            dateFrom: targetFilters.dateFrom,
            dateTo: targetFilters.dateTo,
            compareMode: targetFilters.compareMode,
            branchId: targetFilters.branchId,
            productId: targetFilters.productId,
            supplierId: targetFilters.supplierId,
        });
        if (forceRefresh) qs.set("refresh", "1");
        return qs;
    }, []);

    useEffect(() => {
        const reqId = ++catalogReqIdRef.current;
        const run = async () => {
            setCatalogLoading(true);
            try {
                const { ok, status, json } = await fetchJsonDeduped(
                    "/api/bia/rnd-kpi-dashboard/filters"
                );
                if (!mountedRef.current || reqId !== catalogReqIdRef.current) return;
                const data = json as Record<string, unknown> | null;
                if (!ok) {
                    throw new Error(
                        (typeof data?.error === "string" && data.error) ||
                            `Failed to load filters (HTTP ${status}).`
                    );
                }
                setCatalog({
                    branches: Array.isArray(data?.branches) ? data.branches : [],
                    products: Array.isArray(data?.products) ? data.products : [],
                    suppliers: Array.isArray(data?.suppliers) ? data.suppliers : [],
                });
            } catch (err) {
                if (!mountedRef.current || reqId !== catalogReqIdRef.current) return;
                toast.error(err instanceof Error ? err.message : "Failed to load R&D filters.");
            } finally {
                if (mountedRef.current && reqId === catalogReqIdRef.current) {
                    setCatalogLoading(false);
                }
            }
        };
        void run();
    }, []);

    const fetchDashboard = useCallback(
        async (targetFilters: RndKpiFilters, forceRefresh = false) => {
            const reqId = ++dashboardReqIdRef.current;
            if (forceRefresh || hasPayloadRef.current) setIsRefreshing(true);
            else setIsLoading(true);
            setError(null);

            try {
                const qs = buildQuery(targetFilters, forceRefresh);
                const { ok, status, json } = await fetchJsonDeduped(
                    `/api/bia/rnd-kpi-dashboard?${qs.toString()}`,
                    { bypassDedup: forceRefresh }
                );
                if (!mountedRef.current || reqId !== dashboardReqIdRef.current) return;

                const parsed = json as RndKpiPayload | { error?: string } | null;
                if (!ok || !parsed || "error" in parsed) {
                    throw new Error(
                        (parsed && "error" in parsed && parsed.error) ||
                            `Failed to load R&D KPI Dashboard (HTTP ${status}).`
                    );
                }
                const data = parsed as RndKpiPayload;
                hasPayloadRef.current = true;
                setPayload(data);

                const warnKey = `${data.configError ?? ""}|${data.sectionErrors.map((e) => e.collection).join(",")}`;
                if (warnKey !== "|" && warnKey !== lastToastKeyRef.current) {
                    lastToastKeyRef.current = warnKey;
                    if (data.configError) toast.warning(data.configError);
                    if (data.sectionErrors.length > 0) {
                        toast.error(
                            `Partial data load: ${data.sectionErrors.map((e) => e.collection).join(", ")} unavailable.`
                        );
                    }
                }
            } catch (err) {
                if (!mountedRef.current || reqId !== dashboardReqIdRef.current) return;
                const msg = err instanceof Error ? err.message : "Failed to load R&D KPI dashboard.";
                setError(msg);
                toast.error(msg);
            } finally {
                if (mountedRef.current && reqId === dashboardReqIdRef.current) {
                    setIsLoading(false);
                    setIsRefreshing(false);
                }
            }
        },
        [buildQuery]
    );

    useEffect(() => {
        void fetchDashboard(filters, false);
    }, [fetchDashboard, filters]);

    const handlePresetChange = useCallback(
        (preset: PeriodPreset) => {
            if (preset === "custom") {
                setFilters((prev) => ({ ...prev, periodPreset: "custom" }));
                return;
            }
            const nextRange = computePresetRange(preset, timeZone);
            setFilters((prev) => ({
                ...prev,
                periodPreset: preset,
                dateFrom: nextRange.dateFrom,
                dateTo: nextRange.dateTo,
            }));
        },
        [timeZone]
    );

    const updateFilter = useCallback(
        <K extends keyof RndKpiFilters>(key: K, value: RndKpiFilters[K]) => {
            setFilters((prev) => ({
                ...prev,
                [key]: value,
                ...(key === "dateFrom" || key === "dateTo" ? { periodPreset: "custom" as const } : {}),
            }));
        },
        []
    );

    const resetFilters = useCallback(() => {
        const range = computePresetRange("monthly", timeZone);
        setFilters({
            periodPreset: "monthly",
            dateFrom: range.dateFrom,
            dateTo: range.dateTo,
            compareMode: "previous_period",
            branchId: "all",
            productId: "all",
            supplierId: "all",
        });
    }, [timeZone]);

    const refresh = useCallback(() => {
        void fetchDashboard(filters, true);
    }, [fetchDashboard, filters]);

    const openKpiDrilldown = useCallback(
        async (kpi: KpiCardResult) => {
            const reqId = ++drilldownReqIdRef.current;
            setDrilldownTitle(`${kpi.kpiCode} — ${kpi.displayName}`);
            setDrilldownPayload(null);
            setDrilldownError(null);
            setDrilldownLoading(true);
            setDrilldownOpen(true);

            try {
                const qs = buildQuery(filters, false);
                qs.set("calculationKey", kpi.calculationKey);
                const { ok, status, json } = await fetchJsonDeduped(
                    `/api/bia/rnd-kpi-dashboard/detail?${qs.toString()}`
                );
                if (!mountedRef.current || reqId !== drilldownReqIdRef.current) return;
                const parsed = json as KpiDrilldownPayload | { error?: string } | null;
                if (!ok || !parsed || "error" in parsed) {
                    throw new Error(
                        (parsed && "error" in parsed && parsed.error) ||
                            `Failed to load KPI detail (HTTP ${status}).`
                    );
                }
                setDrilldownPayload(parsed as KpiDrilldownPayload);
            } catch (err) {
                if (!mountedRef.current || reqId !== drilldownReqIdRef.current) return;
                const msg = err instanceof Error ? err.message : "Failed to load KPI detail.";
                setDrilldownError(msg);
                toast.error(msg);
            } finally {
                if (mountedRef.current && reqId === drilldownReqIdRef.current) {
                    setDrilldownLoading(false);
                }
            }
        },
        [buildQuery, filters]
    );

    return {
        filters,
        activeTab,
        setActiveTab,
        catalog,
        catalogLoading,
        payload,
        isLoading,
        isRefreshing,
        error,
        handlePresetChange,
        updateFilter,
        resetFilters,
        refresh,
        drilldownOpen,
        setDrilldownOpen,
        drilldownTitle,
        drilldownLoading,
        drilldownError,
        drilldownPayload,
        openKpiDrilldown,
    };
}
