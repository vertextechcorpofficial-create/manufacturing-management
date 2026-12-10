"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
    completeProductionStep,
    fetchJobOrderDetail,
    fetchProductionQueue,
    manageStepOperator,
    runOrderWorkflowAction,
} from "../../shared/services/terminal-api";
import type {
    ActiveRunningOperator,
    BreakdownTicketInfo,
    JobOrderDetail,
    JobOrderMaterialSummary,
    JobOrderProgressData,
    OperatorUser,
    ProductionStep,
    QueueJobOrderItem,
    StepOperatorRecord,
    TimelineShiftSession,
} from "../../shared/types";
import { buildTerminalHref, TERMINAL_ROUTES } from "../../shared/labels";
import { isJobOrderStatus, JOB_ORDER_STATUS } from "@/modules/manufacturing-management/job-order-status";

export function useWorkstationOperators(
    initialJobOrderId: number | null,
    initialJobOrderNo: string | null
) {
    const router = useRouter();
    const [queue, setQueue] = useState<QueueJobOrderItem[]>([]);
    const [selectedJoId, setSelectedJoId] = useState<number | null>(initialJobOrderId);
    const [detail, setDetail] = useState<JobOrderDetail | null>(null);
    const [progress, setProgress] = useState<JobOrderProgressData | null>(null);
    const [materials, setMaterials] = useState<JobOrderMaterialSummary[]>([]);
    const [operators, setOperators] = useState<StepOperatorRecord[]>([]);
    const [assignedPersonnel, setAssignedPersonnel] = useState<Record<string, number[]>>({});
    const [users, setUsers] = useState<OperatorUser[]>([]);
    const [activeRunningOperators, setActiveRunningOperators] = useState<ActiveRunningOperator[]>([]);
    const [breakdownTickets, setBreakdownTickets] = useState<BreakdownTicketInfo[]>([]);
    const [shiftSessions, setShiftSessions] = useState<TimelineShiftSession[]>([]);
    const [timeZone, setTimeZone] = useState<string | null>(null);

    const [isInitialLoading, setIsInitialLoading] = useState(true);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [pendingActionKey, setPendingActionKey] = useState<string | null>(null);
    const [workflowSubmitting, setWorkflowSubmitting] = useState(false);

    const hasLoadedDetailRef = useRef(false);
    const abortRef = useRef<AbortController | null>(null);
    const requestIdRef = useRef(0);
    const skipNextEffectForIdRef = useRef<number | null>(null);

    const loadAll = useCallback(
        async (targetJoId: number | null, silent = false) => {
            abortRef.current?.abort();
            const controller = new AbortController();
            abortRef.current = controller;
            const reqId = ++requestIdRef.current;

            if (!silent) {
                if (hasLoadedDetailRef.current) setIsRefreshing(true);
                else setIsInitialLoading(true);
            }

            try {
                // Parallel load queue (for selector) and target Job Order details when ID is known
                const queuePromise = fetchProductionQueue(controller.signal);
                const detailPromise = targetJoId
                    ? fetchJobOrderDetail(targetJoId, controller.signal)
                    : Promise.resolve(null);

                const [queueRes, detailResInitial] = await Promise.all([queuePromise, detailPromise]);
                if (reqId !== requestIdRef.current || controller.signal.aborted) return;

                const nextQueue = queueRes.queue || [];
                setQueue(nextQueue);
                setTimeZone(queueRes.timeZone ?? null);

                let resolvedId = targetJoId;
                if (!resolvedId && nextQueue.length > 0) {
                    const matchedByNo = initialJobOrderNo
                        ? nextQueue.find(
                            (jo) => jo.job_order_no === initialJobOrderNo || jo.jo_id === initialJobOrderNo
                        )
                        : null;
                    const activeFirst = nextQueue.find((jo) =>
                        isJobOrderStatus(jo.status, JOB_ORDER_STATUS.IN_PRODUCTION)
                    );
                    const picked = matchedByNo || activeFirst || nextQueue[0];
                    resolvedId = picked ? picked.job_order_id || picked.order_id : null;
                    if (resolvedId) {
                        skipNextEffectForIdRef.current = resolvedId;
                        setSelectedJoId(resolvedId);
                    }
                }

                const detailRes =
                    detailResInitial || (resolvedId ? await fetchJobOrderDetail(resolvedId, controller.signal) : null);

                if (reqId !== requestIdRef.current || controller.signal.aborted) return;

                if (detailRes) {
                    hasLoadedDetailRef.current = true;
                    setDetail(detailRes.jobOrder);
                    setProgress(detailRes.progress);
                    setMaterials(detailRes.materials || []);
                    setOperators(detailRes.operators?.data || []);
                    setAssignedPersonnel(
                        detailRes.operators?.assignmentState?.assignedPersonnel ||
                            detailRes.operators?.assignedPersonnel ||
                            detailRes.jobOrder?.assigned_personnel ||
                            {}
                    );
                    setUsers(detailRes.users || []);
                    setActiveRunningOperators(detailRes.activeRunningOperators || []);
                    setBreakdownTickets(detailRes.breakdownTickets || []);
                    setShiftSessions(detailRes.shiftSessions || []);
                    if (detailRes.timeZone) setTimeZone(detailRes.timeZone);
                }
            } catch (err) {
                if (controller.signal.aborted) return;
                if (!silent) {
                    toast.error(err instanceof Error ? err.message : "Unable to load floor execution workspace.");
                }
            } finally {
                if (reqId === requestIdRef.current && !controller.signal.aborted) {
                    setIsInitialLoading(false);
                    setIsRefreshing(false);
                }
            }
        },
        [initialJobOrderNo]
    );

    const pollDetailOnly = useCallback(async (targetJoId: number) => {
        try {
            const detailRes = await fetchJobOrderDetail(targetJoId);
            if (!detailRes) return;
            setDetail(detailRes.jobOrder);
            setProgress(detailRes.progress);
            setMaterials(detailRes.materials || []);
            setOperators(detailRes.operators?.data || []);
            setAssignedPersonnel(
                detailRes.operators?.assignmentState?.assignedPersonnel ||
                    detailRes.operators?.assignedPersonnel ||
                    detailRes.jobOrder?.assigned_personnel ||
                    {}
            );
            setUsers(detailRes.users || []);
            setActiveRunningOperators(detailRes.activeRunningOperators || []);
            setBreakdownTickets(detailRes.breakdownTickets || []);
            setShiftSessions(detailRes.shiftSessions || []);
            if (detailRes.timeZone) setTimeZone(detailRes.timeZone);
        } catch {
            // Silent background poll; manual Refresh surfaces errors explicitly.
        }
    }, []);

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

    const detailStatus = detail?.status ?? null;

    // Gentle 10-second silent timer sync while tab is visible and order is In Production (zero reload flash, detail-only)
    useEffect(() => {
        if (!selectedJoId || !detailStatus || !isJobOrderStatus(detailStatus, JOB_ORDER_STATUS.IN_PRODUCTION)) return;
        const interval = setInterval(() => {
            if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
            if (pendingActionKey) return;
            void pollDetailOnly(selectedJoId);
        }, 10000);
        return () => clearInterval(interval);
    }, [selectedJoId, detailStatus, pendingActionKey, pollDetailOnly]);

    const selectJobOrder = useCallback(
        (joId: number, joNo: string) => {
            setSelectedJoId(joId);
            router.replace(buildTerminalHref(TERMINAL_ROUTES.floor, joId, joNo), { scroll: false });
        },
        [router]
    );

    const sortedSteps = useMemo<ProductionStep[]>(() => {
        const list = detail?.routing_tasks || [];
        return [...list].sort((a, b) => (a.sequence_order || 0) - (b.sequence_order || 0));
    }, [detail]);

    const allMaterialsStaged = useMemo(() => {
        if (materials.length === 0) return true;
        return materials.every((line) => {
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
    }, [materials]);

    const busyOperatorByUserId = useMemo(() => {
        const map = new Map<number, ActiveRunningOperator>();
        for (const item of activeRunningOperators) {
            map.set(item.operatorId, item);
        }
        return map;
    }, [activeRunningOperators]);

    const stepCrewReadiness = useMemo(() => {
        const understaffed: Array<{ stepId: number; stepName: string; staffed: number; required: number }> = [];
        for (const step of sortedSteps) {
            const done = ["completed", "done", "closed", "skipped"].includes(
                String(step.status || "").trim().toLowerCase()
            );
            if (done) continue;
            const rosterIds = new Set<number>();
            const fromJson =
                assignedPersonnel[String(step.id)] ??
                (step.jo_route_id ? assignedPersonnel[String(step.jo_route_id)] : undefined) ??
                (step.routing_id ? assignedPersonnel[String(step.routing_id)] : undefined) ??
                [];
            if (Array.isArray(fromJson)) fromJson.forEach((id) => id > 0 && rosterIds.add(Number(id)));
            operators
                .filter((o) => Number(o.task_id) === Number(step.id) && o.is_active !== false)
                .forEach((o) => o.user_id > 0 && rosterIds.add(Number(o.user_id)));

            const required = Math.max(1, step.required_crew || 1);
            if (rosterIds.size < required) {
                understaffed.push({
                    stepId: step.id,
                    stepName: step.name,
                    staffed: rosterIds.size,
                    required,
                });
            }
        }
        return understaffed;
    }, [sortedSteps, assignedPersonnel, operators]);

    const runOperatorMutation = useCallback(
        async (
            key: string,
            payload: Parameters<typeof manageStepOperator>[0],
            successMessage: string
        ): Promise<boolean> => {
            setPendingActionKey(key);
            try {
                await manageStepOperator(payload);
                toast.success(successMessage);
                await loadAll(selectedJoId, true);
                return true;
            } catch (err) {
                toast.error(err instanceof Error ? err.message : "Unable to update operator record.");
                return false;
            } finally {
                setPendingActionKey(null);
            }
        },
        [loadAll, selectedJoId]
    );

    const handleCompleteStep = useCallback(
        async (taskId: number): Promise<boolean> => {
            setPendingActionKey(`complete:${taskId}`);
            try {
                await completeProductionStep(taskId);
                toast.success("Production step marked complete.");
                await loadAll(selectedJoId, true);
                return true;
            } catch (err) {
                toast.error(err instanceof Error ? err.message : "Unable to complete production step.");
                return false;
            } finally {
                setPendingActionKey(null);
            }
        },
        [loadAll, selectedJoId]
    );

    const handleWorkflowAction = useCallback(
        async (
            action:
                | "initialize"
                | "start-production"
                | "place-on-hold"
                | "resume-production"
                | "complete-production"
                | "terminate-production",
            input?: { remarks?: string; resolutionRemarks?: string; evidenceFile?: File | null }
        ): Promise<boolean> => {
            if (!selectedJoId) return false;
            setWorkflowSubmitting(true);
            try {
                await runOrderWorkflowAction(selectedJoId, {
                    action,
                    remarks: input?.remarks,
                    resolutionRemarks: input?.resolutionRemarks,
                    evidenceFile: input?.evidenceFile,
                });
                toast.success("Production order updated successfully.");
                await loadAll(selectedJoId, true);
                return true;
            } catch (err) {
                toast.error(err instanceof Error ? err.message : "Unable to run requested action.");
                return false;
            } finally {
                setWorkflowSubmitting(false);
            }
        },
        [selectedJoId, loadAll]
    );

    return {
        queue,
        selectedJoId,
        selectJobOrder,
        detail,
        progress,
        materials,
        sortedSteps,
        operators,
        assignedPersonnel,
        users,
        activeRunningOperators,
        busyOperatorByUserId,
        breakdownTickets,
        shiftSessions,
        timeZone,
        allMaterialsStaged,
        stepCrewReadiness,
        isInitialLoading,
        isRefreshing,
        pendingActionKey,
        workflowSubmitting,
        refresh: () => void loadAll(selectedJoId, false),
        runOperatorMutation,
        handleCompleteStep,
        handleWorkflowAction,
    };
}
