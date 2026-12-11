"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
    CheckCircle2,
    ClipboardList,
    Clock,
    GitBranch,
    Layers,
    MoreHorizontal,
    PauseCircle,
    Play,
    Undo2,
    Wrench,
    XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import {
    isCancellableJobOrderStatus,
    isJobOrderStatus,
    JOB_ORDER_STATUS,
} from "../shared/job-order-status";
import { JobOrderStatusBadge } from "../shared/components/JobOrderStatusBadge";
import { MotionTabPanel, TerminalMotionRoot } from "../shared/components/MotionPrimitives";
import { JobOrderContextBar } from "../shared/components/JobOrderContextBar";
import { LockedGateCard, OrderProgressStrip, WhatsNextBanner } from "../shared/components/OrderGuidance";
import { ScrollQuickNav } from "../shared/components/ScrollQuickNav";
import {
    OrderLifecycleActionModal,
    type OrderLifecycleActionType,
} from "../shared/components/OrderLifecycleActionModal";
import { OrderCancellationReturnModal } from "../shared/components/OrderCancellationReturnModal";
import { buildTerminalHref, dash, formatQty, getOperatorFullName, TERMINAL_ROUTES } from "../shared/labels";
import type { ProductionStep } from "../shared/types";
import { useWorkstationOperators } from "./hooks/useWorkstationOperators";
import { ProductionStepsTab } from "./components/ProductionStepsTab";
import { ShiftTimelineTab } from "./components/ShiftTimelineTab";
import { OutputAndMaterialsTab } from "./components/OutputAndMaterialsTab";
import {
    AssignWorkstationsModal,
    CompleteStepConfirmModal,
    MachineBreakdownModal,
    OperatorRosterModal,
    type RosterModalTarget,
} from "./components/FloorModals";

type FloorTabKey = "steps" | "timeline" | "materials";

export default function WorkstationOperatorsModule({
    initialJobOrderId,
    initialJobOrderNo,
    initialTab = "steps",
}: {
    initialJobOrderId: number | null;
    initialJobOrderNo: string | null;
    initialTab?: string;
}) {
    const {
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
        refresh,
        runOperatorMutation,
        handleCompleteStep,
        handleWorkflowAction,
    } = useWorkstationOperators(initialJobOrderId, initialJobOrderNo);

    const [activeTab, setActiveTab] = useState<FloorTabKey>(
        initialTab === "timeline" || initialTab === "materials" ? initialTab : "steps"
    );

    // Focused modals
    const [assignWsOpen, setAssignWsOpen] = useState(false);
    const [assignWsFocusStep, setAssignWsFocusStep] = useState<ProductionStep | null>(null);
    const [rosterTarget, setRosterTarget] = useState<RosterModalTarget | null>(null);
    const [breakdownStep, setBreakdownStep] = useState<ProductionStep | null>(null);
    const [completeStepTarget, setCompleteStepTarget] = useState<ProductionStep | null>(null);
    const [lifecycleAction, setLifecycleAction] = useState<OrderLifecycleActionType | null>(null);
    const [cancelMode, setCancelMode] = useState<"cancel" | "return" | null>(null);

    const joNo = detail?.job_order_no || detail?.jo_id || "";
    const status = detail?.status || null;
    const isForPicking = isJobOrderStatus(status, JOB_ORDER_STATUS.FOR_PICKING, JOB_ORDER_STATUS.DRAFT);
    const isPicked = isJobOrderStatus(status, JOB_ORDER_STATUS.PICKED);
    const isInProd = isJobOrderStatus(status, JOB_ORDER_STATUS.IN_PRODUCTION);
    const isHeld = isJobOrderStatus(status, JOB_ORDER_STATUS.ON_HOLD, JOB_ORDER_STATUS.QA_HOLD);
    const isReadOnly = isJobOrderStatus(
        status,
        JOB_ORDER_STATUS.CANCELLED,
        JOB_ORDER_STATUS.ON_HOLD,
        JOB_ORDER_STATUS.QA_HOLD,
        JOB_ORDER_STATUS.PRODUCTION_COMPLETED,
        JOB_ORDER_STATUS.FOR_QA_RECONCILIATION,
        JOB_ORDER_STATUS.FOR_CLOSING,
        JOB_ORDER_STATUS.CLOSED
    );
    const canChangeWorkstations = !isJobOrderStatus(
        status,
        JOB_ORDER_STATUS.CANCELLED,
        JOB_ORDER_STATUS.PRODUCTION_COMPLETED,
        JOB_ORDER_STATUS.FOR_QA_RECONCILIATION,
        JOB_ORDER_STATUS.FOR_CLOSING,
        JOB_ORDER_STATUS.CLOSED
    );
    const runningTimerStepIds = useMemo(
        () =>
            new Set(
                operators
                    .filter((o) => !o.is_placeholder && o.is_active !== false && Boolean(o.started_at && !o.stopped_at))
                    .map((o) => Number(o.task_id))
                    .filter((id) => id > 0)
            ),
        [operators]
    );

    const completedSteps = sortedSteps.filter((s) =>
        ["completed", "done", "closed"].includes(String(s.status || "").trim().toLowerCase())
    ).length;
    const targetQty = Number(detail?.target_quantity ?? detail?.quantity ?? 0);
    const producedQty = Number(
        progress?.jobOrder?.producedQuantity ?? detail?.producedQty ?? detail?.completed_quantity ?? 0
    );
    const openStepBreakdown = sortedSteps.find((s) => Boolean(s.open_breakdown)) || null;
    const hasCompletedTimer = operators.some((o) => !o.is_placeholder && Boolean(o.started_at && o.stopped_at));

    const replacementOptions = useMemo(() => {
        if (!rosterTarget) return [];
        const assignedOnStep = new Set(
            operators
                .filter((o) => Number(o.task_id) === Number(rosterTarget.step.id) && o.is_active !== false)
                .map((o) => Number(o.user_id))
        );
        return users
            .map((u) => {
                const uid = Number(u.user_id || u.id);
                if (!uid || assignedOnStep.has(uid)) return null;
                const busy = busyOperatorByUserId.get(uid);
                if (busy && busy.taskId !== rosterTarget.step.id) return null;
                return {
                    value: String(uid),
                    label: getOperatorFullName(u),
                    sublabel: u.user_position || u.position || "Operator",
                };
            })
            .filter((x): x is NonNullable<typeof x> => x !== null);
    }, [rosterTarget, operators, users, busyOperatorByUserId]);

    const whatsNext = useMemo(() => {
        if (!detail) return null;
        if (isForPicking) {
            return {
                title: "Pick and stage materials first",
                description: "Move reserved materials to the floor bin in Material Staging before starting production.",
                tone: "warning" as const,
                actionHref: `${TERMINAL_ROUTES.materialStaging}?jo=${encodeURIComponent(joNo)}`,
                actionLabel: "Go to Material Staging",
            };
        }
        if (isPicked && stepCrewReadiness.length > 0) {
            return {
                title: `Assign required crew (${stepCrewReadiness.length} step${stepCrewReadiness.length > 1 ? "s" : ""} short)`,
                description: `Production cannot start until these steps meet crew headcount: ${stepCrewReadiness.map((s) => `${s.stepName} (${s.staffed}/${s.required})`).join(", ")}.`,
                tone: "warning" as const,
            };
        }
        if (isPicked) {
            return {
                title: "Ready to start production",
                description: "All materials are staged and every production step has its required crew.",
                tone: "success" as const,
            };
        }
        if (openStepBreakdown) {
            return {
                title: `Open breakdown on Step ${openStepBreakdown.sequence_order}: ${openStepBreakdown.name}`,
                description: "Repair and restore the workstation in Machine Breakdown Tracker before completing this step.",
                tone: "danger" as const,
                actionHref: TERMINAL_ROUTES.breakdownTracker,
                actionLabel: "Open Breakdown Tracker",
            };
        }
        if (
            isInProd &&
            targetQty > 0 &&
            producedQty >= targetQty &&
            completedSteps === sortedSteps.length &&
            sortedSteps.length > 0
        ) {
            return {
                title: "Ready for Final QA Inspection",
                description:
                    "All steps and target output are complete. Use Proceed to Final QA Inspection above to move this order to For QA and Reconciliation.",
                tone: "success" as const,
            };
        }
        if (isInProd && hasCompletedTimer) {
            return {
                title: "Ready to record shift output",
                description: "When your shift ends, record good/rejected units and material usage on the Shift Output page.",
                tone: "info" as const,
                actionHref: buildTerminalHref(TERMINAL_ROUTES.shift, selectedJoId, joNo),
                actionLabel: "Go to Shift Output",
            };
        }
        return null;
    }, [
        detail,
        isForPicking,
        isPicked,
        stepCrewReadiness,
        openStepBreakdown,
        isInProd,
        hasCompletedTimer,
        targetQty,
        producedQty,
        completedSteps,
        sortedSteps.length,
        joNo,
        selectedJoId,
    ]);

    const showPrimaryFinalQa =
        isInProd && targetQty > 0 && producedQty >= targetQty && completedSteps === sortedSteps.length && sortedSteps.length > 0;

    const renderPrimaryHeaderAction = () => {
        if (!detail) return null;
        if (isPicked) {
            const blockedByCrew = stepCrewReadiness.length > 0 || !allMaterialsStaged;
            return (
                <Button
                    type="button"
                    disabled={blockedByCrew || workflowSubmitting}
                    title={
                        !allMaterialsStaged
                            ? "Stage all required materials first."
                            : stepCrewReadiness.length > 0
                                ? "Assign required crew to every step before starting."
                                : undefined
                    }
                    onClick={() => void handleWorkflowAction("start-production")}
                    className="gap-1.5 bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                    <Play className="h-4 w-4" aria-hidden="true" />
                    {workflowSubmitting ? "Starting..." : "Start Production"}
                </Button>
            );
        }
        if (isHeld) {
            return (
                <Button
                    type="button"
                    disabled={Boolean(openStepBreakdown) || workflowSubmitting}
                    title={openStepBreakdown ? "Restore the machine in Breakdown Tracker before resuming." : undefined}
                    onClick={() => setLifecycleAction("resume-production")}
                    className="gap-1.5 bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    Resume Production
                </Button>
            );
        }
        if (showPrimaryFinalQa) {
            return (
                <Button
                    type="button"
                    disabled={workflowSubmitting}
                    onClick={() => setLifecycleAction("complete-production")}
                    className="gap-1.5 bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    Proceed to Final QA Inspection
                </Button>
            );
        }
        return null;
    };

    return (
        <TerminalMotionRoot>
            <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 pb-16">
                <JobOrderContextBar
                    title="Floor Execution"
                    subtitle="Run production steps, clock operators in and out, and track live workstation progress."
                    queueOptions={queue}
                    selectedJobOrderId={selectedJoId}
                    onSelectJobOrder={selectJobOrder}
                    showOrderPicker
                    onRefresh={refresh}
                    isRefreshing={isRefreshing}
                />

                {isInitialLoading && !detail ? (
                    <div className="space-y-4">
                        <Skeleton className="h-20 w-full rounded-xl" />
                        <Skeleton className="h-28 w-full rounded-2xl" />
                        <Skeleton className="h-64 w-full rounded-2xl" />
                    </div>
                ) : !detail ? (
                    <LockedGateCard
                        title="No Production Order Selected"
                        reason="Choose a production order from the picker above or open one from the Production Queue."
                        unlockHref={TERMINAL_ROUTES.queue}
                        unlockLabel="Go to Production Queue"
                    />
                ) : (
                    <>
                        <OrderProgressStrip
                            status={detail.status}
                            producedQty={producedQty}
                            targetQty={targetQty}
                            allMaterialsStaged={allMaterialsStaged}
                            completedSteps={completedSteps}
                            totalSteps={sortedSteps.length}
                        />

                        {/* Calm Order Overview Card */}
                        <div className="flex flex-col gap-4 rounded-2xl border border-border/80 bg-card p-4 shadow-2xs sm:p-5 lg:flex-row lg:items-center lg:justify-between">
                            <div className="min-w-0 space-y-1.5">
                                <div className="flex flex-wrap items-center gap-2">
                                    <h2 className="text-lg font-extrabold tracking-tight text-foreground sm:text-xl">
                                        {dash(joNo)}
                                    </h2>
                                    <JobOrderStatusBadge status={detail.status} className="text-xs" />
                                    {detail.parent_job_order_no ? (
                                        <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                                            Linked to {detail.parent_job_order_no}
                                        </span>
                                    ) : null}
                                </div>
                                <p className="text-sm font-semibold text-foreground">
                                    {dash(detail.product_description)}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                    Target:{" "}
                                    <strong className="font-mono text-foreground">
                                        {formatQty(targetQty)} {detail.uom_shortcut || ""}
                                    </strong>{" "}
                                    · Produced:{" "}
                                    <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                                        {formatQty(producedQty)} {detail.uom_shortcut || ""}
                                    </strong>{" "}
                                    · Steps:{" "}
                                    <strong className="text-foreground">
                                        {completedSteps}/{sortedSteps.length}
                                    </strong>
                                </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                                {renderPrimaryHeaderAction()}

                                <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <Button type="button" variant="outline" size="sm" className="gap-1.5 text-xs font-semibold">
                                            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                                            More Actions
                                        </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end" className="w-56">
                                        {canChangeWorkstations && sortedSteps.length > 0 ? (
                                            <DropdownMenuItem
                                                onClick={() => {
                                                    setAssignWsFocusStep(null);
                                                    setAssignWsOpen(true);
                                                }}
                                                className="min-h-10 cursor-pointer"
                                            >
                                                <GitBranch className="mr-2 h-4 w-4" />
                                                Assign / Change Workstations
                                            </DropdownMenuItem>
                                        ) : null}
                                        <DropdownMenuItem asChild className="min-h-10 cursor-pointer">
                                            <Link href={TERMINAL_ROUTES.breakdownTracker}>
                                                <Wrench className="mr-2 h-4 w-4" />
                                                Machine Breakdown Tracker
                                            </Link>
                                        </DropdownMenuItem>

                                        <DropdownMenuSeparator />

                                        {isInProd ? (
                                            <DropdownMenuItem
                                                onClick={() => setLifecycleAction("place-on-hold")}
                                                className="min-h-10 cursor-pointer text-amber-700 dark:text-amber-400"
                                            >
                                                <PauseCircle className="mr-2 h-4 w-4" />
                                                Place on Hold
                                            </DropdownMenuItem>
                                        ) : null}
                                        {isInProd && !showPrimaryFinalQa ? (
                                            <DropdownMenuItem
                                                onClick={() => setLifecycleAction("complete-production")}
                                                className="min-h-10 cursor-pointer text-emerald-700 dark:text-emerald-400"
                                            >
                                                <CheckCircle2 className="mr-2 h-4 w-4" />
                                                Proceed to Final QA Inspection
                                            </DropdownMenuItem>
                                        ) : null}
                                        {isReadOnly ? (
                                            <DropdownMenuItem
                                                onClick={() => setCancelMode("return")}
                                                className="min-h-10 cursor-pointer text-amber-700 dark:text-amber-400"
                                            >
                                                <Undo2 className="mr-2 h-4 w-4" />
                                                Return Unused Stock
                                            </DropdownMenuItem>
                                        ) : null}
                                        {isCancellableJobOrderStatus(status) ? (
                                            <DropdownMenuItem
                                                onClick={() => setCancelMode("cancel")}
                                                className="min-h-10 cursor-pointer text-destructive focus:text-destructive"
                                            >
                                                <XCircle className="mr-2 h-4 w-4" />
                                                Cancel Order &amp; Return Stock
                                            </DropdownMenuItem>
                                        ) : null}
                                        {(isInProd || isHeld) ? (
                                            <DropdownMenuItem
                                                onClick={() => setLifecycleAction("terminate-production")}
                                                className="min-h-10 cursor-pointer text-destructive focus:text-destructive"
                                            >
                                                <XCircle className="mr-2 h-4 w-4" />
                                                Terminate Permanently
                                            </DropdownMenuItem>
                                        ) : null}
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            </div>
                        </div>

                        {whatsNext ? <WhatsNextBanner {...whatsNext} /> : null}

                        {/* Locked Gate if materials aren't picked yet */}
                        {isForPicking ? (
                            <LockedGateCard
                                title="Floor Execution Locked — Materials Not Staged Yet"
                                reason="Pick and stage all required materials to the floor bin before running workstations and operator timers."
                                secondaryHint="You can still review Output & Floor Stock below or assign workstations from More Actions."
                                unlockHref={`${TERMINAL_ROUTES.materialStaging}?jo=${encodeURIComponent(joNo)}`}
                                unlockLabel="Go to Material Staging"
                            />
                        ) : null}

                        {/* 3 Calm Sub-Tabs (decluttering Page 2) */}
                        <div className="space-y-4">
                            <div
                                role="tablist"
                                aria-label="Floor execution sections"
                                className="flex flex-wrap gap-2 border-b border-border/80 pb-3"
                            >
                                {[
                                    { key: "steps" as const, label: `Steps & Operators (${sortedSteps.length})`, icon: ClipboardList },
                                    { key: "timeline" as const, label: "Shift Timeline", icon: Clock },
                                    { key: "materials" as const, label: "Output & Floor Stock", icon: Layers },
                                ].map((tab) => {
                                    const Icon = tab.icon;
                                    const active = activeTab === tab.key;
                                    return (
                                        <button
                                            key={tab.key}
                                            type="button"
                                            role="tab"
                                            aria-selected={active}
                                            onClick={() => setActiveTab(tab.key)}
                                            className={cn(
                                                "inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
                                                active
                                                    ? "border-primary bg-primary/10 text-primary"
                                                    : "border-border/70 bg-card text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                                            )}
                                        >
                                            <Icon className="h-4 w-4" aria-hidden="true" />
                                            <span>{tab.label}</span>
                                        </button>
                                    );
                                })}
                            </div>

                            <MotionTabPanel tabKey={activeTab}>
                                {activeTab === "steps" ? (
                                    <ProductionStepsTab
                                        detail={detail}
                                        steps={sortedSteps}
                                        operators={operators}
                                        assignedPersonnel={assignedPersonnel}
                                        users={users}
                                        materials={materials}
                                        busyOperatorByUserId={busyOperatorByUserId}
                                        timeZone={timeZone}
                                        canRunTimers={isInProd}
                                        readOnly={isReadOnly}
                                        canChangeWorkstation={canChangeWorkstations}
                                        pendingActionKey={pendingActionKey}
                                        onAssignOperator={(step, userId) =>
                                            void runOperatorMutation(
                                                `assign:${step.id}`,
                                                {
                                                    action: "assign-operator",
                                                    taskId: step.id,
                                                    routingId: step.routing_id ?? undefined,
                                                    userId,
                                                    joId: joNo,
                                                },
                                                "Operator assigned to production step."
                                            )
                                        }
                                        onStartTimer={(step, userId) =>
                                            void runOperatorMutation(
                                                `${step.id}:${userId}`,
                                                {
                                                    action: "start-timer",
                                                    taskId: step.id,
                                                    routingId: step.routing_id ?? undefined,
                                                    userId,
                                                    joId: joNo,
                                                },
                                                "Operator timer started."
                                            )
                                        }
                                        onStopTimer={(step, userId) =>
                                            void runOperatorMutation(
                                                `${step.id}:${userId}`,
                                                {
                                                    action: "stop-timer",
                                                    taskId: step.id,
                                                    routingId: step.routing_id ?? undefined,
                                                    userId,
                                                    joId: joNo,
                                                },
                                                "Operator timer stopped."
                                            )
                                        }
                                        onOpenRosterModal={setRosterTarget}
                                        onOpenBreakdown={setBreakdownStep}
                                        onChangeWorkstation={(step) => {
                                            setAssignWsFocusStep(step);
                                            setAssignWsOpen(true);
                                        }}
                                        onRequestCompleteStep={setCompleteStepTarget}
                                    />
                                ) : activeTab === "timeline" ? (
                                    <ShiftTimelineTab
                                        steps={sortedSteps}
                                        operators={operators}
                                        breakdownTickets={breakdownTickets}
                                        shiftSessions={shiftSessions}
                                        timeZone={timeZone}
                                    />
                                ) : (
                                    <OutputAndMaterialsTab
                                        detail={detail}
                                        progress={progress}
                                        isRefreshing={isRefreshing}
                                    />
                                )}
                            </MotionTabPanel>
                        </div>

                        {/* Focused Modals */}
                        <AssignWorkstationsModal
                            open={assignWsOpen}
                            onOpenChange={(next) => {
                                setAssignWsOpen(next);
                                if (!next) setAssignWsFocusStep(null);
                            }}
                            jobOrder={detail}
                            steps={sortedSteps}
                            focusStep={assignWsFocusStep}
                            runningTimerStepIds={runningTimerStepIds}
                            onSaved={refresh}
                        />

                        <OperatorRosterModal
                            target={rosterTarget}
                            timeZone={timeZone}
                            onClose={() => setRosterTarget(null)}
                            replacementOptions={replacementOptions}
                            submitting={Boolean(pendingActionKey)}
                            onSubmit={async (payload) => {
                                if (!rosterTarget) return false;
                                const action =
                                    rosterTarget.mode === "swap"
                                        ? "swap-operator"
                                        : rosterTarget.mode === "edit-times"
                                            ? "edit-times"
                                            : "remove-operator";
                                return runOperatorMutation(
                                    `roster:${rosterTarget.step.id}:${rosterTarget.operatorUserId}`,
                                    {
                                        action,
                                        taskId: rosterTarget.step.id,
                                        routingId: rosterTarget.step.routing_id ?? undefined,
                                        userId: rosterTarget.operatorUserId,
                                        joId: joNo,
                                        routeOperatorId: rosterTarget.routeOperatorId,
                                        replacementUserId: payload.replacementUserId,
                                        startedAt: payload.startedAt,
                                        stoppedAt: payload.stoppedAt,
                                        changeReason: payload.changeReason,
                                    },
                                    "Operator roster updated."
                                );
                            }}
                        />

                        <MachineBreakdownModal
                            open={Boolean(breakdownStep)}
                            onOpenChange={(open) => !open && setBreakdownStep(null)}
                            jobOrderId={selectedJoId || 0}
                            step={breakdownStep}
                            onSaved={refresh}
                        />

                        <CompleteStepConfirmModal
                            step={completeStepTarget}
                            submitting={Boolean(completeStepTarget && pendingActionKey === `complete:${completeStepTarget.id}`)}
                            onClose={() => setCompleteStepTarget(null)}
                            onConfirm={async () => {
                                if (!completeStepTarget) return;
                                const ok = await handleCompleteStep(completeStepTarget.id);
                                if (ok) setCompleteStepTarget(null);
                            }}
                        />

                        <OrderLifecycleActionModal
                            open={lifecycleAction !== null}
                            onOpenChange={(open) => !open && setLifecycleAction(null)}
                            action={lifecycleAction}
                            jobOrderNo={joNo}
                            loading={workflowSubmitting}
                            onConfirm={async (input) => {
                                if (!lifecycleAction) return false;
                                return handleWorkflowAction(lifecycleAction, input);
                            }}
                        />

                        <OrderCancellationReturnModal
                            open={cancelMode !== null}
                            onOpenChange={(open) => !open && setCancelMode(null)}
                            mode={cancelMode ?? "cancel"}
                            jobOrderId={selectedJoId}
                            jobOrderNo={joNo}
                            onCompleted={refresh}
                        />
                    </>
                )}

                <ScrollQuickNav />
            </div>
        </TerminalMotionRoot>
    );
}
