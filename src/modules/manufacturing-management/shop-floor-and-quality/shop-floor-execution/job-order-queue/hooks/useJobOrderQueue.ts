"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useTimeZone } from "@/providers/TimeZoneProvider";
import { fetchProductionQueue, runOrderWorkflowAction } from "../../shared/services/terminal-api";
import type { BranchOption, QueueJobOrderItem } from "../../shared/types";
import { dash } from "../../shared/labels";
import {
    displayJobOrderStatus,
    isJobOrderStatus,
    JOB_ORDER_STATUS,
    SHOP_FLOOR_QUEUE_STATUSES,
} from "../../shared/job-order-status";

export function useJobOrderQueue(initialSearch = "") {
    const { timeZone } = useTimeZone();
    const [queue, setQueue] = useState<QueueJobOrderItem[]>([]);
    const [branches, setBranches] = useState<BranchOption[]>([]);
    const [activeOperatorCount, setActiveOperatorCount] = useState<number | null>(null);

    const [isInitialLoading, setIsInitialLoading] = useState(true);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [actionLoadingId, setActionLoadingId] = useState<number | null>(null);
    const hasLoadedRef = useRef(false);
    const abortRef = useRef<AbortController | null>(null);

    // Filter state
    const [searchQuery, setSearchQuery] = useState(initialSearch);
    const [statusFilter, setStatusFilter] = useState("All");
    const [productFilter, setProductFilter] = useState("All");
    const [customerFilter, setCustomerFilter] = useState("All");
    const [branchFilter, setBranchFilter] = useState("All");

    const loadQueue = useCallback(async (silent = false) => {
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        if (!silent) {
            if (hasLoadedRef.current) setIsRefreshing(true);
            else setIsInitialLoading(true);
        }

        try {
            const res = await fetchProductionQueue(controller.signal);
            if (controller.signal.aborted) return;
            hasLoadedRef.current = true;
            setQueue(res.queue || []);
            setBranches(res.branches || []);
            setActiveOperatorCount(Number.isFinite(res.activeOperatorCount) ? res.activeOperatorCount : null);
        } catch (err) {
            if (controller.signal.aborted) return;
            if (!silent) {
                toast.error(err instanceof Error ? err.message : "Unable to load production queue.");
            }
        } finally {
            if (!controller.signal.aborted) {
                setIsInitialLoading(false);
                setIsRefreshing(false);
            }
        }
    }, []);

    useEffect(() => {
        void loadQueue(false);
        return () => abortRef.current?.abort();
    }, [loadQueue]);

    const statusOptions = useMemo(
        () => [
            { value: "All", label: "All Statuses" },
            ...SHOP_FLOOR_QUEUE_STATUSES.map((s) => ({
                value: s,
                label: displayJobOrderStatus(s),
            })),
        ],
        []
    );

    const productOptions = useMemo(() => {
        const map = new Map<string, string>();
        for (const jo of queue) {
            const key = String(jo.product_id);
            if (!map.has(key)) {
                map.set(key, dash(jo.product_description));
            }
        }
        return [
            { value: "All", label: "All Products" },
            ...[...map.entries()]
                .map(([value, label]) => ({ value, label }))
                .sort((a, b) => a.label.localeCompare(b.label)),
        ];
    }, [queue]);

    const customerOptions = useMemo(() => {
        const map = new Map<string, string>();
        for (const jo of queue) {
            for (const so of jo.sales_orders || []) {
                const code = String(so.customer_code || "").trim();
                if (!code || map.has(code)) continue;
                map.set(code, String(so.customer_name || "").trim() || code);
            }
        }
        return [
            { value: "All", label: "All Customers" },
            ...[...map.entries()]
                .map(([value, label]) => ({ value, label }))
                .sort((a, b) => a.label.localeCompare(b.label)),
        ];
    }, [queue]);

    const branchOptions = useMemo(
        () => [
            { value: "All", label: "All Branches" },
            ...branches.map((b) => ({
                value: String(b.id),
                label: dash(b.branch_name),
            })),
        ],
        [branches]
    );

    const filteredQueue = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return queue
            .filter((jo) => {
                if (statusFilter !== "All" && !isJobOrderStatus(jo.status, statusFilter as never)) return false;
                if (productFilter !== "All" && String(jo.product_id) !== productFilter) return false;
                if (branchFilter !== "All" && String(jo.branch_id ?? "") !== branchFilter) return false;
                if (customerFilter !== "All") {
                    const matchesCustomer = (jo.sales_orders || []).some(
                        (so) => String(so.customer_code || "").trim() === customerFilter
                    );
                    if (!matchesCustomer) return false;
                }
                if (q) {
                    const hay = [
                        jo.job_order_no,
                        jo.jo_id,
                        jo.product_description || "",
                        jo.version_name || "",
                        jo.status || "",
                        ...(jo.sales_orders || []).map((so) => `${so.order_no} ${so.customer_name || ""}`),
                    ]
                        .join(" ")
                        .toLowerCase();
                    if (!hay.includes(q)) return false;
                }
                return true;
            })
            .sort((a, b) => {
                const aTime = a.created_at ? Date.parse(a.created_at.replace(" ", "T")) : Number.NaN;
                const bTime = b.created_at ? Date.parse(b.created_at.replace(" ", "T")) : Number.NaN;
                if (Number.isFinite(aTime) && Number.isFinite(bTime) && aTime !== bTime) {
                    return bTime - aTime;
                }
                return Number(b.job_order_id || b.order_id || 0) - Number(a.job_order_id || a.order_id || 0);
            });
    }, [queue, searchQuery, statusFilter, productFilter, customerFilter, branchFilter]);

    const secondaryFilterCount = [
        productFilter !== "All",
        customerFilter !== "All",
        branchFilter !== "All",
    ].filter(Boolean).length;

    const hasActiveFilters = searchQuery.trim().length > 0 || statusFilter !== "All" || secondaryFilterCount > 0;

    const clearFilters = useCallback(() => {
        setSearchQuery("");
        setStatusFilter("All");
        setProductFilter("All");
        setCustomerFilter("All");
        setBranchFilter("All");
    }, []);

    const metrics = useMemo(() => {
        const inProd = queue.filter((jo) => isJobOrderStatus(jo.status, JOB_ORDER_STATUS.IN_PRODUCTION));
        let completedSteps = 0;
        let totalSteps = 0;
        for (const jo of inProd) {
            for (const step of jo.routing_tasks || []) {
                totalSteps += 1;
                if (["completed", "done", "closed"].includes(String(step.status || "").trim().toLowerCase())) {
                    completedSteps += 1;
                }
            }
        }
        return {
            inProductionCount: inProd.length,
            activeOperatorCount,
            completedSteps,
            totalSteps,
        };
    }, [queue, activeOperatorCount]);

    const executeWorkflow = useCallback(
        async (
            jobOrderId: number,
            action:
                | "initialize"
                | "start-production"
                | "place-on-hold"
                | "resume-production"
                | "complete-production"
                | "terminate-production",
            input?: { remarks?: string; resolutionRemarks?: string; evidenceFile?: File | null }
        ): Promise<boolean> => {
            setActionLoadingId(jobOrderId);
            try {
                await runOrderWorkflowAction(jobOrderId, {
                    action,
                    remarks: input?.remarks,
                    resolutionRemarks: input?.resolutionRemarks,
                    evidenceFile: input?.evidenceFile,
                });
                toast.success("Production order updated successfully.");
                await loadQueue(true);
                return true;
            } catch (err) {
                toast.error(err instanceof Error ? err.message : "Unable to update production order.");
                return false;
            } finally {
                setActionLoadingId(null);
            }
        },
        [loadQueue]
    );

    return {
        queue,
        filteredQueue,
        branches,
        timeZone,
        metrics,
        isInitialLoading,
        isRefreshing,
        actionLoadingId,
        searchQuery,
        setSearchQuery,
        statusFilter,
        setStatusFilter,
        productFilter,
        setProductFilter,
        customerFilter,
        setCustomerFilter,
        branchFilter,
        setBranchFilter,
        statusOptions,
        productOptions,
        customerOptions,
        branchOptions,
        secondaryFilterCount,
        hasActiveFilters,
        clearFilters,
        refreshQueue: () => void loadQueue(false),
        executeWorkflow,
    };
}
