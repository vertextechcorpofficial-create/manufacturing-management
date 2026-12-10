"use client";

import React from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useBadOrderDisposition } from "./hooks/useBadOrderDisposition";
import { DispositionFilterBar } from "./components/DispositionFilterBar";
import { BadOrderRegisterTable } from "./components/BadOrderRegisterTable";
import { BadOrderDetailModal } from "./components/BadOrderDetailModal";

export default function BadOrderDispositionModule() {
    const {
        filters,
        setFilters,
        resetFilters,
        items,
        meta,
        queueLoading,
        queueError,
        selected,
        setSelected,
        detail,
        detailLoading,
        detailError,
        actionLoading,
        actionFeedback,
        setActionFeedback,
        refresh,
        commitDisposition,
    } = useBadOrderDisposition();

    const pendingCount = items.filter((i) => i.remainingQuantity > 0).length;

    return (
        <div className="mx-auto max-w-7xl space-y-5">
            {/* Header Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4 shadow-xs">
                <div>
                    <h1 className="text-lg font-bold tracking-tight">Bad Order Disposition</h1>
                    <p className="text-xs text-muted-foreground">
                        Review bad orders and assign them to Rework, Bad Order, or Good Stock.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md border bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 dark:bg-red-950/40 dark:text-red-300">
                        Pending: {pendingCount}
                    </span>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void refresh()}
                        disabled={queueLoading || detailLoading}
                    >
                        <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                        Refresh
                    </Button>
                </div>
            </div>

            {/* Filter Bar */}
            <DispositionFilterBar
                filters={filters}
                meta={meta}
                onChange={setFilters}
                onReset={resetFilters}
            />

            {/* Paginated Register Table */}
            <BadOrderRegisterTable
                items={items}
                loading={queueLoading}
                error={queueError}
                selected={selected}
                onSelect={(target) => {
                    setActionFeedback(null);
                    setSelected(target);
                }}
            />

            {/* Detail Modal */}
            <BadOrderDetailModal
                open={selected != null}
                onOpenChange={(nextOpen) => {
                    if (!nextOpen) {
                        setSelected(null);
                        setActionFeedback(null);
                    }
                }}
                detail={detail}
                loading={detailLoading}
                error={detailError}
                actionLoading={actionLoading}
                actionFeedback={actionFeedback}
                onCommit={commitDisposition}
            />
        </div>
    );
}
