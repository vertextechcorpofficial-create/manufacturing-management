"use client";

import React, { useState } from "react";
import { AlertTriangle, CheckCircle2, ClipboardList, History, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { isJobOrderStatus, JOB_ORDER_STATUS } from "../shared/job-order-status";
import { JobOrderStatusBadge } from "../shared/components/JobOrderStatusBadge";
import { MotionTabPanel, TerminalMotionRoot } from "../shared/components/MotionPrimitives";
import { JobOrderContextBar } from "../shared/components/JobOrderContextBar";
import { LockedGateCard, OrderProgressStrip } from "../shared/components/OrderGuidance";
import { OrderLifecycleActionModal } from "../shared/components/OrderLifecycleActionModal";
import { ScrollQuickNav } from "../shared/components/ScrollQuickNav";
import { buildTerminalHref, dash, formatQty, formatZoneDateTime, TERMINAL_ROUTES } from "../shared/labels";
import type { ShiftReservationRow } from "../shared/types";
import { useShiftOutputLogging } from "./hooks/useShiftOutputLogging";
import { ShiftRecordSteps } from "./components/ShiftRecordSteps";
import { SubmittedShiftHistoryTab } from "./components/SubmittedShiftHistoryTab";
import { AddMaterialStockModal } from "./components/AddMaterialStockModal";

export default function ShiftOutputLoggingModule({
    initialJobOrderId,
    initialJobOrderNo,
    initialTab = "record",
}: {
    initialJobOrderId: number | null;
    initialJobOrderNo: string | null;
    initialTab?: "record" | "history";
}) {
    const state = useShiftOutputLogging(initialJobOrderId, initialJobOrderNo);
    const [activeTab, setActiveTab] = useState<"record" | "history">(initialTab);
    const [topUpRow, setTopUpRow] = useState<ShiftReservationRow | null>(null);
    const [qaModalOpen, setQaModalOpen] = useState(false);

    const joNo = state.detail?.job_order_no || state.detail?.jo_id || "";
    const isInProd = isJobOrderStatus(state.detail?.status, JOB_ORDER_STATUS.IN_PRODUCTION);
    const hasCompletedTimer = state.operators.some(
        (o) => !o.is_placeholder && Boolean(o.started_at && o.stopped_at)
    );
    const completedSteps = state.steps.filter((s) =>
        ["completed", "done", "closed"].includes(String(s.status || "").trim().toLowerCase())
    ).length;
    const targetQty = Number(state.detail?.target_quantity ?? state.detail?.quantity ?? 0);
    const producedQty = Number(state.detail?.producedQty ?? state.detail?.completed_quantity ?? 0);

    return (
        <TerminalMotionRoot>
            <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 pb-16">
                <JobOrderContextBar
                    activeSection="shift"
                    title="Shift Output & Material Usage"
                    subtitle="Record what was made this shift, confirm material usage, and review submitted shift runs."
                    queueOptions={state.queue}
                    selectedJobOrderId={state.selectedJoId}
                    selectedJobOrderNo={joNo}
                    onSelectJobOrder={state.selectJobOrder}
                    showOrderPicker
                    onRefresh={state.refresh}
                    isRefreshing={state.isRefreshing}
                />

                {state.isInitialLoading && !state.detail ? (
                    <div className="space-y-4">
                        <Skeleton className="h-20 w-full rounded-xl" />
                        <Skeleton className="h-72 w-full rounded-2xl" />
                    </div>
                ) : !state.detail ? (
                    <LockedGateCard
                        title="No Production Order Selected"
                        reason="Select a production order from the dropdown above or open one from the Production Queue."
                        unlockHref={TERMINAL_ROUTES.queue}
                        unlockLabel="Go to Production Queue"
                    />
                ) : (
                    <>
                        <OrderProgressStrip
                            status={state.detail.status}
                            producedQty={producedQty}
                            targetQty={targetQty}
                            allMaterialsStaged={state.allMaterialsStaged}
                            completedSteps={completedSteps}
                            totalSteps={state.steps.length}
                        />

                        {/* Compact Order Context Header */}
                        <div className="flex flex-col gap-4 rounded-2xl border border-border/80 bg-card p-4 shadow-2xs sm:p-5 lg:flex-row lg:items-center lg:justify-between">
                            <div className="min-w-0 space-y-1.5">
                                <div className="flex flex-wrap items-center gap-2">
                                    <h2 className="text-lg font-extrabold tracking-tight text-foreground sm:text-xl">
                                        {dash(joNo)}
                                    </h2>
                                    <JobOrderStatusBadge status={state.detail.status} className="text-xs" />
                                </div>
                                <p className="truncate text-sm font-semibold text-foreground">
                                    {dash(state.detail.product_description)}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                    Target:{" "}
                                    <strong className="font-mono text-foreground">
                                        {formatQty(targetQty)} {state.detail.uom_shortcut || ""}
                                    </strong>{" "}
                                    · Produced:{" "}
                                    <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                                        {formatQty(producedQty)} {state.detail.uom_shortcut || ""}
                                    </strong>{" "}
                                    · Steps:{" "}
                                    <strong className="text-foreground">
                                        {completedSteps}/{state.steps.length}
                                    </strong>
                                </p>
                            </div>
                            {isInProd ? (
                                <div className="flex flex-wrap items-center gap-2 shrink-0">
                                    <Button
                                        type="button"
                                        disabled={state.completingProduction}
                                        onClick={() => setQaModalOpen(true)}
                                        className="gap-1.5 bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-500"
                                    >
                                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                                        Proceed to Final QA Inspection
                                    </Button>
                                </div>
                            ) : null}
                        </div>

                        {/* Top 2 Workspace Tabs: Record Shift Output | Submitted Shift History */}
                        <div
                            role="tablist"
                            aria-label="Shift output views"
                            className="flex flex-wrap gap-2 border-b border-border/80 pb-3"
                        >
                            <button
                                type="button"
                                role="tab"
                                aria-selected={activeTab === "record"}
                                onClick={() => setActiveTab("record")}
                                className={cn(
                                    "inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                    activeTab === "record"
                                        ? "border-primary bg-primary/10 text-primary"
                                        : "border-border/70 bg-card text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                                )}
                            >
                                <ClipboardList className="h-4 w-4" aria-hidden="true" />
                                Record Shift Output
                            </button>
                            <button
                                type="button"
                                role="tab"
                                aria-selected={activeTab === "history"}
                                onClick={() => setActiveTab("history")}
                                className={cn(
                                    "inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                    activeTab === "history"
                                        ? "border-primary bg-primary/10 text-primary"
                                        : "border-border/70 bg-card text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                                )}
                            >
                                <History className="h-4 w-4" aria-hidden="true" />
                                Submitted Shift History ({state.submittedShifts.length})
                            </button>
                        </div>

                        <MotionTabPanel tabKey={activeTab}>
                            {activeTab === "history" ? (
                                <SubmittedShiftHistoryTab
                                    detail={state.detail}
                                    shifts={state.submittedShifts}
                                    timeZone={state.timeZone}
                                    isRefreshing={state.isRefreshing}
                                />
                            ) : !isInProd ? (
                                <LockedGateCard
                                    title="Shift Entry Locked — Production Not Running"
                                    reason={`This order is currently "${dash(state.detail.status)}". Shift output can only be recorded while the order is In Production.`}
                                    secondaryHint="You can still review previously submitted runs on the Submitted Shift History tab."
                                    unlockHref={buildTerminalHref(TERMINAL_ROUTES.floor, state.selectedJoId, joNo)}
                                    unlockLabel="Go to Floor Execution"
                                />
                            ) : !hasCompletedTimer ? (
                                <LockedGateCard
                                    title="Complete an Operator Timer First"
                                    reason="At least one operator must clock in and stop their shift timer on Floor Execution before shift output can be submitted."
                                    unlockHref={buildTerminalHref(TERMINAL_ROUTES.floor, state.selectedJoId, joNo)}
                                    unlockLabel="Go to Floor Execution"
                                />
                            ) : (
                                <div className="space-y-4">
                                    {/* Pending Shift Recovery Banner (shown only if interrupted sessions exist) */}
                                    {state.recoverableSessions.length > 0 ? (
                                        <div className="space-y-2.5 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4">
                                            <div className="flex items-start gap-2 text-sm font-bold text-amber-900 dark:text-amber-300">
                                                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
                                                <span>Pending Interrupted Shift Session Detected</span>
                                            </div>
                                            <p className="text-xs text-muted-foreground">
                                                Resume the pending shift below instead of re-entering the same output twice.
                                            </p>
                                            <div className="space-y-2">
                                                {state.recoverableSessions.map((sess) => (
                                                    <div
                                                        key={sess.sessionKey}
                                                        className="flex flex-col gap-2 rounded-xl border border-amber-500/30 bg-background p-3 sm:flex-row sm:items-center sm:justify-between"
                                                    >
                                                        <div className="text-xs">
                                                            <p className="font-bold text-foreground">
                                                                {sess.shiftName} · {sess.productionDate} · Good:{" "}
                                                                {formatQty(sess.goodQuantity)} · Rejected:{" "}
                                                                {formatQty(sess.rejectedQuantity)}
                                                            </p>
                                                            {sess.recoveryError?.message ? (
                                                                <p className="text-destructive">{sess.recoveryError.message}</p>
                                                            ) : null}
                                                        </div>
                                                        <div className="flex items-center gap-2">
                                                            {sess.canResume ? (
                                                                <Button
                                                                    type="button"
                                                                    size="sm"
                                                                    disabled={state.recoveryBusy}
                                                                    onClick={() => void state.handleResumeSession(sess.sessionKey)}
                                                                    className="min-h-10 text-xs font-semibold"
                                                                >
                                                                    Resume Shift
                                                                </Button>
                                                            ) : null}
                                                            {sess.canDiscard ? (
                                                                <Button
                                                                    type="button"
                                                                    size="sm"
                                                                    variant="outline"
                                                                    disabled={state.recoveryBusy}
                                                                    onClick={() =>
                                                                        void state.handleCancelSession(
                                                                            sess.sessionKey,
                                                                            "Discarded from Shift Output terminal"
                                                                        )
                                                                    }
                                                                    className="min-h-10 text-xs font-semibold text-destructive"
                                                                >
                                                                    Discard
                                                                </Button>
                                                            ) : null}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    ) : null}

                                    {/* Saved Draft Banner (shown only if a saved draft exists) */}
                                    {state.savedDraft && !state.submittedSuccess ? (
                                        <div className="flex flex-col items-start justify-between gap-2 rounded-xl border border-primary/30 bg-primary/[0.04] px-4 py-3 sm:flex-row sm:items-center">
                                            <div className="text-xs">
                                                <p className="font-bold text-foreground">Saved Draft Available</p>
                                                <p className="text-muted-foreground">
                                                    Last saved {formatZoneDateTime(state.savedDraft.savedAt, state.timeZone)} (Rev{" "}
                                                    {state.savedDraft.revision}).
                                                </p>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-2">
                                                <Button
                                                    type="button"
                                                    variant="outline"
                                                    size="sm"
                                                    disabled={state.discardingDraft}
                                                    onClick={state.restoreSavedDraft}
                                                    className="gap-1.5 text-xs font-semibold"
                                                >
                                                    <RotateCcw className="h-3.5 w-3.5" />
                                                    Restore Draft
                                                </Button>
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="sm"
                                                    disabled={state.discardingDraft}
                                                    onClick={() => void state.handleDiscardDraft()}
                                                    className="gap-1.5 text-xs font-semibold text-destructive hover:bg-destructive/10 hover:text-destructive"
                                                >
                                                    {state.discardingDraft ? "Discarding..." : "Discard Draft"}
                                                </Button>
                                            </div>
                                        </div>
                                    ) : null}

                                    <ShiftRecordSteps
                                        key={`${state.selectedJoId ?? "none"}-${state.sessionKey}`}
                                        detail={state.detail}
                                        steps={state.steps}
                                        operators={state.operators}
                                        users={state.users}
                                        statusHistory={state.statusHistory}
                                        timeZone={state.timeZone}
                                        sessionKey={state.sessionKey}
                                        shiftName={state.shiftName}
                                        setShiftName={state.setShiftName}
                                        productionDay={state.productionDay}
                                        productionDate={state.productionDate}
                                        setProductionDate={state.setProductionDate}
                                        goodQty={state.goodQty}
                                        setGoodQty={state.setGoodQty}
                                        rejectedQty={state.rejectedQty}
                                        setRejectedQty={state.setRejectedQty}
                                        rejectionReasons={state.rejectionReasons}
                                        selectedReasonId={state.selectedReasonId}
                                        setSelectedReasonId={state.setSelectedReasonId}
                                        rejectionRemarks={state.rejectionRemarks}
                                        setRejectionRemarks={state.setRejectionRemarks}
                                        sessionRemarks={state.sessionRemarks}
                                        setSessionRemarks={state.setSessionRemarks}
                                        varianceReason={state.varianceReason}
                                        setVarianceReason={state.setVarianceReason}
                                        approveVariance={state.approveVariance}
                                        setApproveVariance={state.setApproveVariance}
                                        evidenceFiles={state.evidenceFiles}
                                        setEvidenceFiles={state.setEvidenceFiles}
                                        reservationRows={state.reservationRows}
                                        expectedByKey={state.expectedByKey}
                                        actualQtyMap={state.actualQtyMap}
                                        materialDiagnostics={state.materialDiagnostics}
                                        setMaterialActualQty={state.setMaterialActualQty}
                                        resetMaterialToExpected={state.resetMaterialToExpected}
                                        savingDraft={state.savingDraft}
                                        submittingShift={state.submittingShift}
                                        submittedSuccess={state.submittedSuccess}
                                        onSaveDraft={() => void state.handleSaveDraft()}
                                        onSubmitShift={state.handleSubmitShift}
                                        onStartNewShift={state.startNewShiftEntry}
                                        onOpenTopUp={setTopUpRow}
                                    />
                                </div>
                            )}
                        </MotionTabPanel>

                        <AddMaterialStockModal
                            open={Boolean(topUpRow)}
                            onOpenChange={(open) => !open && setTopUpRow(null)}
                            jobOrderId={state.selectedJoId || 0}
                            material={topUpRow}
                            timeZone={state.timeZone}
                            onAdded={state.refresh}
                        />

                        <OrderLifecycleActionModal
                            open={qaModalOpen}
                            onOpenChange={setQaModalOpen}
                            action="complete-production"
                            jobOrderNo={joNo}
                            loading={state.completingProduction}
                            onConfirm={(input) => state.handleCompleteProduction(input)}
                        />
                    </>
                )}

                <ScrollQuickNav />
            </div>
        </TerminalMotionRoot>
    );
}
