"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type {
    CalendarViewMode,
    FinishedGoodOption,
    RunFormInput,
    SalesOrderOption,
    ScheduledRun,
    WorkCenterOption
} from "../types";
import {
    autoAllocateScheduleRuns,
    createScheduleRun,
    deleteScheduleRun,
    fetchCalendarWorkspace,
    postScheduleRun,
    saveRunIngredientAllocations,
    saveRunRouteAssignments,
    updateScheduleRun
} from "../services/calendar-api";
import {
    buildScheduleSummaryCsv,
    calculateAutoSyncHours,
    calculateRequiredMaterialKg
} from "../utils/calculations";

function formatDateYmd(d: Date): string {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
}

export function useCalendarOfSchedule(apiEndpoint = "/api/manufacturing/calendar-planning") {
    const todayStr = useMemo(() => formatDateYmd(new Date()), []);

    const [runs, setRuns] = useState<ScheduledRun[]>([]);
    const [products, setProducts] = useState<FinishedGoodOption[]>([]);
    const [workCenters, setWorkCenters] = useState<WorkCenterOption[]>([]);
    const [salesOrders, setSalesOrders] = useState<SalesOrderOption[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    // Navigation & filters
    const [viewMode, setViewMode] = useState<CalendarViewMode>("month");
    const [currentDate, setCurrentDate] = useState<Date>(() => new Date());
    const [selectedDate, setSelectedDate] = useState<string>(todayStr);
    const [selectedWorkCenterId, setSelectedWorkCenterId] = useState<number | "all">("all");

    // Add / Edit modal
    const [modalOpen, setModalOpen] = useState(false);
    const [editingRun, setEditingRun] = useState<ScheduledRun | null>(null);

    const loadWorkspace = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const payload = await fetchCalendarWorkspace(apiEndpoint);
            setRuns(Array.isArray(payload.runs) ? payload.runs : []);
            setProducts(Array.isArray(payload.products) ? payload.products : []);
            setWorkCenters(Array.isArray(payload.workCenters) ? payload.workCenters : []);
            setSalesOrders(Array.isArray(payload.salesOrders) ? payload.salesOrders : []);
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Failed to load schedule data";
            setError(msg);
            toast.error(msg);
        } finally {
            setLoading(false);
        }
    }, [apiEndpoint]);

    useEffect(() => {
        loadWorkspace();
    }, [loadWorkspace]);

    const productMap = useMemo(
        () => new Map<number, FinishedGoodOption>(products.map((p) => [p.id, p])),
        [products]
    );

    const workCenterMap = useMemo(
        () => new Map<number, WorkCenterOption>(workCenters.map((w) => [w.id, w])),
        [workCenters]
    );

    const soMap = useMemo(
        () => new Map<string, SalesOrderOption>(salesOrders.map((s) => [s.id, s])),
        [salesOrders]
    );

    const navigatePeriod = useCallback(
        (direction: -1 | 1) => {
            setCurrentDate((prev) => {
                const next = new Date(prev);
                if (viewMode === "month") {
                    next.setMonth(next.getMonth() + direction, 1);
                } else if (viewMode === "week") {
                    next.setDate(next.getDate() + direction * 7);
                } else {
                    next.setDate(next.getDate() + direction);
                    setSelectedDate(formatDateYmd(next));
                }
                return next;
            });
        },
        [viewMode]
    );

    const resetToToday = useCallback(() => {
        const now = new Date();
        setCurrentDate(now);
        setSelectedDate(formatDateYmd(now));
    }, []);

    const openAddModal = useCallback((dateStr?: string) => {
        if (dateStr) setSelectedDate(dateStr);
        setEditingRun(null);
        setModalOpen(true);
    }, []);

    const openEditModal = useCallback((run: ScheduledRun) => {
        setEditingRun(run);
        setModalOpen(true);
    }, []);

    const saveRun = useCallback(
        async (input: RunFormInput) => {
            const product = productMap.get(input.productId);
            const productCode = product?.code ?? `FG-${input.productId}`;
            const productName = product?.name ?? `Product #${input.productId}`;

            try {
                if (input.id) {
                    await updateScheduleRun(apiEndpoint, {
                        id: input.id,
                        date: input.date,
                        dueDate: input.dueDate,
                        productId: input.productId,
                        versionId: input.versionId,
                        targetQty: input.targetQty,
                        plannedHours: input.plannedHours,
                        hoursPerShift: input.hoursPerShift,
                        autoSyncHours: input.autoSyncHours
                    });
                    setRuns((prev) =>
                        prev.map((r) =>
                            r.id === input.id
                                ? {
                                      ...r,
                                      date: input.date,
                                      dueDate: input.dueDate,
                                      productId: input.productId,
                                      versionId: input.versionId,
                                      productCode,
                                      productName,
                                      targetQty: input.targetQty,
                                      plannedHours: input.plannedHours,
                                      hoursPerShift: input.hoursPerShift,
                                      autoSyncHours: input.autoSyncHours
                                  }
                                : r
                        )
                    );
                    toast.success(`Updated run for ${productCode}`);
                } else {
                    const res = await createScheduleRun(apiEndpoint, input);
                    const createdId = String(res.data?.schedule_run_id ?? Date.now());
                    const selectedVer = product?.activeVersions.find((v) => v.versionId === input.versionId);
                    const resolvedWcId =
                        selectedVer?.defaultWorkCenterId ?? workCenters[0]?.id ?? 1;
                    const newRun: ScheduledRun = {
                        id: createdId,
                        jobOrderNo: res.data?.run_code,
                        date: input.date,
                        dueDate: input.dueDate,
                        workCenterId: resolvedWcId,
                        shift: "Day Shift",
                        hoursPerShift: input.hoursPerShift,
                        productId: input.productId,
                        versionId: input.versionId,
                        productCode,
                        productName,
                        targetQty: input.targetQty,
                        plannedHours: input.plannedHours,
                        autoSyncHours: input.autoSyncHours,
                        allocatedKg: 0,
                        linkedSoId: null,
                        status: "Active"
                    };
                    setRuns((prev) => [newRun, ...prev]);
                    setSelectedDate(input.date);
                    toast.success(`Saved ${productCode} on ${input.date}`);
                }
                setModalOpen(false);
                setEditingRun(null);
            } catch (err) {
                toast.error(err instanceof Error ? err.message : "Failed to save schedule run");
            }
        },
        [apiEndpoint, productMap, workCenters]
    );

    const deleteRun = useCallback(
        async (runId: string) => {
            try {
                await deleteScheduleRun(apiEndpoint, runId);
                setRuns((prev) => prev.filter((r) => r.id !== runId));
                toast.success("Scheduled run removed");
            } catch (err) {
                toast.error(err instanceof Error ? err.message : "Failed to delete schedule run");
            }
        },
        [apiEndpoint]
    );

    const quickAdjustQty = useCallback(
        async (runId: string, delta: number) => {
            const target = runs.find((r) => r.id === runId);
            if (!target) return;
            const nextQty = Math.max(50, target.targetQty + delta);
            const product = productMap.get(target.productId);
            const nextHours = target.autoSyncHours
                ? calculateAutoSyncHours(nextQty, product?.stdUnitsPerHour ?? 100)
                : target.plannedHours;

            setRuns((prev) =>
                prev.map((r) =>
                    r.id === runId ? { ...r, targetQty: nextQty, plannedHours: nextHours } : r
                )
            );
            try {
                await updateScheduleRun(apiEndpoint, {
                    id: runId,
                    targetQty: nextQty,
                    plannedHours: nextHours
                });
                toast.success("Target quantity updated");
            } catch (err) {
                toast.error(err instanceof Error ? err.message : "Failed to update quantity");
                loadWorkspace();
            }
        },
        [apiEndpoint, loadWorkspace, productMap, runs]
    );

    const quickAdjustHours = useCallback(
        async (runId: string, delta: number) => {
            const target = runs.find((r) => r.id === runId);
            if (!target) return;
            const nextHours = Math.max(0.5, Math.min(24, Number((target.plannedHours + delta).toFixed(1))));

            setRuns((prev) =>
                prev.map((r) =>
                    r.id === runId ? { ...r, plannedHours: nextHours, autoSyncHours: false } : r
                )
            );
            try {
                await updateScheduleRun(apiEndpoint, {
                    id: runId,
                    plannedHours: nextHours,
                    autoSyncHours: false
                });
                toast.success("Planned hours updated");
            } catch (err) {
                toast.error(err instanceof Error ? err.message : "Failed to update hours");
                loadWorkspace();
            }
        },
        [apiEndpoint, loadWorkspace, runs]
    );

    const autoAllocateAll = useCallback(async () => {
        const remainingByProduct = new Map<number, number>();
        let shortStockCount = 0;

        const editableRuns = runs.filter((r) => r.status !== "Released");
        const updates = editableRuns.map((r) => {
            const prod = productMap.get(r.productId);
            if (!remainingByProduct.has(r.productId)) {
                remainingByProduct.set(r.productId, Math.max(0, Math.round(prod?.availableStockKg ?? 0)));
            }
            const avail = remainingByProduct.get(r.productId) ?? 0;
            const required = calculateRequiredMaterialKg(r.targetQty, prod);
            const granted = Math.min(required, avail);
            if (granted < required) shortStockCount += 1;
            remainingByProduct.set(r.productId, avail - granted);
            return { id: r.id, allocatedKg: granted };
        });

        const updateMap = new Map(updates.map((u) => [u.id, u.allocatedKg]));

        setRuns((prev) =>
            prev.map((r) => ({
                ...r,
                allocatedKg: updateMap.get(r.id) ?? r.allocatedKg
            }))
        );
        try {
            await autoAllocateScheduleRuns(apiEndpoint, updates);
            if (shortStockCount > 0) {
                toast.warning(
                    `Auto-allocated within available stock (${shortStockCount} run${shortStockCount > 1 ? "s" : ""} remain partial due to short inventory)`
                );
            } else {
                toast.success("Auto-allocated materials across all scheduled runs");
            }
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to auto-allocate materials");
            loadWorkspace();
        }
    }, [apiEndpoint, loadWorkspace, productMap, runs]);

    const updateRunAllocation = useCallback(
        async (runId: string, allocatedKg: number) => {
            const target = runs.find((r) => r.id === runId);
            if (!target) return;
            const prod = productMap.get(target.productId);
            const totalStock = Math.max(0, Math.round(prod?.availableStockKg ?? 0));
            const usedByOthers = runs
                .filter((r) => r.id !== runId && r.productId === target.productId)
                .reduce((sum, r) => sum + Math.max(0, Math.round(r.allocatedKg || 0)), 0);
            const maxAllowed = Math.max(0, totalStock - usedByOthers);
            const requested = Math.max(0, Math.round(Number(allocatedKg) || 0));

            if (requested > maxAllowed) {
                toast.warning(`Cannot allocate over available inventory (max ${maxAllowed.toLocaleString()} kg remaining)`);
                return;
            }

            setRuns((prev) => prev.map((r) => (r.id === runId ? { ...r, allocatedKg: requested } : r)));
            try {
                await updateScheduleRun(apiEndpoint, { id: runId, allocatedKg: requested });
                toast.success("Material allocation updated");
            } catch (err) {
                toast.error(err instanceof Error ? err.message : "Failed to update allocation");
                loadWorkspace();
            }
        },
        [apiEndpoint, loadWorkspace, productMap, runs]
    );

    const saveIngredientAllocations = useCallback(
        async (
            runId: string,
            allocations: { materialProductId: number; allocatedQty: number }[]
        ) => {
            const total = allocations.reduce((sum, a) => sum + Math.max(0, Math.round(a.allocatedQty)), 0);
            const record: Record<number, number> = {};
            for (const a of allocations) {
                record[a.materialProductId] = Math.max(0, Math.round(a.allocatedQty));
            }
            setRuns((prev) =>
                prev.map((r) =>
                    r.id === runId
                        ? { ...r, allocatedKg: total, ingredientAllocations: record }
                        : r
                )
            );
            try {
                await saveRunIngredientAllocations(apiEndpoint, runId, allocations);
                toast.success("BOM ingredient allocations saved");
            } catch (err) {
                toast.error(err instanceof Error ? err.message : "Failed to save BOM allocations");
                loadWorkspace();
            }
        },
        [apiEndpoint, loadWorkspace]
    );

    const saveRouteAssignments = useCallback(
        async (
            runId: string,
            assignments: { routeId: number; workCenterId: number }[]
        ) => {
            const record: Record<number, number> = {};
            for (const a of assignments) {
                record[a.routeId] = a.workCenterId;
            }
            const firstWcId = assignments[0]?.workCenterId;
            setRuns((prev) =>
                prev.map((r) =>
                    r.id === runId
                        ? {
                              ...r,
                              routeWorkCenters: record,
                              ...(firstWcId ? { workCenterId: firstWcId } : {})
                          }
                        : r
                )
            );
            try {
                await saveRunRouteAssignments(apiEndpoint, runId, assignments);
                toast.success("Work center assignments saved");
            } catch (err) {
                toast.error(err instanceof Error ? err.message : "Failed to save work center assignments");
                loadWorkspace();
            }
        },
        [apiEndpoint, loadWorkspace]
    );

    const reassignMachine = useCallback(
        async (runId: string, workCenterId: number) => {
            const wcName = workCenterMap.get(workCenterId)?.name ?? `Line #${workCenterId}`;
            setRuns((prev) => prev.map((r) => (r.id === runId ? { ...r, workCenterId } : r)));
            try {
                await updateScheduleRun(apiEndpoint, { id: runId, workCenterId });
                toast.success(`Reassigned run to ${wcName}`);
            } catch (err) {
                toast.error(err instanceof Error ? err.message : "Failed to reassign work center");
                loadWorkspace();
            }
        },
        [apiEndpoint, loadWorkspace, workCenterMap]
    );

    const assignSalesOrder = useCallback(
        async (runId: string, soId: string | null) => {
            setRuns((prev) => prev.map((r) => (r.id === runId ? { ...r, linkedSoId: soId } : r)));
            try {
                await updateScheduleRun(apiEndpoint, { id: runId, linkedSoId: soId });
                if (soId) {
                    const soNo = soMap.get(soId)?.orderNo ?? soId;
                    toast.success(`Linked run to ${soNo}`);
                } else {
                    toast.success("Run designated as Buffer Stock");
                }
            } catch (err) {
                toast.error(err instanceof Error ? err.message : "Failed to update Sales Order link");
                loadWorkspace();
            }
        },
        [apiEndpoint, loadWorkspace, soMap]
    );

    const postRun = useCallback(
        async (runId: string) => {
            try {
                await postScheduleRun(apiEndpoint, runId);
                toast.success("Schedule run posted and locked. Planning stock updated.");
                await loadWorkspace();
            } catch (err) {
                toast.error(err instanceof Error ? err.message : "Failed to post schedule run");
            }
        },
        [apiEndpoint, loadWorkspace]
    );

    const exportSummaryCsv = useCallback(() => {
        const csv = buildScheduleSummaryCsv(runs, workCenterMap, soMap);
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "VOS_Schedule_Summary.csv";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        toast.success("Exported VOS_Schedule_Summary.csv");
    }, [runs, workCenterMap, soMap]);

    return {
        runs,
        products,
        workCenters,
        salesOrders,
        productMap,
        workCenterMap,
        soMap,
        loading,
        error,
        reload: loadWorkspace,
        viewMode,
        setViewMode,
        currentDate,
        setCurrentDate,
        selectedDate,
        setSelectedDate,
        selectedWorkCenterId,
        setSelectedWorkCenterId,
        navigatePeriod,
        resetToToday,
        modalOpen,
        setModalOpen,
        editingRun,
        openAddModal,
        openEditModal,
        saveRun,
        deleteRun,
        quickAdjustQty,
        quickAdjustHours,
        autoAllocateAll,
        updateRunAllocation,
        saveIngredientAllocations,
        saveRouteAssignments,
        reassignMachine,
        assignSalesOrder,
        postRun,
        exportSummaryCsv
    };
}
