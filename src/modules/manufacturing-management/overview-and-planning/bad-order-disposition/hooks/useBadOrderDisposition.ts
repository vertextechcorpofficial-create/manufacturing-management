"use client";

import { useCallback, useEffect, useState } from "react";
import type {
    ActionFeedback,
    BadOrderDetailResponse,
    BadOrderQueueItem,
    BadOrderSourceType,
    DispositionAction,
    DispositionLotAllocationInput,
    QueueFilterMeta,
    QueueFilters,
    SelectedTarget,
} from "../types";

const API_BASE = "/api/manufacturing/overview-and-planning/bad-order-disposition";

const DEFAULT_FILTERS: QueueFilters = {
    search: "",
    sourceType: "all",
    productId: "all",
    branchId: "all",
    status: "all",
    dateFrom: "",
};

export function useBadOrderDisposition() {
    const [filters, setFilters] = useState<QueueFilters>(DEFAULT_FILTERS);
    const [items, setItems] = useState<BadOrderQueueItem[]>([]);
    const [meta, setMeta] = useState<QueueFilterMeta>({ products: [], branches: [] });
    const [queueLoading, setQueueLoading] = useState(true);
    const [queueError, setQueueError] = useState<string | null>(null);

    const [selected, setSelected] = useState<SelectedTarget | null>(null);
    const [detail, setDetail] = useState<BadOrderDetailResponse | null>(null);
    const [detailLoading, setDetailLoading] = useState(false);
    const [detailError, setDetailError] = useState<string | null>(null);

    const [actionLoading, setActionLoading] = useState(false);
    const [actionFeedback, setActionFeedback] = useState<ActionFeedback | null>(null);

    const fetchQueue = useCallback(async (active: QueueFilters) => {
        setQueueLoading(true);
        setQueueError(null);
        try {
            const params = new URLSearchParams();
            if (active.search.trim()) params.set("search", active.search.trim());
            if (active.sourceType !== "all") params.set("sourceType", active.sourceType);
            if (active.productId !== "all") params.set("productId", active.productId);
            if (active.branchId !== "all") params.set("branchId", active.branchId);
            if (active.status !== "all") params.set("status", active.status);
            if (active.dateFrom) params.set("dateFrom", active.dateFrom);

            const res = await fetch(`${API_BASE}?${params.toString()}`, { cache: "no-store" });
            const json = (await res.json().catch(() => ({}))) as {
                success?: boolean;
                data?: BadOrderQueueItem[];
                meta?: QueueFilterMeta;
                error?: string;
            };
            if (!res.ok || !json.success) {
                throw new Error(json.error || `Failed to load queue (HTTP ${res.status})`);
            }
            setItems(Array.isArray(json.data) ? json.data : []);
            if (json.meta) setMeta(json.meta);
        } catch (error) {
            setQueueError(error instanceof Error ? error.message : "Failed to load queue.");
        } finally {
            setQueueLoading(false);
        }
    }, []);

    const fetchDetail = useCallback(async (target: SelectedTarget) => {
        setDetailLoading(true);
        setDetailError(null);
        try {
            const res = await fetch(
                `${API_BASE}/${target.sourceType}/${target.sourceDetailId}`,
                { cache: "no-store" }
            );
            const json = (await res.json().catch(() => ({}))) as {
                success?: boolean;
                data?: BadOrderDetailResponse;
                error?: string;
            };
            if (!res.ok || !json.success || !json.data) {
                throw new Error(json.error || `Failed to load details (HTTP ${res.status})`);
            }
            setDetail(json.data);
        } catch (error) {
            setDetailError(error instanceof Error ? error.message : "Failed to load details.");
        } finally {
            setDetailLoading(false);
        }
    }, []);

    useEffect(() => {
        const timer = setTimeout(() => {
            void fetchQueue(filters);
        }, 200);
        return () => clearTimeout(timer);
    }, [filters, fetchQueue]);

    useEffect(() => {
        if (selected) {
            void fetchDetail(selected);
        } else {
            setDetail(null);
            setDetailError(null);
        }
    }, [selected, fetchDetail]);

    const refresh = useCallback(async () => {
        await fetchQueue(filters);
        if (selected) {
            await fetchDetail(selected);
        }
    }, [fetchQueue, fetchDetail, filters, selected]);

    const commitDisposition = useCallback(
        async (payload: {
            sourceType: BadOrderSourceType;
            sourceReferenceId: number;
            sourceDetailId: number;
            action: DispositionAction;
            quantity: number;
            reworkRouteIds?: number[];
            targetBranchId?: number | null;
            targetMmLotId?: number | null;
            targetBatchNo?: string | null;
            targetManufacturingDate?: string | null;
            targetExpiryDate?: string | null;
            allocations?: DispositionLotAllocationInput[];
            rejectionReasonId?: number | null;
            remarks?: string;
            idempotencyKey: string;
        }) => {
            setActionLoading(true);
            setActionFeedback(null);
            try {
                const res = await fetch(`${API_BASE}/dispose`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(payload),
                });
                const json = (await res.json().catch(() => ({}))) as {
                    success?: boolean;
                    message?: string;
                    error?: string;
                    data?: BadOrderDetailResponse;
                };
                if (!res.ok || !json.success) {
                    if (json.data) setDetail(json.data);
                    setActionFeedback({
                        type: "error",
                        message: json.error || "Failed to commit disposition.",
                    });
                    return false;
                }
                if (json.data) setDetail(json.data);
                setActionFeedback({
                    type: "success",
                    message: json.message || "Disposition committed.",
                });
                await fetchQueue(filters);
                return true;
            } catch (error) {
                setActionFeedback({
                    type: "error",
                    message:
                        error instanceof Error ? error.message : "Failed to commit disposition.",
                });
                return false;
            } finally {
                setActionLoading(false);
            }
        },
        [fetchQueue, filters]
    );

    const resetFilters = useCallback(() => {
        setFilters(DEFAULT_FILTERS);
    }, []);

    return {
        filters,
        setFilters,
        resetFilters,
        items,
        meta,
        queueLoading,
        queueError,
        selected,
        setSelected,
        detail,
        detailLoading,
        detailError,
        actionLoading,
        actionFeedback,
        setActionFeedback,
        refresh,
        commitDisposition,
    };
}
