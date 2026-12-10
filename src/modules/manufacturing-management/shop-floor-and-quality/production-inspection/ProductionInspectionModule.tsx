"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
    POST_INSPECTION_JOB_ORDER_STATUS,
    type ProductionStageCode,
    type QueueStatusView,
} from "./constants";
import { InspectionRunView } from "./components/InspectionRunView";
import { JobOrderHubView } from "./components/JobOrderHubView";
import { JobOrderQueueView } from "./components/JobOrderQueueView";
import { UnsavedInspectionModal } from "./components/UnsavedInspectionModal";
import { VoidRunModal } from "./components/VoidRunModal";
import {
    ApiClientError,
    fetchJobOrderHub,
    fetchProductionInspectionQueue,
    reconcileJobOrderInspectionStatus,
    submitProductionInspectionRun,
    voidProductionInspectionRun,
} from "./services/production-inspection-api";
import type {
    EligibleTemplateCandidate,
    InspectionRunRecord,
    JobOrderHubResponse,
    LiveRunDraft,
    LiveRunLineDraft,
    ProductionInspectionQueueResponse,
    SubmitInspectionRunPayload,
} from "./types";
import { ScrollControls } from "./ui/scroll-controls";
import { calculateSamplingPlan } from "./utils/iso2859";

interface ProductionInspectionModuleProps {
    initialData: ProductionInspectionQueueResponse | null;
    initialError: string | null;
    initialJobOrderId: number | null;
}

interface StartInspectionConfig {
    stage: ProductionStageCode;
    template: EligibleTemplateCandidate;
    yieldLedgerId: number | null;
    joRouteId: number | null;
    shiftLabel: string;
    inspectedLotQty: number;
    isManualQty: boolean;
    manualQtyReason: string;
    reinspectionOfRunId: number | null;
}

function getDraftStorageKey(
    jobOrderId: number,
    stage: ProductionStageCode,
    yieldLedgerId: number | null
): string {
    return `prod-insp-draft:${jobOrderId}:${stage}:${yieldLedgerId ?? "jo"}`;
}

function buildFreshDraft(jobOrderId: number, cfg: StartInspectionConfig): LiveRunDraft {
    const lines: LiveRunLineDraft[] = [];
    let seq = 0;

    for (const sec of cfg.template.sections) {
        for (const p of sec.parameters) {
            seq += 1;
            const plan = calculateSamplingPlan(
                cfg.template.sampling,
                p.defect_class,
                cfg.inspectedLotQty,
                cfg.stage
            );
            lines.push({
                key: `${p.parameter_id ?? "p"}-${seq}`,
                parameter_id: p.parameter_id,
                section_title: sec.section_title,
                sequence_order: p.sequence_order || seq,
                characteristic_name: p.test_name,
                specification: p.specification,
                measurement_method: p.measurement_method,
                defect_class: p.defect_class,
                check_kind: p.check_kind,
                special_characteristic: p.special_characteristic,
                control_tag: p.control_tag,
                reaction_plan: p.reaction_plan,
                uom_id: p.uom_id,
                uom_shortcut: p.uom_shortcut,
                min_limit: p.min_value,
                max_limit: p.max_value,
                actual_sample_input: String(plan.sampleSize),
                defective_input: "",
                reading_min_input: "",
                reading_max_input: "",
                gauge_id: "",
                gauge_cal_due: "",
            });
        }
    }

    return {
        job_order_id: jobOrderId,
        stage: cfg.stage,
        template: cfg.template,
        yield_ledger_id: cfg.yieldLedgerId,
        jo_route_id: cfg.joRouteId,
        shift_label: cfg.shiftLabel,
        inspected_lot_qty: cfg.inspectedLotQty,
        is_manual_qty: cfg.isManualQty,
        manual_qty_reason: cfg.manualQtyReason,
        reinspection_of_run_id: cfg.reinspectionOfRunId,
        good_qty_input: "",
        bad_qty_input: "",
        disposition: "",
        ncr_no: "",
        car_no: "",
        deviation_reason: "",
        approver_id: null,
        notes: "",
        lines,
    };
}

function hasDraftUserInput(draft: LiveRunDraft | null): boolean {
    if (!draft) return false;
    if (
        draft.good_qty_input.trim() ||
        draft.bad_qty_input.trim() ||
        draft.disposition ||
        draft.ncr_no.trim() ||
        draft.car_no.trim() ||
        draft.notes.trim() ||
        draft.deviation_reason.trim()
    ) {
        return true;
    }
    return draft.lines.some(
        (l) =>
            l.defective_input.trim() !== "" ||
            l.reading_min_input.trim() !== "" ||
            l.reading_max_input.trim() !== "" ||
            l.gauge_id.trim() !== "" ||
            l.gauge_cal_due.trim() !== ""
    );
}

export default function ProductionInspectionModule({
    initialData,
    initialError,
    initialJobOrderId,
}: ProductionInspectionModuleProps) {
    const topAnchorRef = useRef<HTMLDivElement | null>(null);

    // Queue state hydrated directly from SSR (zero reload flash)
    const [queueData, setQueueData] = useState<ProductionInspectionQueueResponse | null>(initialData);
    const [queueError, setQueueError] = useState<string | null>(initialError);
    const [statusView, setStatusView] = useState<QueueStatusView>(initialData?.statusView ?? "active");
    const [dateFrom, setDateFrom] = useState("");
    const [dateTo, setDateTo] = useState("");
    const [serverPage, setServerPage] = useState(1);
    const [queueRefreshing, setQueueRefreshing] = useState(false);

    // Hub & Run view state
    const [viewMode, setViewMode] = useState<"queue" | "hub" | "run">("queue");
    const [hubData, setHubData] = useState<JobOrderHubResponse | null>(null);
    const [hubLoading, setHubLoading] = useState(false);
    const [hubRefreshing, setHubRefreshing] = useState(false);
    const [reconciling, setReconciling] = useState(false);

    const [liveDraft, setLiveDraft] = useState<LiveRunDraft | null>(null);
    const [persistedRun, setPersistedRun] = useState<InspectionRunRecord | null>(null);
    const [submittingRun, setSubmittingRun] = useState(false);

    // Modals
    const [unsavedModalOpen, setUnsavedModalOpen] = useState(false);
    const [voidTargetRun, setVoidTargetRun] = useState<InspectionRunRecord | null>(null);
    const [voidBusy, setVoidBusy] = useState(false);

    const loadQueue = useCallback(
        async (opts?: {
            statusView?: QueueStatusView;
            page?: number;
            dateFrom?: string;
            dateTo?: string;
            silent?: boolean;
        }) => {
            const nextView = opts?.statusView ?? statusView;
            const nextPage = opts?.page ?? serverPage;
            const nextFrom = opts?.dateFrom !== undefined ? opts.dateFrom : dateFrom;
            const nextTo = opts?.dateTo !== undefined ? opts.dateTo : dateTo;

            setQueueRefreshing(true);
            try {
                const data = await fetchProductionInspectionQueue({
                    statusView: nextView,
                    page: nextPage,
                    dateFrom: nextFrom || undefined,
                    dateTo: nextTo || undefined,
                });
                setQueueData(data);
                setQueueError(null);
            } catch (err) {
                const message = err instanceof Error ? err.message : "Failed to load Production Inspection queue.";
                setQueueError(message);
                if (!opts?.silent) toast.error(message);
            } finally {
                setQueueRefreshing(false);
            }
        },
        [statusView, serverPage, dateFrom, dateTo]
    );

    const openJobOrderHub = useCallback(async (jobOrderId: number, isRefresh = false) => {
        if (isRefresh) setHubRefreshing(true);
        else setHubLoading(true);
        try {
            const data = await fetchJobOrderHub(jobOrderId);
            setHubData(data);
            if (!isRefresh) {
                setLiveDraft(null);
                setPersistedRun(null);
                setViewMode("hub");
            }
            return data;
        } catch (err) {
            const message = err instanceof Error ? err.message : "Failed to load Job Order details.";
            toast.error(message);
            return null;
        } finally {
            setHubLoading(false);
            setHubRefreshing(false);
        }
    }, []);

    // Open initialJobOrderId if linked via query parameter
    const initialDeepLinkHandled = useRef(false);
    useEffect(() => {
        if (initialJobOrderId && !initialDeepLinkHandled.current) {
            initialDeepLinkHandled.current = true;
            void openJobOrderHub(initialJobOrderId);
        }
    }, [initialJobOrderId, openJobOrderHub]);

    // Auto-persist live draft in sessionStorage so refresh / token expiry never loses entries
    useEffect(() => {
        if (!liveDraft || persistedRun) return;
        try {
            const key = getDraftStorageKey(
                liveDraft.job_order_id,
                liveDraft.stage,
                liveDraft.yield_ledger_id
            );
            window.sessionStorage.setItem(key, JSON.stringify(liveDraft));
        } catch {
            // sessionStorage unavailable or full — ignore silently
        }
    }, [liveDraft, persistedRun]);

    const clearDraftFromStorage = useCallback((draft: LiveRunDraft | null) => {
        if (!draft) return;
        try {
            const key = getDraftStorageKey(draft.job_order_id, draft.stage, draft.yield_ledger_id);
            window.sessionStorage.removeItem(key);
        } catch {
            // ignore
        }
    }, []);

    const handleStatusViewChange = (nextView: QueueStatusView) => {
        setStatusView(nextView);
        setServerPage(1);
        void loadQueue({ statusView: nextView, page: 1 });
    };

    const handleDateRangeChange = (from: string, to: string) => {
        setDateFrom(from);
        setDateTo(to);
        setServerPage(1);
        void loadQueue({ statusView, page: 1, dateFrom: from, dateTo: to });
    };

    const handleServerPageChange = (nextPage: number) => {
        setServerPage(nextPage);
        void loadQueue({ statusView, page: nextPage });
    };

    const handleStartInspection = (cfg: StartInspectionConfig) => {
        if (!hubData) return;
        const jobOrderId = hubData.jobOrder.job_order_id;
        const storageKey = getDraftStorageKey(jobOrderId, cfg.stage, cfg.yieldLedgerId);

        let restored: LiveRunDraft | null = null;
        try {
            const raw = window.sessionStorage.getItem(storageKey);
            if (raw) {
                const parsed = JSON.parse(raw) as LiveRunDraft;
                if (
                    parsed &&
                    parsed.job_order_id === jobOrderId &&
                    parsed.template?.current_revision_id === cfg.template.current_revision_id &&
                    parsed.inspected_lot_qty === cfg.inspectedLotQty &&
                    Array.isArray(parsed.lines) &&
                    parsed.lines.length > 0
                ) {
                    restored = {
                        ...parsed,
                        template: cfg.template,
                    };
                }
            }
        } catch {
            restored = null;
        }

        const draftToOpen = restored ?? buildFreshDraft(jobOrderId, cfg);
        setLiveDraft(draftToOpen);
        setPersistedRun(null);
        setViewMode("run");
        if (restored) {
            toast.info("Restored your unfinished local draft for this inspection.");
        }
    };

    const handleOpenRunRecord = (run: InspectionRunRecord) => {
        setLiveDraft(null);
        setPersistedRun(run);
        setViewMode("run");
    };

    const handleDraftChange = (updater: (prev: LiveRunDraft) => LiveRunDraft) => {
        setLiveDraft((prev) => (prev ? updater(prev) : prev));
    };

    const handleSubmitRun = async (payload: SubmitInspectionRunPayload) => {
        if (!hubData || !liveDraft) return;
        setSubmittingRun(true);
        try {
            const res = await submitProductionInspectionRun(hubData.jobOrder.job_order_id, payload);
            clearDraftFromStorage(liveDraft);

            setLiveDraft(null);
            setPersistedRun(res.run);

            if (res.templateRevisionNotice) {
                toast.info(res.templateRevisionNotice);
            }
            if (res.transitionWarning) {
                toast.warning(res.transitionWarning);
            } else if (res.transitionedToForClosing) {
                toast.success(
                    `Saved ${res.run.record_no}. All Final Checks are complete — Job Order moved to ${POST_INSPECTION_JOB_ORDER_STATUS}.`
                );
            } else {
                toast.success(`Saved inspection record ${res.run.record_no}.`);
            }

            // Refresh hub & queue in parallel so history & counts stay current
            await Promise.all([
                openJobOrderHub(hubData.jobOrder.job_order_id, true),
                loadQueue({ silent: true }),
            ]);
        } catch (err) {
            if (err instanceof ApiClientError && err.status === 401) {
                toast.error(
                    "Your session has expired. Your entered results are safely preserved in this browser tab — please sign in again and retry.",
                    { duration: 8000 }
                );
            } else {
                toast.error(err instanceof Error ? err.message : "Failed to save inspection record.");
            }
        } finally {
            setSubmittingRun(false);
        }
    };

    const handleRequestLeaveRun = () => {
        if (liveDraft && !persistedRun && hasDraftUserInput(liveDraft)) {
            setUnsavedModalOpen(true);
            return;
        }
        if (liveDraft && !persistedRun) {
            clearDraftFromStorage(liveDraft);
        }
        setLiveDraft(null);
        setPersistedRun(null);
        setViewMode("hub");
    };

    const handleConfirmVoid = async (reason: string) => {
        if (!hubData || !voidTargetRun) return;
        setVoidBusy(true);
        try {
            const res = await voidProductionInspectionRun(
                hubData.jobOrder.job_order_id,
                voidTargetRun.run_id,
                reason
            );
            setVoidTargetRun(null);
            toast.success(
                res.revertedToForQa
                    ? `Voided ${voidTargetRun.record_no}. Job Order returned to ${res.jobOrderStatus}.`
                    : `Voided ${voidTargetRun.record_no}.`
            );

            const [updatedHub] = await Promise.all([
                openJobOrderHub(hubData.jobOrder.job_order_id, true),
                loadQueue({ silent: true }),
            ]);
            if (updatedHub) {
                const refreshedRun = updatedHub.runs.find((r) => r.run_id === voidTargetRun.run_id);
                if (refreshedRun) {
                    setPersistedRun(refreshedRun);
                }
            }
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to void inspection record.");
        } finally {
            setVoidBusy(false);
        }
    };

    const handleReconcileStatus = async () => {
        if (!hubData) return;
        setReconciling(true);
        try {
            const res = await reconcileJobOrderInspectionStatus(hubData.jobOrder.job_order_id);
            if (res.transitioned) {
                toast.success(res.message);
            } else {
                toast.info(res.message);
            }
            await Promise.all([
                openJobOrderHub(hubData.jobOrder.job_order_id, true),
                loadQueue({ silent: true }),
            ]);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to update Job Order status.");
        } finally {
            setReconciling(false);
        }
    };

    const handleBackToQueue = () => {
        setViewMode("queue");
        setHubData(null);
        setLiveDraft(null);
        setPersistedRun(null);
        void loadQueue({ silent: true });
    };

    return (
        <div ref={topAnchorRef} className="mx-auto w-full max-w-[1440px] pb-12">
            {/* Subtle loading overlay when switching into a Job Order Hub */}
            <AnimatePresence>
                {hubLoading && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.14 }}
                        className="fixed inset-0 z-40 flex items-center justify-center bg-background/60 backdrop-blur-[1px]"
                    >
                        <div className="flex items-center gap-2.5 rounded-xl border bg-card px-4 py-3 text-xs font-semibold shadow-lg">
                            <Loader2 className="h-4 w-4 animate-spin text-primary" />
                            Loading Job Order inspection workspace...
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>

            <AnimatePresence mode="wait">
                {viewMode === "queue" && (
                    <JobOrderQueueView
                        key="view-queue"
                        statusView={statusView}
                        jobOrders={queueData?.jobOrders ?? []}
                        workCenters={queueData?.workCenters ?? []}
                        branches={queueData?.branches ?? []}
                        productTypes={queueData?.productTypes ?? []}
                        timeZone={queueData?.timeZone ?? null}
                        refreshing={queueRefreshing}
                        loadError={queueError}
                        serverPagination={queueData?.pagination}
                        dateFrom={dateFrom}
                        dateTo={dateTo}
                        onStatusViewChange={handleStatusViewChange}
                        onDateRangeChange={handleDateRangeChange}
                        onServerPageChange={handleServerPageChange}
                        onRefresh={() => void loadQueue()}
                        onOpenJobOrder={(id) => void openJobOrderHub(id)}
                    />
                )}

                {viewMode === "hub" && hubData && (
                    <JobOrderHubView
                        key={`view-hub-${hubData.jobOrder.job_order_id}`}
                        hub={hubData}
                        refreshing={hubRefreshing}
                        reconciling={reconciling}
                        onBackToQueue={handleBackToQueue}
                        onRefresh={() => void openJobOrderHub(hubData.jobOrder.job_order_id, true)}
                        onReconcileStatus={handleReconcileStatus}
                        onStartInspection={handleStartInspection}
                        onOpenRunRecord={handleOpenRunRecord}
                    />
                )}

                {viewMode === "run" && hubData && (liveDraft || persistedRun) && (
                    <InspectionRunView
                        key={`view-run-${persistedRun ? persistedRun.run_id : "live"}`}
                        jobOrder={hubData.jobOrder}
                        approvers={hubData.approvers}
                        currentUser={hubData.currentUser}
                        timeZone={hubData.timeZone}
                        todayInZone={hubData.todayInZone}
                        draft={liveDraft}
                        persistedRun={persistedRun}
                        submitting={submittingRun}
                        onDraftChange={handleDraftChange}
                        onSubmit={handleSubmitRun}
                        onRequestLeave={handleRequestLeaveRun}
                        onOpenVoidModal={(run) => setVoidTargetRun(run)}
                    />
                )}
            </AnimatePresence>

            {/* Unsaved Live Draft Modal */}
            <UnsavedInspectionModal
                isOpen={unsavedModalOpen}
                jobOrderNo={hubData?.jobOrder.job_order_no ?? ""}
                onCancel={() => setUnsavedModalOpen(false)}
                onLeaveAndDiscard={() => {
                    clearDraftFromStorage(liveDraft);
                    setUnsavedModalOpen(false);
                    setLiveDraft(null);
                    setPersistedRun(null);
                    setViewMode("hub");
                }}
                onKeepDraftAndLeave={() => {
                    setUnsavedModalOpen(false);
                    setLiveDraft(null);
                    setPersistedRun(null);
                    setViewMode("hub");
                    toast.info("Your local draft has been kept for this browser session.");
                }}
            />

            {/* Void Record Modal (Soft-Delete Audit Trail Only) */}
            <VoidRunModal
                isOpen={Boolean(voidTargetRun)}
                recordNo={voidTargetRun?.record_no ?? ""}
                willRevertJobOrder={
                    Boolean(voidTargetRun?.inspection_type === "fqc") &&
                    hubData?.jobOrder.status === POST_INSPECTION_JOB_ORDER_STATUS
                }
                busy={voidBusy}
                onCancel={() => setVoidTargetRun(null)}
                onConfirm={handleConfirmVoid}
            />

            {/* Floating Back to Top / Jump to Bottom Controls */}
            <ScrollControls anchorRef={topAnchorRef} />
        </div>
    );
}
