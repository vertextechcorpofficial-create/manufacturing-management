"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
    JobCostDetailResponse,
    JobCostRegisterItem,
    MaterialReturnPreviewData,
} from "../types";
import { generateIdempotencyKey } from "../utils/formatting";

const API_BASE =
    "/api/manufacturing/overview-and-planning/job-costing/job-cost-and-close";

export function useJobCostAndClose() {
    const [allRegisterItems, setAllRegisterItems] = useState<JobCostRegisterItem[]>([]);
    const [registerLoading, setRegisterLoading] = useState(true);
    const [registerError, setRegisterError] = useState<string | null>(null);

    const [search, setSearch] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [readinessFilter, setReadinessFilter] = useState("all");
    const [selectedJobId, setSelectedJobId] = useState<number | null>(null);

    const [detail, setDetail] = useState<JobCostDetailResponse | null>(null);
    const [detailLoading, setDetailLoading] = useState(false);
    const [detailError, setDetailError] = useState<string | null>(null);

    const [actionLoading, setActionLoading] = useState(false);
    const [actionFeedback, setActionFeedback] = useState<{
        type: "success" | "error";
        message: string;
    } | null>(null);

    const detailCacheRef = useRef<Map<number, JobCostDetailResponse>>(new Map());
    const registerAbortRef = useRef<AbortController | null>(null);
    const detailAbortRef = useRef<AbortController | null>(null);

    // 300ms debounce for search input
    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(search);
        }, 300);
        return () => clearTimeout(timer);
    }, [search]);

    // Instant client-side filtering without re-fetching
    const register = useMemo(() => {
        const q = debouncedSearch.trim().toLowerCase();
        const readiness = readinessFilter.trim().toLowerCase();
        return allRegisterItems.filter((item) => {
            if (q) {
                const match =
                    item.jobOrderNo.toLowerCase().includes(q) ||
                    item.productName.toLowerCase().includes(q) ||
                    item.productCode.toLowerCase().includes(q);
                if (!match) return false;
            }
            if (readiness && readiness !== "all") {
                if (item.readiness.toLowerCase() !== readiness) return false;
            }
            return true;
        });
    }, [allRegisterItems, debouncedSearch, readinessFilter]);

    const loadRegister = useCallback(async () => {
        registerAbortRef.current?.abort();
        const controller = new AbortController();
        registerAbortRef.current = controller;

        setRegisterLoading(true);
        setRegisterError(null);
        try {
            const res = await fetch(API_BASE, {
                cache: "no-store",
                signal: controller.signal,
            });
            const json = (await res.json()) as {
                success?: boolean;
                data?: JobCostRegisterItem[];
                error?: string;
            };
            if (!res.ok || !json.success) {
                throw new Error(json.error || "Failed to load job cost register.");
            }
            const items = json.data ?? [];
            setAllRegisterItems(items);
            setSelectedJobId((prev) =>
                prev && items.some((i) => i.jobOrderId === prev) ? prev : null
            );
        } catch (err) {
            if (err instanceof DOMException && err.name === "AbortError") return;
            setRegisterError(
                err instanceof Error ? err.message : "Failed to load register."
            );
        } finally {
            if (!controller.signal.aborted) {
                setRegisterLoading(false);
            }
        }
    }, []);

    const loadDetail = useCallback(
        async (jobOrderId: number | null, options?: { bypassCache?: boolean }) => {
            detailAbortRef.current?.abort();

            if (!jobOrderId) {
                setDetail(null);
                setDetailLoading(false);
                return;
            }

            if (!options?.bypassCache) {
                const cached = detailCacheRef.current.get(jobOrderId);
                if (cached) {
                    setDetail(cached);
                    setDetailError(null);
                    setDetailLoading(false);
                    return;
                }
            }

            const controller = new AbortController();
            detailAbortRef.current = controller;

            setDetail(null);
            setDetailLoading(true);
            setDetailError(null);
            try {
                const res = await fetch(`${API_BASE}/${jobOrderId}`, {
                    cache: "no-store",
                    signal: controller.signal,
                });
                const json = (await res.json()) as {
                    success?: boolean;
                    data?: JobCostDetailResponse;
                    error?: string;
                };
                if (!res.ok || !json.success || !json.data) {
                    throw new Error(json.error || "Failed to load job cost details.");
                }
                detailCacheRef.current.set(jobOrderId, json.data);
                setDetail(json.data);
            } catch (err) {
                if (err instanceof DOMException && err.name === "AbortError") return;
                setDetailError(
                    err instanceof Error ? err.message : "Failed to load job details."
                );
            } finally {
                if (!controller.signal.aborted) {
                    setDetailLoading(false);
                }
            }
        },
        []
    );

    useEffect(() => {
        void loadRegister();
        return () => {
            registerAbortRef.current?.abort();
            detailAbortRef.current?.abort();
        };
    }, [loadRegister]);

    useEffect(() => {
        void loadDetail(selectedJobId);
    }, [selectedJobId, loadDetail]);

    const previewMaterialReturn = useCallback(
        async (jobOrderId: number): Promise<MaterialReturnPreviewData | null> => {
            setActionLoading(true);
            setActionFeedback(null);
            try {
                const res = await fetch(`${API_BASE}/${jobOrderId}/material-return`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ mode: "preview" }),
                });
                const json = (await res.json()) as {
                    success?: boolean;
                    data?: MaterialReturnPreviewData;
                    error?: string;
                };
                if (!res.ok || !json.success || !json.data) {
                    throw new Error(json.error || "Failed to preview material return.");
                }
                return json.data;
            } catch (err) {
                setActionFeedback({
                    type: "error",
                    message:
                        err instanceof Error ? err.message : "Material return preview failed.",
                });
                return null;
            } finally {
                setActionLoading(false);
            }
        },
        []
    );

    const confirmMaterialReturn = useCallback(
        async (jobOrderId: number, reservationIds?: number[]): Promise<boolean> => {
            setActionLoading(true);
            setActionFeedback(null);
            try {
                const res = await fetch(`${API_BASE}/${jobOrderId}/material-return`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ mode: "confirm", reservationIds }),
                });
                const json = (await res.json()) as {
                    success?: boolean;
                    error?: string;
                };
                if (!res.ok || !json.success) {
                    throw new Error(json.error || "Failed to confirm material return.");
                }
                detailCacheRef.current.delete(jobOrderId);
                setActionFeedback({
                    type: "success",
                    message: "Unused materials returned to Main Store and WIP reconciled.",
                });
                await Promise.all([
                    loadRegister(),
                    loadDetail(jobOrderId, { bypassCache: true }),
                ]);
                return true;
            } catch (err) {
                setActionFeedback({
                    type: "error",
                    message:
                        err instanceof Error ? err.message : "Material return failed.",
                });
                return false;
            } finally {
                setActionLoading(false);
            }
        },
        [loadRegister, loadDetail]
    );

    const closeJobOrder = useCallback(
        async (jobOrderId: number, remarks?: string): Promise<boolean> => {
            setActionLoading(true);
            setActionFeedback(null);
            try {
                const idempotencyKey = generateIdempotencyKey(jobOrderId);
                const res = await fetch(`${API_BASE}/${jobOrderId}/close`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ idempotencyKey, remarks }),
                });
                const json = (await res.json()) as {
                    success?: boolean;
                    error?: string;
                };
                if (!res.ok || !json.success) {
                    throw new Error(json.error || "Unable to close job order.");
                }
                detailCacheRef.current.delete(jobOrderId);
                setActionFeedback({
                    type: "success",
                    message: "Job order closed and recorded in Close History.",
                });
                await Promise.all([
                    loadRegister(),
                    loadDetail(jobOrderId, { bypassCache: true }),
                ]);
                return true;
            } catch (err) {
                setActionFeedback({
                    type: "error",
                    message:
                        err instanceof Error ? err.message : "Failed to close job order.",
                });
                return false;
            } finally {
                setActionLoading(false);
            }
        },
        [loadRegister, loadDetail]
    );

    const refresh = useCallback(() => {
        detailCacheRef.current.clear();
        return Promise.all([
            loadRegister(),
            selectedJobId
                ? loadDetail(selectedJobId, { bypassCache: true })
                : Promise.resolve(),
        ]);
    }, [loadRegister, loadDetail, selectedJobId]);

    return {
        register,
        registerLoading,
        registerError,
        search,
        setSearch,
        readinessFilter,
        setReadinessFilter,
        selectedJobId,
        setSelectedJobId,
        detail,
        detailLoading,
        detailError,
        actionLoading,
        actionFeedback,
        setActionFeedback,
        refresh,
        previewMaterialReturn,
        confirmMaterialReturn,
        closeJobOrder,
    };
}
