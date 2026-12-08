"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { fetchJsonDeduped } from "@/modules/shared/kpi/client/fetch-deduped";
import type { KpiParametersJson } from "@/modules/shared/kpi/types";
import type { SgaDashboardTabKey, SgaOverviewPayload } from "../types";

const CURRENT_YEAR = String(new Date().getFullYear());

function buildPeriodQuery(year: string, month: string): URLSearchParams {
    const params = new URLSearchParams();
    const y = Number(year);
    if (!Number.isSafeInteger(y) || y < 2000 || y > 2100) {
        params.set("periodPreset", "ytd");
        return params;
    }

    if (month === "all") {
        if (String(y) === CURRENT_YEAR) {
            params.set("periodPreset", "ytd");
        } else {
            params.set("periodPreset", "custom");
            params.set("dateFrom", `${y}-01-01`);
            params.set("dateTo", `${y}-12-31`);
        }
        return params;
    }

    const m = Number(month);
    if (Number.isSafeInteger(m) && m >= 1 && m <= 12) {
        const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
        const mm = String(m).padStart(2, "0");
        const dd = String(lastDay).padStart(2, "0");
        params.set("periodPreset", "custom");
        params.set("dateFrom", `${y}-${mm}-01`);
        params.set("dateTo", `${y}-${mm}-${dd}`);
        return params;
    }

    params.set("periodPreset", "ytd");
    return params;
}

export function useSgaDashboard() {
    const [activeTab, setActiveTab] = useState<SgaDashboardTabKey>("overview");
    const [year, setYear] = useState<string>(CURRENT_YEAR);
    const [month, setMonth] = useState<string>("all");
    const [department, setDepartment] = useState<string>("all");
    const [payload, setPayload] = useState<SgaOverviewPayload | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);

    const mountedRef = useRef(true);
    const hasPayloadRef = useRef(false);
    const requestIdRef = useRef(0);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
        };
    }, []);

    const periodQueryString = useMemo(() => buildPeriodQuery(year, month).toString(), [year, month]);

    const loadOverview = useCallback(
        async (forceRefresh = false) => {
            const reqId = ++requestIdRef.current;
            if (forceRefresh || hasPayloadRef.current) setIsRefreshing(true);
            else setIsLoading(true);
            setError(null);

            try {
                const params = new URLSearchParams(periodQueryString);
                if (forceRefresh) params.set("refresh", "1");
                const qs = params.toString() ? `?${params.toString()}` : "";
                const { ok, status, json } = await fetchJsonDeduped(`/api/sga/dashboard${qs}`, {
                    bypassDedup: forceRefresh,
                });
                if (!mountedRef.current || reqId !== requestIdRef.current) return;

                const parsed = json as SgaOverviewPayload | { error?: string } | null;
                if (!ok || !parsed || "error" in parsed) {
                    throw new Error(
                        (parsed && "error" in parsed && parsed.error) ||
                            `Failed to load SGA Dashboard (HTTP ${status}).`
                    );
                }
                const data = parsed as SgaOverviewPayload;
                hasPayloadRef.current = true;
                setPayload(data);
                if (data.configError && forceRefresh) {
                    toast.warning(data.configError);
                }
            } catch (err) {
                if (!mountedRef.current || reqId !== requestIdRef.current) return;
                const msg =
                    err instanceof Error ? err.message : "Failed to load SGA Governance Dashboard.";
                setError(msg);
                toast.error(msg);
            } finally {
                if (mountedRef.current && reqId === requestIdRef.current) {
                    setIsLoading(false);
                    setIsRefreshing(false);
                }
            }
        },
        [periodQueryString]
    );

    const resetFilters = useCallback(() => {
        setYear(CURRENT_YEAR);
        setMonth("all");
        setDepartment("all");
    }, []);

    useEffect(() => {
        void loadOverview(false);
    }, [loadOverview]);

    const saveKpiDefinition = useCallback(
        async (params: {
            kpiId: number | null;
            calculationKey: string;
            kpiCode: string;
            fullName: string | null;
            frequency: string | null;
            ownerUserId: number | null;
            stewardUserId: number | null;
            displayOrder: number;
            status: "DRAFT" | "ACTIVE" | "ARCHIVED";
        }): Promise<boolean> => {
            setIsSubmitting(true);
            try {
                const isEdit = params.kpiId !== null;
                const url = isEdit
                    ? `/api/sga/dashboard/kpi-definitions/${params.kpiId}`
                    : "/api/sga/dashboard/kpi-definitions";
                const body = isEdit
                    ? {
                          fullName: params.fullName,
                          frequency: params.frequency,
                          ownerUserId: params.ownerUserId,
                          stewardUserId: params.stewardUserId,
                          displayOrder: params.displayOrder,
                          status: params.status,
                      }
                    : {
                          calculationKey: params.calculationKey,
                          kpiCode: params.kpiCode,
                          fullName: params.fullName,
                          frequency: params.frequency,
                          ownerUserId: params.ownerUserId,
                          stewardUserId: params.stewardUserId,
                          displayOrder: params.displayOrder,
                          status: params.status,
                      };

                const res = await fetch(url, {
                    method: isEdit ? "PATCH" : "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(body),
                });
                const json = await res.json().catch(() => null);
                if (!res.ok) {
                    throw new Error(json?.error || `Failed to save KPI definition (HTTP ${res.status}).`);
                }
                toast.success(isEdit ? "KPI definition updated." : "KPI definition registered.");
                await loadOverview(true);
                return true;
            } catch (err) {
                toast.error(err instanceof Error ? err.message : "Failed to save KPI definition.");
                return false;
            } finally {
                if (mountedRef.current) setIsSubmitting(false);
            }
        },
        [loadOverview]
    );

    const createTargetDraft = useCallback(
        async (params: {
            kpiId: number;
            targetValue: number | null;
            warningThreshold: number | null;
            criticalThreshold: number | null;
            baselineValue: number | null;
            slaHours: number | null;
            parametersJson: KpiParametersJson | null;
            effectiveFrom: string;
            changeReason: string;
            isBackdatedOverride: boolean;
            backdateJustification: string | null;
        }): Promise<boolean> => {
            setIsSubmitting(true);
            try {
                const res = await fetch("/api/sga/dashboard/kpi-versions", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(params),
                });
                const json = await res.json().catch(() => null);
                if (!res.ok) {
                    throw new Error(json?.error || `Failed to create target draft (HTTP ${res.status}).`);
                }
                toast.success("Target version draft saved.");
                await loadOverview(true);
                return true;
            } catch (err) {
                toast.error(err instanceof Error ? err.message : "Failed to save target draft.");
                return false;
            } finally {
                if (mountedRef.current) setIsSubmitting(false);
            }
        },
        [loadOverview]
    );

    const runVersionAction = useCallback(
        async (params: {
            versionId: number;
            action: "submit" | "approve" | "reject";
            rejectionReason?: string;
            isBackdatedOverride?: boolean;
            backdateJustification?: string | null;
        }): Promise<boolean> => {
            setIsSubmitting(true);
            try {
                const res = await fetch(
                    `/api/sga/dashboard/kpi-versions/${params.versionId}/action`,
                    {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify(params),
                    }
                );
                const json = await res.json().catch(() => null);
                if (!res.ok) {
                    throw new Error(json?.error || `Action failed (HTTP ${res.status}).`);
                }
                toast.success(
                    params.action === "submit"
                        ? "Target version submitted for approval."
                        : params.action === "approve"
                          ? "Target version approved and activated."
                          : "Target version rejected."
                );
                await loadOverview(true);
                return true;
            } catch (err) {
                toast.error(err instanceof Error ? err.message : "Failed to process target action.");
                return false;
            } finally {
                if (mountedRef.current) setIsSubmitting(false);
            }
        },
        [loadOverview]
    );

    const submitBatchTargets = useCallback(
        async (params: {
            effectiveFrom: string;
            changeReason: string;
            backdateJustification?: string | null;
            items: Array<{
                calculationKey: string;
                targetValue: number | null;
                warningThreshold: number | null;
                criticalThreshold?: number | null;
                baselineValue: number | null;
                slaHours: number | null;
                parametersJson: KpiParametersJson | null;
            }>;
        }): Promise<boolean> => {
            setIsSubmitting(true);
            try {
                const res = await fetch("/api/sga/dashboard/kpi-versions/bulk", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(params),
                });
                const json = await res.json().catch(() => null);
                if (!res.ok) {
                    throw new Error(
                        json?.error || `Failed to submit KPI target changes (HTTP ${res.status}).`
                    );
                }
                const count = Number(json?.data?.createdCount ?? params.items.length);
                toast.success(
                    `Saved and activated ${count} KPI target version${count === 1 ? "" : "s"} effective ${params.effectiveFrom}.`
                );
                await loadOverview(true);
                return true;
            } catch (err) {
                toast.error(
                    err instanceof Error ? err.message : "Failed to save KPI target version."
                );
                return false;
            } finally {
                if (mountedRef.current) setIsSubmitting(false);
            }
        },
        [loadOverview]
    );

    const runBulkVersionAction = useCallback(
        async (params: {
            versionIds: number[];
            action: "approve" | "reject";
            rejectionReason?: string;
            backdateJustification?: string | null;
        }): Promise<boolean> => {
            setIsSubmitting(true);
            try {
                const res = await fetch("/api/sga/dashboard/kpi-versions/bulk-action", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(params),
                });
                const json = await res.json().catch(() => null);
                if (!res.ok) {
                    throw new Error(
                        json?.error || `Bulk approval action failed (HTTP ${res.status}).`
                    );
                }
                const count = Number(json?.data?.processedCount ?? params.versionIds.length);
                toast.success(
                    params.action === "approve"
                        ? `Approved and activated ${count} KPI target version${count === 1 ? "" : "s"}.`
                        : `Rejected ${count} KPI target version${count === 1 ? "" : "s"}.`
                );
                await loadOverview(true);
                return true;
            } catch (err) {
                toast.error(
                    err instanceof Error ? err.message : "Failed to process bulk target action."
                );
                return false;
            } finally {
                if (mountedRef.current) setIsSubmitting(false);
            }
        },
        [loadOverview]
    );

    const refresh = useCallback(() => {
        void loadOverview(true);
    }, [loadOverview]);

    return {
        activeTab,
        setActiveTab,
        year,
        setYear,
        month,
        setMonth,
        department,
        setDepartment,
        resetFilters,
        payload,
        isLoading,
        isRefreshing,
        error,
        isSubmitting,
        refresh,
        saveKpiDefinition,
        createTargetDraft,
        runVersionAction,
        submitBatchTargets,
        runBulkVersionAction,
    };
}
