"use client";

import React, { useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Clock, Loader2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { OperatorSelect } from "../../planning-engineering/components/OperatorSelect";
import {
    calculateCumulativeRouteWorkloadHours,
    calculatePipelinedLineDurationHours,
    resolveProductionShiftHours
} from "../../planning-engineering/utils/production-timing";
import { formatHoursToHMS } from "../../planning-engineering/utils/containerization-helper";
import { StageLockedNotice } from "../components/PlanningStageBar";
import { DraftJobPickerCard } from "../components/DraftJobPickerCard";
import { useDraftJobOrderStage, type DraftJobOrderRecord, type RoutingStepRecord } from "../hooks/useDraftJobOrderStage";
import { JOB_ORDER_SUBMODULE_SLUGS } from "../stage-config";

function deriveInitialCapacityState(job: DraftJobOrderRecord | null) {
    if (!job) {
        return {
            assignments: {} as Record<number, number[]>,
            plannedDate: "",
            dueDate: "",
            shiftOption: "8"
        };
    }
    const persisted = job.assigned_personnel ?? job.assignedPersonnel ?? {};
    const normalized: Record<number, number[]> = {};
    for (const [seq, ids] of Object.entries(persisted)) {
        const seqNum = Number(seq);
        if (Number.isSafeInteger(seqNum) && seqNum > 0 && Array.isArray(ids)) {
            normalized[seqNum] = ids.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0);
        }
    }
    return {
        assignments: normalized,
        plannedDate: job.start_date ? String(job.start_date).slice(0, 10) : "",
        dueDate: job.due_date ? String(job.due_date).slice(0, 10) : "",
        shiftOption: String(resolveProductionShiftHours(job.shift_option))
    };
}

export function CapacityAndScheduleSubModule() {
    const pathname = usePathname();
    const router = useRouter();
    const {
        eligibleJobsForStage,
        activeJob,
        batchId,
        stageUnlocked,
        completedStage,
        loadingJobs,
        details,
        loadingDetails,
        detailsError,
        operators,
        selectJob,
        savingStage,
        saveStageAndContinue
    } = useDraftJobOrderStage("capacity_and_schedule");

    const activeJobKey = activeJob ? String(activeJob.job_order_id ?? activeJob.jo_id) : "";
    const [syncedJobKey, setSyncedJobKey] = useState(activeJobKey);
    const [assignments, setAssignments] = useState<Record<number, number[]>>(() => deriveInitialCapacityState(activeJob).assignments);
    const [plannedDate, setPlannedDate] = useState(() => deriveInitialCapacityState(activeJob).plannedDate);
    const [dueDate, setDueDate] = useState(() => deriveInitialCapacityState(activeJob).dueDate);
    const [shiftOption, setShiftOption] = useState(() => deriveInitialCapacityState(activeJob).shiftOption);

    if (activeJobKey !== syncedJobKey) {
        const next = deriveInitialCapacityState(activeJob);
        setSyncedJobKey(activeJobKey);
        setAssignments(next.assignments);
        setPlannedDate(next.plannedDate);
        setDueDate(next.dueDate);
        setShiftOption(next.shiftOption);
    }

    const toggleOperator = (sequenceOrder: number, opId: number) => {
        setAssignments((prev) => {
            const current = prev[sequenceOrder] || [];
            const exists = current.includes(opId);
            return {
                ...prev,
                [sequenceOrder]: exists ? current.filter((id) => id !== opId) : [...current, opId]
            };
        });
    };

    const timingSummary = useMemo(() => {
        if (!details || !activeJob) return { cumulativeHours: 0, pipelinedHours: 0, estimatedDays: 0 };
        const routings = details.routings || [];
        const baseQuantity = Number(details.bom?.base_quantity || 1);
        const targetQuantity = Number(activeJob.quantity ?? activeJob.target_quantity ?? 1);
        const stepTimings = routings.map((route: RoutingStepRecord) => {
            const setup = Number(route.setup_time_hours || 0);
            const runPerBatch = Number(route.run_time_hours || 0);
            const batches = baseQuantity > 0 ? Math.ceil(targetQuantity / baseQuantity) : 1;
            const totalRun = runPerBatch * batches;
            return {
                sequenceOrder: Number(route.sequence_order || 0),
                setupHours: setup,
                runHours: totalRun,
                totalHours: setup + totalRun
            };
        });
        const cumulativeHours = calculateCumulativeRouteWorkloadHours(
            stepTimings.map((s) => ({ planned_setup_hours: s.setupHours, planned_run_hours: s.runHours }))
        );
        const pipelinedHours = calculatePipelinedLineDurationHours(
            stepTimings.map((s) => ({ planned_setup_hours: s.setupHours, planned_run_hours: s.runHours }))
        );
        const shiftHours = resolveProductionShiftHours(shiftOption);
        const estimatedDays = shiftHours > 0 ? Math.ceil(pipelinedHours / shiftHours) : 0;
        return { cumulativeHours, pipelinedHours, estimatedDays };
    }, [details, activeJob, shiftOption]);

    const handleSaveCapacity = async () => {
        await saveStageAndContinue(
            {
                assignedPersonnel: assignments,
                plannedDate: plannedDate || null,
                dueDate: dueDate || null,
                shiftOption: Number(shiftOption) || 8
            },
            JOB_ORDER_SUBMODULE_SLUGS.standardCostEstimate
        );
    };

    return (
        <div className="space-y-4">
            {!activeJob ? (
                <DraftJobPickerCard
                    stage="capacity_and_schedule"
                    eligibleJobs={eligibleJobsForStage}
                    loading={loadingJobs}
                    onSelectJob={selectJob}
                />
            ) : !stageUnlocked ? (
                <StageLockedNotice
                    joNo={activeJob.jo_id}
                    joId={activeJob.job_order_id ?? activeJob.jo_id}
                    batchId={batchId}
                    completedStage={completedStage}
                    requestedStage="capacity_and_schedule"
                />
            ) : (
                <div className="rounded-xl border border-border/70 bg-card p-5 shadow-sm space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-8 px-2.5 shrink-0"
                                onClick={() => router.replace(pathname, { scroll: false })}
                            >
                                <ArrowLeft className="mr-1 h-3.5 w-3.5" />
                                Back
                            </Button>
                            <div>
                                <div className="flex items-center gap-2">
                                    <Clock className="h-5 w-5 text-primary" />
                                    <h1 className="text-lg font-bold text-foreground">
                                        Capacity and schedule — {activeJob.jo_id}
                                    </h1>
                                </div>
                                <p className="text-xs text-muted-foreground mt-0.5">
                                    {activeJob.product_name} · Review routing workload, shift schedule, and assign operators per routing step.
                                </p>
                            </div>
                        </div>

                        <Button
                            type="button"
                            size="sm"
                            disabled={loadingDetails || savingStage}
                            onClick={() => void handleSaveCapacity()}
                        >
                            {savingStage && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                            Save & Continue to Standard cost estimate
                            <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                        </Button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="rounded-lg border border-border/70 bg-muted/20 p-3">
                            <div className="text-[11px] font-medium text-muted-foreground">Cumulative Workload</div>
                            <div className="text-base font-bold font-mono mt-0.5">
                                {formatHoursToHMS(timingSummary.cumulativeHours)}
                            </div>
                        </div>
                        <div className="rounded-lg border border-border/70 bg-muted/20 p-3">
                            <div className="text-[11px] font-medium text-muted-foreground">Pipelined Line Duration</div>
                            <div className="text-base font-bold font-mono mt-0.5">
                                {formatHoursToHMS(timingSummary.pipelinedHours)}
                            </div>
                        </div>
                        <div className="rounded-lg border border-border/70 bg-muted/20 p-3">
                            <div className="text-[11px] font-medium text-muted-foreground">Estimated Shift Days</div>
                            <div className="text-base font-bold font-mono mt-0.5">
                                {timingSummary.estimatedDays} day{timingSummary.estimatedDays === 1 ? "" : "s"} ({shiftOption}h/shift)
                            </div>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-lg border border-border/60 p-3">
                        <div className="space-y-1">
                            <label className="text-xs font-medium text-muted-foreground">Planned Start Date</label>
                            <Input type="date" value={plannedDate} onChange={(e) => setPlannedDate(e.target.value)} />
                        </div>
                        <div className="space-y-1">
                            <label className="text-xs font-medium text-muted-foreground">Target Due Date</label>
                            <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
                        </div>
                        <div className="space-y-1">
                            <label className="text-xs font-medium text-muted-foreground">Shift Hours / Day</label>
                            <Input
                                type="number"
                                min={1}
                                max={24}
                                step="0.5"
                                value={shiftOption}
                                onChange={(e) => setShiftOption(e.target.value)}
                            />
                        </div>
                    </div>

                    {loadingDetails ? (
                        <div className="py-8 text-center text-sm text-muted-foreground">
                            Loading routing steps and operator directory...
                        </div>
                    ) : detailsError ? (
                        <div className="rounded-lg border border-red-500/30 bg-red-500/5 p-4 text-sm text-red-700 dark:text-red-300">
                            {detailsError}
                        </div>
                    ) : (
                        <div className="space-y-2.5">
                            <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                                <Users className="h-4 w-4 text-primary" />
                                Routing Steps & Operator Assignment ({details?.routings?.length || 0} steps)
                            </div>
                            <div className="divide-y divide-border/60 rounded-lg border border-border/70">
                                {(details?.routings || []).map((route: RoutingStepRecord, idx: number) => {
                                    const seq = Number(route.sequence_order || idx + 1);
                                    const assignedIds = assignments[seq] || [];
                                    return (
                                        <div key={`${seq}-${idx}`} className="flex flex-wrap items-center justify-between gap-3 p-3">
                                            <div className="space-y-0.5 min-w-[200px]">
                                                <div className="flex items-center gap-2">
                                                    <Badge variant="outline" className="font-mono text-[11px]">
                                                        Step {seq}
                                                    </Badge>
                                                    <span className="text-sm font-semibold text-foreground">
                                                        {route.operation_name || route.operation?.operation_name || `Operation #${seq}`}
                                                    </span>
                                                </div>
                                                <div className="text-xs text-muted-foreground">
                                                    Work Center: {route.work_center_name || route.work_center?.work_center_name || "Unassigned"} · Setup: {Number(route.setup_time_hours || 0)}h · Run: {Number(route.run_time_hours || 0)}h/batch
                                                </div>
                                            </div>
                                            <div className="w-full sm:w-80">
                                                <OperatorSelect
                                                    operators={operators}
                                                    assignedIds={assignedIds}
                                                    onToggleOperator={(opId) => toggleOperator(seq, opId)}
                                                    placeholder="Assign operators..."
                                                />
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
