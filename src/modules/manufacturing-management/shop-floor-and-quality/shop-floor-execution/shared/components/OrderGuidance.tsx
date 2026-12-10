"use client";

import React from "react";
import Link from "next/link";
import { AlertCircle, ArrowRight, CheckCircle2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { isCancelledJobOrderStatus, isJobOrderStatus, JOB_ORDER_STATUS } from "@/modules/manufacturing-management/job-order-status";

interface OrderProgressStripProps {
    status: string | null | undefined;
    producedQty?: number;
    targetQty?: number;
    allMaterialsStaged?: boolean;
    completedSteps?: number;
    totalSteps?: number;
}

const STAGES = [
    { key: "planning", title: "1. Planning" },
    { key: "materials", title: "2. Materials" },
    { key: "floor", title: "3. Floor Execution" },
    { key: "qa", title: "4. Quality Check" },
    { key: "closed", title: "5. Closed" },
] as const;

export function OrderProgressStrip({
    status,
    producedQty = 0,
    targetQty = 0,
    allMaterialsStaged,
    completedSteps = 0,
    totalSteps = 0,
}: OrderProgressStripProps) {
    const isCancelled = isCancelledJobOrderStatus(status);
    let activeIndex = 0;

    if (isJobOrderStatus(status, JOB_ORDER_STATUS.CLOSED)) {
        activeIndex = 4;
    } else if (
        isJobOrderStatus(
            status,
            JOB_ORDER_STATUS.PRODUCTION_COMPLETED,
            JOB_ORDER_STATUS.FOR_QA_RECONCILIATION,
            JOB_ORDER_STATUS.QA_HOLD
        )
    ) {
        activeIndex = 3;
    } else if (isJobOrderStatus(status, JOB_ORDER_STATUS.IN_PRODUCTION, JOB_ORDER_STATUS.ON_HOLD)) {
        activeIndex = 2;
    } else if (isJobOrderStatus(status, JOB_ORDER_STATUS.PICKED)) {
        activeIndex = allMaterialsStaged === false ? 1 : 2;
    } else if (isJobOrderStatus(status, JOB_ORDER_STATUS.FOR_PICKING)) {
        activeIndex = 1;
    } else {
        activeIndex = 0;
    }

    const outputPct = targetQty > 0 ? Math.min(100, Math.round((producedQty / targetQty) * 100)) : 0;

    const stageCaptions: Record<string, { caption: string; fillPct: number }> = {
        planning: {
            caption: isCancelled ? "Cancelled" : activeIndex > 0 ? "Released" : "Draft",
            fillPct: activeIndex > 0 ? 100 : 40,
        },
        materials: {
            caption:
                activeIndex > 1 || (isJobOrderStatus(status, JOB_ORDER_STATUS.PICKED) && allMaterialsStaged !== false)
                    ? "Staged on Floor"
                    : "Waiting for Picking",
            fillPct: activeIndex > 1 ? 100 : isJobOrderStatus(status, JOB_ORDER_STATUS.FOR_PICKING) ? 50 : 0,
        },
        floor: {
            caption:
                totalSteps > 0
                    ? `${completedSteps}/${totalSteps} steps · ${outputPct}% output`
                    : `${outputPct}% output`,
            fillPct: activeIndex > 2 ? 100 : activeIndex === 2 ? Math.max(15, outputPct) : 0,
        },
        qa: {
            caption:
                activeIndex > 3
                    ? "Released"
                    : isJobOrderStatus(status, JOB_ORDER_STATUS.QA_HOLD)
                        ? "On Quality Hold"
                        : activeIndex === 3
                            ? "In Quality Review"
                            : "Pending",
            fillPct: activeIndex > 3 ? 100 : activeIndex === 3 ? 55 : 0,
        },
        closed: {
            caption: activeIndex === 4 ? "Completed" : "Open",
            fillPct: activeIndex === 4 ? 100 : 0,
        },
    };

    return (
        <div
            aria-label="Production order progress"
            className="grid grid-cols-2 gap-2 rounded-xl border border-border/80 bg-card p-2.5 sm:grid-cols-5"
        >
            {STAGES.map((stage, idx) => {
                const isDone = !isCancelled && idx < activeIndex;
                const isCurrent = !isCancelled && idx === activeIndex;
                const meta = stageCaptions[stage.key];
                return (
                    <div
                        key={stage.key}
                        className={cn(
                            "rounded-lg border px-3 py-2 transition-colors",
                            isCancelled
                                ? "border-destructive/30 bg-destructive/5"
                                : isCurrent
                                    ? "border-primary bg-primary/[0.08]"
                                    : isDone
                                        ? "border-emerald-500/30 bg-emerald-500/[0.06]"
                                        : "border-border/60 bg-muted/20"
                        )}
                    >
                        <div className="flex items-center justify-between gap-1">
                            <span
                                className={cn(
                                    "text-[11px] font-bold tracking-tight",
                                    isCurrent ? "text-primary" : isDone ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground"
                                )}
                            >
                                {stage.title}
                            </span>
                            {isDone ? (
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                            ) : null}
                        </div>
                        <p className="mt-0.5 truncate text-xs font-medium text-foreground">{meta.caption}</p>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                            <div
                                className={cn(
                                    "h-full rounded-full transition-all duration-300",
                                    isCancelled
                                        ? "bg-destructive/50"
                                        : isDone
                                            ? "bg-emerald-500"
                                            : isCurrent
                                                ? "bg-primary"
                                                : "bg-transparent"
                                )}
                                style={{ width: `${isCancelled ? 100 : meta.fillPct}%` }}
                            />
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

export function WhatsNextBanner({
    title,
    description,
    tone = "info",
    actionHref,
    actionLabel,
    onAction,
}: {
    title: string;
    description: string;
    tone?: "info" | "warning" | "success" | "danger";
    actionHref?: string;
    actionLabel?: string;
    onAction?: () => void;
}) {
    const toneClasses =
        tone === "danger"
            ? "border-destructive/40 bg-destructive/5 text-destructive"
            : tone === "warning"
                ? "border-amber-500/40 bg-amber-500/5 text-amber-800 dark:text-amber-300"
                : tone === "success"
                    ? "border-emerald-500/40 bg-emerald-500/5 text-emerald-800 dark:text-emerald-300"
                    : "border-primary/30 bg-primary/5 text-foreground";

    return (
        <div
            role="status"
            className={cn(
                "flex flex-col items-start justify-between gap-3 rounded-xl border border-l-4 px-4 py-3 sm:flex-row sm:items-center",
                toneClasses
            )}
        >
            <div className="min-w-0 space-y-0.5">
                <p className="text-[11px] font-bold uppercase tracking-wider opacity-75">What&apos;s Next</p>
                <p className="text-sm font-bold text-foreground">{title}</p>
                <p className="text-xs text-muted-foreground">{description}</p>
            </div>
            {actionLabel && actionHref ? (
                <Button asChild size="sm" className="min-h-11 shrink-0 gap-1.5 px-4 text-xs font-semibold">
                    <Link href={actionHref}>
                        {actionLabel}
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                </Button>
            ) : actionLabel && onAction ? (
                <Button type="button" size="sm" onClick={onAction} className="min-h-11 shrink-0 gap-1.5 px-4 text-xs font-semibold">
                    {actionLabel}
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
            ) : null}
        </div>
    );
}

export function LockedGateCard({
    title,
    reason,
    unlockHref,
    unlockLabel,
    secondaryHint,
}: {
    title: string;
    reason: string;
    unlockHref?: string;
    unlockLabel?: string;
    secondaryHint?: string;
}) {
    return (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/[0.04] px-6 py-10 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300">
                <Lock className="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 className="text-base font-bold text-foreground">{title}</h3>
            <p className="mt-1.5 max-w-lg text-sm text-muted-foreground">{reason}</p>
            {secondaryHint ? (
                <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {secondaryHint}
                </p>
            ) : null}
            {unlockHref && unlockLabel ? (
                <Button asChild className="mt-5 min-h-11 gap-2 px-5 text-sm font-semibold">
                    <Link href={unlockHref}>
                        {unlockLabel}
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                </Button>
            ) : null}
        </div>
    );
}
