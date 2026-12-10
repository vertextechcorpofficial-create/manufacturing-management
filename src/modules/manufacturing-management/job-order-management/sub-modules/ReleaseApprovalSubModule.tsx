"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft, CheckCircle2, ClipboardList, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StageLockedNotice } from "../components/PlanningStageBar";
import { DraftJobPickerCard } from "../components/DraftJobPickerCard";
import { useDraftJobOrderStage } from "../hooks/useDraftJobOrderStage";
import {
    JOB_ORDER_SUBMODULE_SLUGS,
    buildSubmoduleHref,
    getStageMeta,
    normalizePlanningStage
} from "../stage-config";

export function ReleaseApprovalSubModule() {
    const pathname = usePathname();
    const router = useRouter();
    const {
        eligibleJobsForStage,
        activeJob,
        batchId,
        batchJobs,
        stageUnlocked,
        completedStage,
        loadingJobs,
        details,
        loadingDetails,
        selectJob,
        releasing,
        releaseActiveJob
    } = useDraftJobOrderStage("release_approval");

    const handleReleaseSingle = async () => {
        if (!activeJob) return;
        const joId = Number(activeJob.job_order_id ?? activeJob.id ?? 0);
        if (!joId) return;
        const ok = await releaseActiveJob(joId, activeJob.jo_id);
        if (ok) {
            router.push(buildSubmoduleHref(pathname, JOB_ORDER_SUBMODULE_SLUGS.register, { jo: activeJob.jo_id }));
        }
    };

    const handleReleaseBatch = async () => {
        let allOk = true;
        for (const job of batchJobs) {
            const joId = Number(job.job_order_id ?? job.id ?? 0);
            if (!joId) continue;
            const ok = await releaseActiveJob(joId, job.jo_id);
            if (!ok) allOk = false;
        }
        if (allOk) {
            router.push(buildSubmoduleHref(pathname, JOB_ORDER_SUBMODULE_SLUGS.register));
        }
    };

    return (
        <div className="space-y-4">
            {!activeJob ? (
                <DraftJobPickerCard
                    stage="release_approval"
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
                    requestedStage="release_approval"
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
                                    <ShieldCheck className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                                    <h1 className="text-lg font-bold text-foreground">
                                        Release approval — {activeJob.jo_id}
                                    </h1>
                                    <Badge variant="secondary">Ready for Release</Badge>
                                </div>
                                <p className="text-xs text-muted-foreground mt-0.5">
                                    Final review gate. Releasing transitions the Job Order from Draft to For Picking and initializes material reservations & routing tasks.
                                </p>
                            </div>
                        </div>

                        <div className="flex items-center gap-2">
                            <Button asChild variant="outline" size="sm">
                                <Link href={buildSubmoduleHref(pathname, JOB_ORDER_SUBMODULE_SLUGS.register, { jo: activeJob.jo_id })}>
                                    <ClipboardList className="mr-1.5 h-3.5 w-3.5" />
                                    Keep as Draft
                                </Link>
                            </Button>
                            {batchJobs.length > 1 && (
                                <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    disabled={releasing || loadingDetails}
                                    onClick={() => void handleReleaseBatch()}
                                >
                                    {releasing && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                                    Release All ({batchJobs.length} JOs)
                                </Button>
                            )}
                            <Button
                                type="button"
                                size="sm"
                                disabled={releasing || loadingDetails}
                                onClick={() => void handleReleaseSingle()}
                            >
                                {releasing ? (
                                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                ) : (
                                    <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                                )}
                                Approve & Release Production Run
                            </Button>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <div className="rounded-lg border border-border/70 bg-muted/20 p-3">
                            <div className="text-[11px] font-medium text-muted-foreground">Job Order</div>
                            <div className="text-sm font-bold font-mono mt-0.5">{activeJob.jo_id}</div>
                            <div className="text-xs text-muted-foreground truncate">{activeJob.product_name}</div>
                        </div>
                        <div className="rounded-lg border border-border/70 bg-muted/20 p-3">
                            <div className="text-[11px] font-medium text-muted-foreground">Target Quantity</div>
                            <div className="text-sm font-bold font-mono mt-0.5">
                                {Number(activeJob.quantity || 0).toLocaleString()} {activeJob.unit_of_measurement || "pcs"}
                            </div>
                            <div className="text-xs text-muted-foreground">Shift: {activeJob.shift_option || "8"}h/day</div>
                        </div>
                        <div className="rounded-lg border border-border/70 bg-muted/20 p-3">
                            <div className="text-[11px] font-medium text-muted-foreground">Schedule</div>
                            <div className="text-sm font-semibold mt-0.5">
                                {activeJob.start_date ? String(activeJob.start_date).slice(0, 10) : "TBD"} → {activeJob.due_date ? String(activeJob.due_date).slice(0, 10) : "TBD"}
                            </div>
                            <div className="text-xs text-muted-foreground">Priority: {activeJob.priority ?? 0}</div>
                        </div>
                        <div className="rounded-lg border border-border/70 bg-muted/20 p-3">
                            <div className="text-[11px] font-medium text-muted-foreground">Stage Checkpoint</div>
                            <div className="text-sm font-semibold mt-0.5 text-emerald-600 dark:text-emerald-400">
                                {completedStage ? getStageMeta(completedStage).label : "Legacy Draft"}
                            </div>
                            <div className="text-xs text-muted-foreground">
                                {details?.components?.length || 0} BOM items · {details?.routings?.length || 0} routing steps
                            </div>
                        </div>
                    </div>

                    {activeJob.remarks && (
                        <div className="rounded-lg border border-border/60 bg-muted/10 p-3 text-xs">
                            <span className="font-semibold text-foreground">Remarks: </span>
                            <span className="text-muted-foreground">{activeJob.remarks}</span>
                        </div>
                    )}

                    {batchJobs.length > 1 && (
                        <div className="space-y-2">
                            <div className="text-xs font-semibold text-foreground">
                                Consolidated Batch Job Orders ({batchJobs.length})
                            </div>
                            <div className="divide-y divide-border/60 rounded-lg border border-border/70">
                                {batchJobs.map((job) => {
                                    const stage = normalizePlanningStage(job.planning_stage);
                                    return (
                                        <div key={String(job.job_order_id ?? job.jo_id)} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                                            <div className="flex items-center gap-2">
                                                <span className="font-mono font-bold">{job.jo_id}</span>
                                                <span className="text-muted-foreground">{job.product_name}</span>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <span className="font-mono">{Number(job.quantity || 0).toLocaleString()}</span>
                                                <Badge variant="outline" className="text-[10px]">
                                                    {stage ? getStageMeta(stage).shortLabel : "Draft"}
                                                </Badge>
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
