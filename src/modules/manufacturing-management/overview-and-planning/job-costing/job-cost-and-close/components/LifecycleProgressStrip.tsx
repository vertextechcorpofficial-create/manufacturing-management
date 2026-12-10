"use client";

import React from "react";
import { CheckCircle2, AlertTriangle, Clock, Circle } from "lucide-react";
import type { ProgressStageSummary } from "../types";

interface LifecycleProgressStripProps {
    stages: ProgressStageSummary[];
}

export function LifecycleProgressStrip({ stages }: LifecycleProgressStripProps) {
    return (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2">
            {stages.map((stage, idx) => {
                const iconClass =
                    stage.status === "completed"
                        ? "text-emerald-600 dark:text-emerald-400"
                        : stage.status === "blocked"
                          ? "text-amber-600 dark:text-amber-400"
                          : stage.status === "active"
                            ? "text-blue-600 dark:text-blue-400"
                            : "text-muted-foreground";

                const Icon =
                    stage.status === "completed"
                        ? CheckCircle2
                        : stage.status === "blocked"
                          ? AlertTriangle
                          : stage.status === "active"
                            ? Clock
                            : Circle;

                return (
                    <React.Fragment key={stage.key}>
                        <div className="flex min-w-0 items-center gap-2">
                            <Icon className={`h-4 w-4 shrink-0 ${iconClass}`} />
                            <div className="min-w-0">
                                <div className="truncate text-xs font-semibold leading-tight">
                                    {stage.label}
                                </div>
                                <div className="truncate text-[11px] text-muted-foreground">
                                    {stage.summary}
                                </div>
                            </div>
                        </div>
                        {idx < stages.length - 1 && (
                            <div className="hidden h-5 w-px bg-border sm:block" />
                        )}
                    </React.Fragment>
                );
            })}
        </div>
    );
}
