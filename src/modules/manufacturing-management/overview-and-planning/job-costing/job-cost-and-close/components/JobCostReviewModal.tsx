"use client";

import React, { useState } from "react";
import { Badge } from "@/components/ui/badge";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type {
    JobCostDetailResponse,
    MaterialReturnPreviewData,
} from "../types";
import { LifecycleProgressStrip } from "./LifecycleProgressStrip";
import { JobCostCardTab } from "./JobCostCardTab";
import { CloseReadinessTab } from "./CloseReadinessTab";
import { BatchProfitabilityTab } from "./BatchProfitabilityTab";
import { CloseHistoryTab } from "./CloseHistoryTab";

interface JobCostReviewModalProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    detail: JobCostDetailResponse | null;
    loading: boolean;
    error: string | null;
    actionLoading: boolean;
    actionFeedback: { type: "success" | "error"; message: string } | null;
    onPreviewReturn: (jobOrderId: number) => Promise<MaterialReturnPreviewData | null>;
    onConfirmReturn: (jobOrderId: number, reservationIds?: number[]) => Promise<boolean>;
    onCloseJob: (jobOrderId: number, remarks?: string) => Promise<boolean>;
}

export function JobCostReviewModal({
    open,
    onOpenChange,
    detail,
    loading,
    error,
    actionLoading,
    actionFeedback,
    onPreviewReturn,
    onConfirmReturn,
    onCloseJob,
}: JobCostReviewModalProps) {
    const [activeTab, setActiveTab] = useState("cost-card");

    const handleOpenChange = (nextOpen: boolean) => {
        if (!nextOpen) setActiveTab("cost-card");
        onOpenChange(nextOpen);
    };

    return (
        <Dialog open={open} onOpenChange={handleOpenChange}>
            <DialogContent className="flex max-h-[90vh] max-w-6xl flex-col overflow-hidden p-0 sm:max-w-6xl">
                <DialogHeader className="shrink-0 border-b px-6 py-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
                        <div>
                            <DialogTitle className="text-base font-bold">
                                {detail
                                    ? `${detail.job.jobOrderNo} — ${detail.job.productName}`
                                    : "Job Order Cost & Close Review"}
                            </DialogTitle>
                            <DialogDescription className="text-xs">
                                {detail?.job.productCode
                                    ? `Product Code: ${detail.job.productCode}`
                                    : "Review cost breakdown, closure readiness, profitability, and audit history."}
                            </DialogDescription>
                        </div>
                        {detail && (
                            <Badge variant="outline" className="text-xs">
                                {detail.job.status}
                            </Badge>
                        )}
                    </div>
                </DialogHeader>

                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
                    {actionFeedback && (
                        <div
                            className={`rounded-lg border px-4 py-2.5 text-sm ${
                                actionFeedback.type === "success"
                                    ? "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200"
                                    : "border-destructive/40 bg-destructive/10 text-destructive"
                            }`}
                        >
                            {actionFeedback.message}
                        </div>
                    )}

                    {error && (
                        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                            {error}
                        </div>
                    )}

                    {loading && !detail ? (
                        <div className="animate-pulse space-y-4 py-1">
                            {/* Compact Progress Stepper Skeleton */}
                            <div className="grid grid-cols-2 gap-3 rounded-lg border bg-muted/30 p-3 sm:grid-cols-5">
                                {Array.from({ length: 5 }).map((_, idx) => (
                                    <div key={idx} className="space-y-1.5">
                                        <div className="h-3.5 w-24 rounded bg-muted" />
                                        <div className="h-3 w-16 rounded bg-muted/70" />
                                    </div>
                                ))}
                            </div>
                            {/* Tabs Skeleton */}
                            <div className="flex gap-2">
                                {Array.from({ length: 4 }).map((_, idx) => (
                                    <div key={idx} className="h-8 w-32 rounded-md bg-muted" />
                                ))}
                            </div>
                            {/* 4 KPI Cards Skeleton */}
                            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                                {Array.from({ length: 4 }).map((_, idx) => (
                                    <div
                                        key={idx}
                                        className="space-y-2.5 rounded-lg border p-4"
                                    >
                                        <div className="h-3.5 w-28 rounded bg-muted" />
                                        <div className="h-6 w-24 rounded bg-muted" />
                                        <div className="h-3 w-36 rounded bg-muted/70" />
                                    </div>
                                ))}
                            </div>
                            {/* Cost Breakdown Table Skeleton */}
                            <div className="space-y-3 rounded-lg border p-4">
                                <div className="h-4 w-48 rounded bg-muted" />
                                {Array.from({ length: 4 }).map((_, idx) => (
                                    <div
                                        key={idx}
                                        className="grid grid-cols-5 gap-4 border-t pt-3"
                                    >
                                        <div className="h-4 w-32 rounded bg-muted" />
                                        <div className="ml-auto h-4 w-20 rounded bg-muted" />
                                        <div className="ml-auto h-4 w-20 rounded bg-muted" />
                                        <div className="ml-auto h-4 w-20 rounded bg-muted" />
                                        <div className="ml-auto h-4 w-14 rounded bg-muted" />
                                    </div>
                                ))}
                            </div>
                        </div>
                    ) : detail ? (
                        <>
                            <LifecycleProgressStrip stages={detail.progressStrip} />

                            <Tabs value={activeTab} onValueChange={setActiveTab}>
                                <TabsList className="grid w-full grid-cols-2 sm:inline-grid sm:w-auto sm:grid-cols-4">
                                    <TabsTrigger value="cost-card">Job Cost Card</TabsTrigger>
                                    <TabsTrigger value="close-readiness">
                                        Close Readiness
                                        {detail.closeReadiness.blockers.length > 0 && (
                                            <Badge
                                                variant="destructive"
                                                className="ml-1.5 h-4 px-1.5 text-[10px]"
                                            >
                                                {detail.closeReadiness.blockers.length}
                                            </Badge>
                                        )}
                                    </TabsTrigger>
                                    <TabsTrigger value="profitability">
                                        Batch Profitability
                                    </TabsTrigger>
                                    <TabsTrigger value="close-history">Close History</TabsTrigger>
                                </TabsList>

                                <TabsContent value="cost-card" className="mt-4">
                                    <JobCostCardTab
                                        costCard={detail.costCard}
                                        uomName={detail.job.uomName}
                                    />
                                </TabsContent>

                                <TabsContent value="close-readiness" className="mt-4">
                                    <CloseReadinessTab
                                        jobOrderId={detail.job.jobOrderId}
                                        jobOrderNo={detail.job.jobOrderNo}
                                        uomName={detail.job.uomName}
                                        readiness={detail.closeReadiness}
                                        actionLoading={actionLoading}
                                        onPreviewReturn={onPreviewReturn}
                                        onConfirmReturn={onConfirmReturn}
                                        onCloseJob={onCloseJob}
                                    />
                                </TabsContent>

                                <TabsContent value="profitability" className="mt-4">
                                    <BatchProfitabilityTab
                                        profitability={detail.batchProfitability}
                                        uomName={detail.job.uomName}
                                    />
                                </TabsContent>

                                <TabsContent value="close-history" className="mt-4">
                                    <CloseHistoryTab
                                        entries={detail.closeHistory}
                                        timeZone={detail.timeZone}
                                    />
                                </TabsContent>
                            </Tabs>
                        </>
                    ) : null}
                </div>
            </DialogContent>
        </Dialog>
    );
}
