"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Check, Lock, ClipboardList, ArrowRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    JOB_ORDER_STAGE_FLOW,
    JOB_ORDER_SUBMODULE_SLUGS,
    type PlanningStage,
    buildSubmoduleHref,
    getStageMeta,
    isStageUnlocked,
    normalizePlanningStage,
    planningStageIndex,
    resolveNextPlanningStage
} from "../stage-config";

interface PlanningStageBarProps {
    activeStage: PlanningStage;
    completedStage?: string | null;
    joId?: number | string | null;
    joNo?: string | null;
    batchId?: string | null;
    batchJobs?: Array<{ job_order_id?: number; jo_id?: string; product_name?: string; planning_stage?: string | null }>;
    onSelectBatchJob?: (joId: number | string) => void;
}

export function PlanningStageBar({
    activeStage,
    completedStage,
    joId,
    joNo,
    batchId,
    batchJobs = [],
    onSelectBatchJob
}: PlanningStageBarProps) {
    const pathname = usePathname();
    const normalizedCompleted = normalizePlanningStage(completedStage);
    const completedIdx = planningStageIndex(normalizedCompleted);
    const queryParams = {
        ...(joId ? { jo: joId } : {}),
        ...(batchId ? { batch: batchId } : {})
    };

    return (
        <div className="mb-4 rounded-xl border border-border/70 bg-card p-3 sm:p-4 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                    <Link
                        href={buildSubmoduleHref(pathname, JOB_ORDER_SUBMODULE_SLUGS.register)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
                    >
                        <ClipboardList className="h-3.5 w-3.5" />
                        Job order register
                    </Link>
                    {joNo && (
                        <>
                            <span className="text-muted-foreground">/</span>
                            <Badge variant="secondary" className="font-mono text-xs">
                                {joNo}
                            </Badge>
                        </>
                    )}
                    {batchId && (
                        <Badge variant="outline" className="font-mono text-[11px]">
                            Batch: {batchId} ({batchJobs.length || 1} JO{batchJobs.length === 1 ? "" : "s"})
                        </Badge>
                    )}
                </div>

                {batchJobs.length > 1 && onSelectBatchJob && (
                    <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11px] font-medium text-muted-foreground">Batch JOs:</span>
                        {batchJobs.map((job) => {
                            const id = job.job_order_id ?? job.jo_id ?? "";
                            const isSelected = String(id) === String(joId) || String(job.jo_id) === String(joNo);
                            return (
                                <Button
                                    key={String(id)}
                                    type="button"
                                    size="sm"
                                    variant={isSelected ? "default" : "outline"}
                                    className="h-7 px-2 text-xs font-mono"
                                    onClick={() => onSelectBatchJob(id)}
                                >
                                    {job.jo_id || `JO #${id}`}
                                </Button>
                            );
                        })}
                    </div>
                )}
            </div>

            <nav aria-label="Job Order Planning Stages" className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                {JOB_ORDER_STAGE_FLOW.map((item, index) => {
                    const isActive = item.stage === activeStage;
                    const unlocked = joId ? isStageUnlocked(normalizedCompleted, item.stage) : item.stage === "job_order_request";
                    const isCompleted = joId ? (normalizedCompleted ? index <= completedIdx : false) : false;
                    const href = buildSubmoduleHref(pathname, item.slug, queryParams);

                    const baseClass = [
                        "flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs transition-colors",
                        isActive
                            ? "border-primary bg-primary/10 text-primary font-semibold"
                            : isCompleted
                                ? "border-emerald-500/30 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10"
                                : unlocked
                                    ? "border-border bg-background hover:bg-muted/60 text-foreground"
                                    : "border-border/50 bg-muted/30 text-muted-foreground opacity-65 cursor-not-allowed"
                    ].join(" ");

                    const icon = isCompleted ? (
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
                            <Check className="h-3 w-3" />
                        </span>
                    ) : !unlocked ? (
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                            <Lock className="h-3 w-3" />
                        </span>
                    ) : (
                        <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${isActive ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"}`}>
                            {item.stepNumber}
                        </span>
                    );

                    if (!unlocked) {
                        return (
                            <div key={item.stage} className={baseClass} title="Complete the previous stage to unlock">
                                {icon}
                                <span className="truncate">{item.label}</span>
                            </div>
                        );
                    }

                    return (
                        <Link key={item.stage} href={href} className={baseClass}>
                            {icon}
                            <span className="truncate">{item.label}</span>
                        </Link>
                    );
                })}
            </nav>
        </div>
    );
}

interface StageLockedNoticeProps {
    joNo: string;
    joId: number | string;
    batchId?: string | null;
    completedStage?: string | null;
    requestedStage: PlanningStage;
}

export function StageLockedNotice({
    joNo,
    joId,
    batchId,
    completedStage,
    requestedStage
}: StageLockedNoticeProps) {
    const pathname = usePathname();
    const requiredStage = resolveNextPlanningStage(completedStage);
    const requiredMeta = getStageMeta(requiredStage);
    const requestedMeta = getStageMeta(requestedStage);

    return (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-6 text-center space-y-3">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400">
                <Lock className="h-5 w-5" />
            </div>
            <div className="space-y-1">
                <h3 className="text-base font-bold text-foreground">
                    {requestedMeta.label} is locked for {joNo}
                </h3>
                <p className="text-sm text-muted-foreground max-w-lg mx-auto">
                    Planning follows a strict sequential workflow. Complete <strong>{requiredMeta.label}</strong> before proceeding to {requestedMeta.label}.
                </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-1">
                <Button asChild size="sm">
                    <Link href={buildSubmoduleHref(pathname, requiredMeta.slug, { jo: joId, batch: batchId || undefined })}>
                        Go to {requiredMeta.label}
                        <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                    </Link>
                </Button>
                <Button asChild variant="outline" size="sm">
                    <Link href={buildSubmoduleHref(pathname, JOB_ORDER_SUBMODULE_SLUGS.register)}>
                        Back to Register
                    </Link>
                </Button>
            </div>
        </div>
    );
}
