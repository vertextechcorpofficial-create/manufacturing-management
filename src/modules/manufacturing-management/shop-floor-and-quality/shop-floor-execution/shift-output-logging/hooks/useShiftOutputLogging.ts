"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { v4 as uuidv4 } from "uuid";
import { toast } from "sonner";
import { useTimeZone } from "@/providers/TimeZoneProvider";
import {
    cancelPendingShift,
    discardShiftDraft,
    fetchJobOrderDetail,
    fetchProductionQueue,
    fetchShiftWorkspace,
    resumePendingShift,
    runOrderWorkflowAction,
    saveShiftDraft,
    submitShiftOutputLog,
} from "../../shared/services/terminal-api";
import type {
    JobOrderDetail,
    JobOrderMaterialSummary,
    OperatorUser,
    ProductionStep,
    QueueJobOrderItem,
    RecoverableShiftData,
    RejectionReasonOption,
    SavedShiftDraftData,
    ShiftMaterialLine,
    ShiftReservationRow,
    StatusHistoryItem,
    StepOperatorRecord,
    SubmittedShiftRecord,
    WorkCenterInfo,
} from "../../shared/types";
import { buildTerminalHref, dash, getTodayInZone, TERMINAL_ROUTES } from "../../shared/labels";
import { isJobOrderStatus, JOB_ORDER_STATUS } from "../../shared/job-order-status";

function round6(val: number): number {
    return Math.round(val * 1_000_000) / 1_000_000;
}

function flattenMaterialLines(lines: ShiftMaterialLine[]): ShiftReservationRow[] {
    const rows: ShiftReservationRow[] = [];
    for (const line of lines) {
        const resList = Array.isArray(line.reservations) ? line.reservations : [];
        const activeRes = resList.filter((r) => {
            const st = String(r.reservation_status || "").trim().toUpperCase();
            return ["WIP", "HARD", "PARTIAL", "CONSUMED"].includes(st) || Number(r.remaining_wip_quantity || 0) > 0;
        });

        for (const r of activeRes) {
            const resId = Number(r.reservation_id || r.jo_materials_reservation_id || r.id || 0) || null;
            const joMatId = Number(line.jo_material_id || 0);
            const key = `${joMatId}:${resId ?? String(r.batch_no || "lot")}`;
            const tolRaw = line.material_consumption_variance_tolerance_pct;
            const tolerancePct =
                tolRaw !== undefined && tolRaw !== null && tolRaw !== "" && Number.isFinite(Number(tolRaw))
                    ? Number(tolRaw)
                    : null;

            rows.push({
                key,
                jo_material_id: joMatId,
                reservation_id: resId,
                product_id: Number(line.product_id || 0),
                product_description: line.product_description ?? null,
                inventory_policy: line.inventory_policy || "FEFO",
                uom_id: line.uom_id ? Number(line.uom_id) : Number(r.uom_id || 0) || null,
                unit_shortcut: String(line.unit_shortcut || r.unit_shortcut || ""),
                mm_lot_id: Number(r.mm_lot_id || 0) || null,
                mm_lot_name: (r.mm_lot_name as string) || (r.storage_lot_name as string) || null,
                inventory_lot_id: Number(r.inventory_lot_id || 0) || null,
                batch_no: (r.batch_no as string) || null,
                reservation_status: (r.reservation_status as string) || null,
                allocated_quantity: Number(line.allocated_quantity ?? line.required_quantity ?? 0),
                reserved_quantity: Number(r.reserved_quantity || 0),
                issued_to_wip_quantity: Number(r.issued_to_wip_quantity || 0),
                actual_used_quantity: Number(r.actual_used_quantity || 0),
                remaining_wip_quantity: Number(r.remaining_wip_quantity ?? r.staged_quantity ?? 0),
                tolerance_pct: tolerancePct,
                actual_qty: "0",
                candidate_lots: line.candidate_lots || [],
            });
        }
    }
    return rows;
}

export function useShiftOutputLogging(
    initialJobOrderId: number | null,
    initialJobOrderNo: string | null
) {
    const router = useRouter();
    const { timeZone } = useTimeZone();
    const [queue, setQueue] = useState<QueueJobOrderItem[]>([]);
    const [selectedJoId, setSelectedJoId] = useState<number | null>(initialJobOrderId);
    const [detail, setDetail] = useState<JobOrderDetail | null>(null);
    const [steps, setSteps] = useState<ProductionStep[]>([]);
    const [operators, setOperators] = useState<StepOperatorRecord[]>([]);
    const [users, setUsers] = useState<OperatorUser[]>([]);
    const [materialLines, setMaterialLines] = useState<ShiftMaterialLine[]>([]);
    const [reservationRows, setReservationRows] = useState<ShiftReservationRow[]>([]);
    const [rejectionReasons, setRejectionReasons] = useState<RejectionReasonOption[]>([]);
    const [savedDraft, setSavedDraft] = useState<SavedShiftDraftData | null>(null);
    const [recoverableSessions, setRecoverableSessions] = useState<RecoverableShiftData[]>([]);
    const [submittedShifts, setSubmittedShifts] = useState<SubmittedShiftRecord[]>([]);
    const [statusHistory, setStatusHistory] = useState<StatusHistoryItem[]>([]);
    const [workCenters, setWorkCenters] = useState<WorkCenterInfo[]>([]);
    const [detailMaterials, setDetailMaterials] = useState<JobOrderMaterialSummary[]>([]);

    const [isInitialLoading, setIsInitialLoading] = useState(true);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [savingDraft, setSavingDraft] = useState(false);
    const [discardingDraft, setDiscardingDraft] = useState(false);
    const [submittingShift, setSubmittingShift] = useState(false);
    const [completingProduction, setCompletingProduction] = useState(false);
    const [recoveryBusy, setRecoveryBusy] = useState(false);
    const [submittedSuccess, setSubmittedSuccess] = useState(false);

    // Shift form fields
    const [sessionKey, setSessionKey] = useState(() => uuidv4());
    const [shiftName, setShiftName] = useState("Shift 1 - Day");
    const [productionDay, setProductionDay] = useState("1");
    const [productionDateOverride, setProductionDateOverride] = useState<string | null>(null);
    const productionDate = productionDateOverride ?? getTodayInZone(timeZone);
    const setProductionDate = useCallback((value: string) => {
        setProductionDateOverride(value);
    }, []);
    const [goodQty, setGoodQty] = useState("");
    const [rejectedQty, setRejectedQty] = useState("0");
    const [selectedReasonId, setSelectedReasonId] = useState("");
    const [rejectionRemarks, setRejectionRemarks] = useState("");
    const [sessionRemarks, setSessionRemarks] = useState("");
    const [varianceReason, setVarianceReason] = useState("");
    const [approveVariance, setApproveVariance] = useState(false);
    const [evidenceFiles, setEvidenceFiles] = useState<File[]>([]);
    const [actualQtyMap, setActualQtyMap] = useState<Record<string, string>>({});
    const manuallyEditedRef = useRef<Set<string>>(new Set());

    const hasLoadedRef = useRef(false);
    const abortRef = useRef<AbortController | null>(null);
    const reqIdRef = useRef(0);
    const skipNextEffectForIdRef = useRef<number | null>(null);

    const loadWorkspace = useCallback(
        async (targetJoId: number | null, silent = false) => {
            abortRef.current?.abort();
            const controller = new AbortController();
            abortRef.current = controller;
            const reqId = ++reqIdRef.current;

            if (!silent) {
                if (hasLoadedRef.current) setIsRefreshing(true);
                else setIsInitialLoading(true);
            }

            try {
                const queuePromise = fetchProductionQueue(controller.signal);
                const detailPromise = targetJoId ? fetchJobOrderDetail(targetJoId, controller.signal) : Promise.resolve(null);
                const shiftPromise = targetJoId ? fetchShiftWorkspace(targetJoId, controller.signal) : Promise.resolve(null);

                const [queueRes, detailInit, shiftInit] = await Promise.all([
                    queuePromise,
                    detailPromise,
                    shiftPromise,
                ]);
                if (reqId !== reqIdRef.current || controller.signal.aborted) return;

                const nextQueue = queueRes.queue || [];
                setQueue(nextQueue);

                let resolvedId = targetJoId;
                if (!resolvedId && nextQueue.length > 0) {
                    const byNo = initialJobOrderNo
                        ? nextQueue.find((j) => j.job_order_no === initialJobOrderNo || j.jo_id === initialJobOrderNo)
                        : null;
                    const activeFirst = nextQueue.find((j) =>
                        isJobOrderStatus(j.status, JOB_ORDER_STATUS.IN_PRODUCTION)
                    );
                    const picked = byNo || activeFirst || nextQueue[0];
                    resolvedId = picked ? picked.job_order_id || picked.order_id : null;
                    if (resolvedId) {
                        skipNextEffectForIdRef.current = resolvedId;
                        setSelectedJoId(resolvedId);
                    }
                }

                let detailRes = detailInit;
                let shiftRes = shiftInit;
                if (resolvedId && (!detailRes || !shiftRes)) {
                    [detailRes, shiftRes] = await Promise.all([
                        detailRes ? Promise.resolve(detailRes) : fetchJobOrderDetail(resolvedId, controller.signal),
                        shiftRes ? Promise.resolve(shiftRes) : fetchShiftWorkspace(resolvedId, controller.signal),
                    ]);
                }

                if (reqId !== reqIdRef.current || controller.signal.aborted) return;

                if (detailRes) {
                    hasLoadedRef.current = true;
                    setDetail(detailRes.jobOrder);
                    setDetailMaterials(detailRes.materials || []);
                    setSteps([...(detailRes.jobOrder.routing_tasks || [])].sort((a, b) => a.sequence_order - b.sequence_order));
                    setOperators(detailRes.operators?.data || []);
                    setUsers(detailRes.users || []);
                }
                if (shiftRes) {
                    const lines = shiftRes.materials || [];
                    setMaterialLines(lines);
                    setReservationRows(flattenMaterialLines(lines));
                    setRejectionReasons(shiftRes.rejectionReasons || []);
                    setSavedDraft(shiftRes.draft ?? null);
                    setRecoverableSessions(shiftRes.recoverableSessions || []);
                    setSubmittedShifts(shiftRes.submittedShifts || []);
                    setStatusHistory(shiftRes.statusHistory || []);
                    setWorkCenters(shiftRes.workCenters || []);

                    const existingDays = new Set(
                        (shiftRes.submittedShifts || [])
                            .map((s) => s.productionDate)
                            .filter((d): d is string => Boolean(d))
                    );
                    setProductionDay(String(Math.max(1, existingDays.size + 1)));
                }
            } catch (err) {
                if (controller.signal.aborted) return;
                if (!silent) {
                    toast.error(err instanceof Error ? err.message : "Unable to load shift output workspace.");
                }
            } finally {
                if (reqId === reqIdRef.current && !controller.signal.aborted) {
                    setIsInitialLoading(false);
                    setIsRefreshing(false);
                }
            }
        },
        [initialJobOrderNo]
    );

    useEffect(() => {
        if (selectedJoId !== null && skipNextEffectForIdRef.current === selectedJoId) {
            skipNextEffectForIdRef.current = null;
            return;
        }
        void loadWorkspace(selectedJoId, false);
    }, [selectedJoId, loadWorkspace]);

    useEffect(() => {
        return () => abortRef.current?.abort();
    }, []);

    const selectJobOrder = useCallback(
        (joId: number, joNo: string) => {
            manuallyEditedRef.current.clear();
            setActualQtyMap({});
            setGoodQty("");
            setRejectedQty("0");
            setSelectedReasonId("");
            setRejectionRemarks("");
            setSessionRemarks("");
            setVarianceReason("");
            setApproveVariance(false);
            setEvidenceFiles([]);
            setSubmittedSuccess(false);
            setSessionKey(uuidv4());
            setSelectedJoId(joId);
            router.replace(buildTerminalHref(TERMINAL_ROUTES.shift, joId, joNo), { scroll: false });
        },
        [router]
    );

    const targetQuantity = Number(detail?.target_quantity ?? detail?.quantity ?? 0);
    const totalSessionOutput = (Number(goodQty) || 0) + (Number(rejectedQty) || 0);

    // Compute theoretical expected usage per reservation row (distributed FEFO/FIFO order across lots of each material)
    const expectedByKey = useMemo(() => {
        const result: Record<string, number> = {};
        if (targetQuantity <= 0 || totalSessionOutput <= 0) {
            reservationRows.forEach((r) => {
                result[r.key] = 0;
            });
            return result;
        }

        const byMaterial = new Map<number, ShiftReservationRow[]>();
        for (const r of reservationRows) {
            const list = byMaterial.get(r.jo_material_id) || [];
            list.push(r);
            byMaterial.set(r.jo_material_id, list);
        }

        for (const rows of byMaterial.values()) {
            const allocatedTotal = rows[0]?.allocated_quantity || 0;
            let remainingDemand = round6((allocatedTotal / targetQuantity) * totalSessionOutput);
            rows.forEach((row, idx) => {
                const avail = Math.max(0, row.remaining_wip_quantity);
                const take = idx === rows.length - 1 ? remainingDemand : Math.min(avail, remainingDemand);
                result[row.key] = round6(Math.max(0, take));
                remainingDemand = round6(Math.max(0, remainingDemand - take));
            });
        }

        return result;
    }, [reservationRows, targetQuantity, totalSessionOutput]);

    // Auto-fill expected usage for untouched material rows whenever output changes (confirmed rule #4)
    useEffect(() => {
        setActualQtyMap((prev) => {
            const next = { ...prev };
            for (const row of reservationRows) {
                if (!manuallyEditedRef.current.has(row.key)) {
                    next[row.key] = String(expectedByKey[row.key] ?? 0);
                }
            }
            return next;
        });
    }, [expectedByKey, reservationRows]);

    const setMaterialActualQty = useCallback((rowKey: string, val: string) => {
        manuallyEditedRef.current.add(rowKey);
        setActualQtyMap((prev) => ({ ...prev, [rowKey]: val }));
    }, []);

    const resetMaterialToExpected = useCallback(
        (rowKey: string) => {
            manuallyEditedRef.current.delete(rowKey);
            setActualQtyMap((prev) => ({ ...prev, [rowKey]: String(expectedByKey[rowKey] ?? 0) }));
        },
        [expectedByKey]
    );

    const materialDiagnostics = useMemo(() => {
        const overStockKeys = new Set<string>();
        const varianceExceededKeys = new Set<string>();

        for (const row of reservationRows) {
            const actual = Number(actualQtyMap[row.key] ?? expectedByKey[row.key] ?? 0);
            const expected = expectedByKey[row.key] ?? 0;
            if (Number.isFinite(actual) && actual > row.remaining_wip_quantity + 0.000001) {
                overStockKeys.add(row.key);
            }
            const tolPct = row.tolerance_pct ?? 5;
            if (expected > 0) {
                const diffPct = (Math.abs(actual - expected) / expected) * 100;
                if (diffPct > tolPct) varianceExceededKeys.add(row.key);
            } else if (actual > 0) {
                varianceExceededKeys.add(row.key);
            }
        }

        return {
            overStockKeys,
            varianceExceededKeys,
            hasOverStock: overStockKeys.size > 0,
            hasVarianceBreach: varianceExceededKeys.size > 0,
        };
    }, [reservationRows, actualQtyMap, expectedByKey]);

    const restoreSavedDraft = useCallback(() => {
        if (!savedDraft?.payload) return;
        const p = savedDraft.payload;
        setSessionKey(savedDraft.sessionKey || uuidv4());
        if (p.shiftName) setShiftName(p.shiftName);
        if (p.productionDay) setProductionDay(p.productionDay);
        if (p.productionDate) setProductionDate(p.productionDate);
        setGoodQty(p.good ?? "");
        setRejectedQty(p.rejected ?? "0");
        setSelectedReasonId(p.reasonId ?? "");
        setRejectionRemarks(p.rejectionRemarks ?? "");
        setSessionRemarks(p.remarks ?? "");
        setVarianceReason(p.varianceReason ?? "");
        if (p.quantities && typeof p.quantities === "object") {
            Object.keys(p.quantities).forEach((k) => manuallyEditedRef.current.add(k));
            setActualQtyMap((prev) => ({ ...prev, ...p.quantities }));
        }
        toast.success("Saved shift draft restored.");
    }, [savedDraft, setProductionDate]);

    const handleSaveDraft = useCallback(async () => {
        if (!selectedJoId) return;
        setSavingDraft(true);
        try {
            const res = await saveShiftDraft({
                jobOrderId: selectedJoId,
                sessionKey,
                payload: {
                    shiftName,
                    productionDay,
                    productionDate,
                    good: goodQty,
                    rejected: rejectedQty,
                    reasonId: selectedReasonId,
                    rejectionRemarks,
                    remarks: sessionRemarks,
                    varianceReason,
                    quantities: actualQtyMap,
                },
            });
            setSavedDraft({
                sessionKey: res.draft?.sessionKey || sessionKey,
                revision: res.draft?.revision || 1,
                savedAt: res.draft?.savedAt || new Date().toISOString(),
                payload: {
                    shiftName,
                    productionDay,
                    productionDate,
                    good: goodQty,
                    rejected: rejectedQty,
                    reasonId: selectedReasonId,
                    rejectionRemarks,
                    remarks: sessionRemarks,
                    varianceReason,
                    quantities: actualQtyMap,
                },
            });
            toast.success("Shift draft saved.");
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Unable to save draft.");
        } finally {
            setSavingDraft(false);
        }
    }, [
        selectedJoId,
        sessionKey,
        shiftName,
        productionDay,
        productionDate,
        goodQty,
        rejectedQty,
        selectedReasonId,
        rejectionRemarks,
        sessionRemarks,
        varianceReason,
        actualQtyMap,
    ]);

    const handleSubmitShift = useCallback(async (): Promise<boolean> => {
        if (!selectedJoId) return false;
        const goodVal = Number(goodQty);
        const rejVal = Number(rejectedQty || 0);

        if (!Number.isFinite(goodVal) || goodVal < 0 || goodQty.trim() === "") {
            toast.error("Please enter a valid Good Output quantity.");
            return false;
        }
        if (goodVal + rejVal <= 0) {
            toast.error("Good Output or Rejected Output must be greater than zero.");
            return false;
        }
        if (rejVal > 0 && !selectedReasonId) {
            toast.error("Please select a Rejection Reason when rejected units are greater than zero.");
            return false;
        }
        if (evidenceFiles.length === 0) {
            toast.error("Please attach at least one shift photo or video before submitting.");
            return false;
        }
        if (materialDiagnostics.hasOverStock) {
            toast.error("One or more materials exceed Remaining Floor Stock. Reduce the quantity or issue additional stock first.");
            return false;
        }
        if (materialDiagnostics.hasVarianceBreach && (!varianceReason.trim() || !approveVariance)) {
            toast.error("Material usage exceeds standard tolerance. Enter a variance reason and confirm approval.");
            return false;
        }

        if (!productionDate || !/^\d{4}-\d{2}-\d{2}$/.test(productionDate)) {
            toast.error("Please select a valid Shift Production Date before submitting.");
            return false;
        }

        const missingRefMaterials: string[] = [];
        const materialsConsumed: Array<{
            joMaterialId: number;
            reservationId: number;
            productId: number;
            mmLotId: number;
            inventoryLotId: number;
            batchNo: string;
            uomId: number;
            actualQty: number;
        }> = [];

        for (const row of reservationRows) {
            const qty = Number(actualQtyMap[row.key] ?? expectedByKey[row.key] ?? 0);
            if (!Number.isFinite(qty) || qty < 0) {
                toast.error(`Invalid usage quantity for ${dash(row.product_description)}.`);
                return false;
            }
            if (qty === 0) continue;
            if (!row.reservation_id || !row.mm_lot_id || !row.inventory_lot_id || !row.batch_no || !row.uom_id) {
                missingRefMaterials.push(dash(row.product_description));
                continue;
            }
            materialsConsumed.push({
                joMaterialId: row.jo_material_id,
                reservationId: row.reservation_id,
                productId: row.product_id,
                mmLotId: row.mm_lot_id,
                inventoryLotId: row.inventory_lot_id,
                batchNo: row.batch_no,
                uomId: row.uom_id,
                actualQty: round6(qty),
            });
        }

        if (missingRefMaterials.length > 0) {
            toast.error(
                `Cannot submit shift: incomplete batch or storage lot details for ${missingRefMaterials.join(", ")}. Refresh or verify material staging first.`
            );
            return false;
        }

        setSubmittingShift(true);
        try {
            await submitShiftOutputLog({
                sessionKey,
                joId: selectedJoId,
                shiftName,
                productionDate,
                yieldQty: goodVal,
                rejectedQty: rejVal,
                scrapQty: 0,
                remarks: sessionRemarks.trim() || null,
                rejectionReasonId: rejVal > 0 ? selectedReasonId : null,
                rejectionRemarks: rejVal > 0 ? rejectionRemarks.trim() || null : null,
                varianceReason: materialDiagnostics.hasVarianceBreach ? varianceReason.trim() : null,
                approveVariance: materialDiagnostics.hasVarianceBreach ? approveVariance : false,
                materialsConsumed,
                evidenceFiles,
            });
            setSubmittedSuccess(true);
            toast.success("Shift output and material usage submitted successfully.");
            await loadWorkspace(selectedJoId, true);
            return true;
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Unable to submit shift output.");
            return false;
        } finally {
            setSubmittingShift(false);
        }
    }, [
        selectedJoId,
        goodQty,
        rejectedQty,
        selectedReasonId,
        evidenceFiles,
        materialDiagnostics,
        varianceReason,
        approveVariance,
        reservationRows,
        actualQtyMap,
        expectedByKey,
        sessionKey,
        shiftName,
        productionDate,
        sessionRemarks,
        rejectionRemarks,
        loadWorkspace,
    ]);

    const startNewShiftEntry = useCallback(() => {
        manuallyEditedRef.current.clear();
        setSessionKey(uuidv4());
        setGoodQty("");
        setRejectedQty("0");
        setSelectedReasonId("");
        setRejectionRemarks("");
        setSessionRemarks("");
        setVarianceReason("");
        setApproveVariance(false);
        setEvidenceFiles([]);
        setActualQtyMap({});
        setSubmittedSuccess(false);
    }, []);

    const handleDiscardDraft = useCallback(async () => {
        if (!selectedJoId || !savedDraft?.sessionKey) return;
        setDiscardingDraft(true);
        try {
            await discardShiftDraft({
                jobOrderId: selectedJoId,
                sessionKey: savedDraft.sessionKey,
            });
            setSavedDraft(null);
            startNewShiftEntry();
            toast.success("Saved shift draft discarded.");
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Unable to discard shift draft.");
        } finally {
            setDiscardingDraft(false);
        }
    }, [selectedJoId, savedDraft, startNewShiftEntry]);

    const handleResumeSession = useCallback(
        async (key: string) => {
            if (!selectedJoId) return;
            setRecoveryBusy(true);
            try {
                await resumePendingShift(selectedJoId, key);
                toast.success("Pending shift session completed successfully.");
                await loadWorkspace(selectedJoId, true);
            } catch (err) {
                toast.error(err instanceof Error ? err.message : "Unable to resume pending session.");
            } finally {
                setRecoveryBusy(false);
            }
        },
        [selectedJoId, loadWorkspace]
    );

    const handleCancelSession = useCallback(
        async (key: string, reason: string) => {
            if (!selectedJoId) return;
            setRecoveryBusy(true);
            try {
                await cancelPendingShift(selectedJoId, key, reason);
                toast.success("Pending shift session discarded.");
                await loadWorkspace(selectedJoId, true);
            } catch (err) {
                toast.error(err instanceof Error ? err.message : "Unable to cancel pending session.");
            } finally {
                setRecoveryBusy(false);
            }
        },
        [selectedJoId, loadWorkspace]
    );

    const allMaterialsStaged = useMemo(() => {
        if (detailMaterials.length === 0) return true;
        return detailMaterials.every((line) => {
            const req = Number(line.required_quantity || 0);
            if (req <= 0) return true;
            const staged = (line.reservations || []).reduce((sum, r) => {
                const status = String(r.reservation_status || "").trim().toUpperCase();
                if (["HARD", "WIP", "CONSUMED"].includes(status)) {
                    return sum + Number(r.staged_quantity || r.issued_to_wip_quantity || r.reserved_quantity || 0);
                }
                return sum;
            }, 0);
            return staged + 0.0001 >= req;
        });
    }, [detailMaterials]);

    const handleCompleteProduction = useCallback(
        async (input?: { remarks?: string }): Promise<boolean> => {
            if (!selectedJoId) return false;
            setCompletingProduction(true);
            try {
                await runOrderWorkflowAction(selectedJoId, {
                    action: "complete-production",
                    remarks: input?.remarks,
                });
                toast.success("Order moved to For QA and Reconciliation.");
                await loadWorkspace(selectedJoId, false);
                return true;
            } catch (err) {
                toast.error(err instanceof Error ? err.message : "Unable to proceed to Final QA Inspection.");
                return false;
            } finally {
                setCompletingProduction(false);
            }
        },
        [selectedJoId, loadWorkspace]
    );

    return {
        queue,
        selectedJoId,
        selectJobOrder,
        detail,
        allMaterialsStaged,
        steps,
        operators,
        users,
        materialLines,
        reservationRows,
        rejectionReasons,
        savedDraft,
        recoverableSessions,
        submittedShifts,
        statusHistory,
        workCenters,
        timeZone,
        isInitialLoading,
        isRefreshing,
        savingDraft,
        discardingDraft,
        submittingShift,
        completingProduction,
        recoveryBusy,
        submittedSuccess,
        // form state
        sessionKey,
        shiftName,
        setShiftName,
        productionDay,
        productionDate,
        setProductionDate,
        goodQty,
        setGoodQty,
        rejectedQty,
        setRejectedQty,
        selectedReasonId,
        setSelectedReasonId,
        rejectionRemarks,
        setRejectionRemarks,
        sessionRemarks,
        setSessionRemarks,
        varianceReason,
        setVarianceReason,
        approveVariance,
        setApproveVariance,
        evidenceFiles,
        setEvidenceFiles,
        actualQtyMap,
        expectedByKey,
        materialDiagnostics,
        setMaterialActualQty,
        resetMaterialToExpected,
        restoreSavedDraft,
        handleSaveDraft,
        handleDiscardDraft,
        handleSubmitShift,
        handleCompleteProduction,
        startNewShiftEntry,
        handleResumeSession,
        handleCancelSession,
        refresh: () => void loadWorkspace(selectedJoId, false),
    };
}
