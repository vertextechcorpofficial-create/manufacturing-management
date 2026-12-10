"use client";

import React from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useJobCostAndClose } from "./hooks/useJobCostAndClose";
import { JobOrderRegisterPanel } from "./components/JobOrderRegisterPanel";
import { JobCostReviewModal } from "./components/JobCostReviewModal";

export default function JobCostAndCloseModule() {
    const {
        register,
        registerLoading,
        registerError,
        search,
        setSearch,
        readinessFilter,
        setReadinessFilter,
        selectedJobId,
        setSelectedJobId,
        detail,
        detailLoading,
        detailError,
        actionLoading,
        actionFeedback,
        setActionFeedback,
        refresh,
        previewMaterialReturn,
        confirmMaterialReturn,
        closeJobOrder,
    } = useJobCostAndClose();

    const handleCloseModal = (open: boolean) => {
        if (!open) {
            setSelectedJobId(null);
            setActionFeedback(null);
        }
    };

    return (
        <div className="mx-auto max-w-7xl space-y-5">
            {/* Top Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4">
                <div>
                    <h1 className="text-lg font-bold tracking-tight">Job Cost &amp; Close</h1>
                    <p className="text-xs text-muted-foreground">
                        Review production output, QA release, material WIP, cost variance,
                        batch profitability, and execute auditable job closure.
                    </p>
                </div>
                <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void refresh()}
                    disabled={registerLoading || detailLoading}
                >
                    <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                    Refresh
                </Button>
            </div>

            {registerError && (
                <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                    {registerError}
                </div>
            )}

            {/* Primary View: Job Order Register */}
            <JobOrderRegisterPanel
                items={register}
                loading={registerLoading}
                search={search}
                onSearchChange={setSearch}
                readinessFilter={readinessFilter}
                onReadinessFilterChange={setReadinessFilter}
                selectedJobId={selectedJobId}
                onSelectJob={(id) => {
                    setActionFeedback(null);
                    setSelectedJobId(id);
                }}
            />

            {/* On-Demand Review Modal */}
            <JobCostReviewModal
                open={selectedJobId !== null}
                onOpenChange={handleCloseModal}
                detail={detail}
                loading={detailLoading}
                error={detailError}
                actionLoading={actionLoading}
                actionFeedback={actionFeedback}
                onPreviewReturn={previewMaterialReturn}
                onConfirmReturn={confirmMaterialReturn}
                onCloseJob={closeJobOrder}
            />
        </div>
    );
}
