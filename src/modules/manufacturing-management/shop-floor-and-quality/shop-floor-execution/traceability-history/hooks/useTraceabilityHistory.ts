"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
    fetchJobOrderDetail,
    fetchProductionQueue,
    fetchTraceabilityAndHistory,
} from "../../shared/services/terminal-api";
import type {
    JobOrderDetail,
    JobOrderMaterialSummary,
    QueueJobOrderItem,
    StatusHistoryItem,
    StockMovementRecord,
    TraceabilityBatchRecord,
} from "../../shared/types";
import { buildTerminalHref, TERMINAL_ROUTES } from "../../shared/labels";
import { isJobOrderStatus, JOB_ORDER_STATUS } from "@/modules/manufacturing-management/job-order-status";

export function useTraceabilityHistory(
    initialJobOrderId: number | null,
    initialJobOrderNo: string | null
) {
    const router = useRouter();
    const [queue, setQueue] = useState<QueueJobOrderItem[]>([]);
    const [selectedJoId, setSelectedJoId] = useState<number | null>(initialJobOrderId);
    const [detail, setDetail] = useState<JobOrderDetail | null>(null);
    const [detailMaterials, setDetailMaterials] = useState<JobOrderMaterialSummary[]>([]);
    const [genealogy, setGenealogy] = useState<TraceabilityBatchRecord[]>([]);
    const [movements, setMovements] = useState<StockMovementRecord[]>([]);
    const [statusHistory, setStatusHistory] = useState<StatusHistoryItem[]>([]);
    const [timeZone, setTimeZone] = useState<string | null>(null);

    const [isInitialLoading, setIsInitialLoading] = useState(true);
    const [isRefreshing, setIsRefreshing] = useState(false);

    const hasLoadedRef = useRef(false);
    const abortRef = useRef<AbortController | null>(null);
    const reqIdRef = useRef(0);
    const skipNextEffectForIdRef = useRef<number | null>(null);

    const loadAll = useCallback(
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
                const auditPromise = targetJoId
                    ? fetchTraceabilityAndHistory(targetJoId, controller.signal)
                    : Promise.resolve(null);

                const [queueRes, detailInit, auditInit] = await Promise.all([
                    queuePromise,
                    detailPromise,
                    auditPromise,
                ]);
                if (reqId !== reqIdRef.current || controller.signal.aborted) return;

                const nextQueue = queueRes.queue || [];
                setQueue(nextQueue);
                setTimeZone(queueRes.timeZone ?? null);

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
                let auditRes = auditInit;
                if (resolvedId && (!detailRes || !auditRes)) {
                    [detailRes, auditRes] = await Promise.all([
                        detailRes ? Promise.resolve(detailRes) : fetchJobOrderDetail(resolvedId, controller.signal),
                        auditRes ? Promise.resolve(auditRes) : fetchTraceabilityAndHistory(resolvedId, controller.signal),
                    ]);
                }

                if (reqId !== reqIdRef.current || controller.signal.aborted) return;

                if (detailRes) {
                    hasLoadedRef.current = true;
                    setDetail(detailRes.jobOrder);
                    setDetailMaterials(detailRes.materials || []);
                    if (detailRes.timeZone) setTimeZone(detailRes.timeZone);
                }
                if (auditRes) {
                    setGenealogy(auditRes.genealogy || []);
                    setMovements(auditRes.movements || []);
                    setStatusHistory(auditRes.statusHistory || []);
                    if (auditRes.timeZone) setTimeZone(auditRes.timeZone);
                    if (auditRes.warnings?.genealogyError) toast.warning(auditRes.warnings.genealogyError);
                    if (auditRes.warnings?.historyError) toast.warning(auditRes.warnings.historyError);
                }
            } catch (err) {
                if (controller.signal.aborted) return;
                if (!silent) {
                    toast.error(err instanceof Error ? err.message : "Unable to load traceability records.");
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
        void loadAll(selectedJoId, false);
    }, [selectedJoId, loadAll]);

    useEffect(() => {
        return () => abortRef.current?.abort();
    }, []);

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

    const selectJobOrder = useCallback(
        (joId: number, joNo: string) => {
            setSelectedJoId(joId);
            router.replace(buildTerminalHref(TERMINAL_ROUTES.traceability, joId, joNo), { scroll: false });
        },
        [router]
    );

    return {
        queue,
        selectedJoId,
        selectJobOrder,
        detail,
        allMaterialsStaged,
        genealogy,
        movements,
        statusHistory,
        timeZone,
        isInitialLoading,
        isRefreshing,
        refresh: () => void loadAll(selectedJoId, false),
    };
}
