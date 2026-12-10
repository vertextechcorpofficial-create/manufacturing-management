"use client";

import React, { useMemo, useState } from "react";
import { ArrowRight, Layers } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PlanningTableSearchBar } from "../../planning-engineering/components/PlanningTableSearchBar";
import { PlanningPaginationControls } from "../../planning-engineering/components/PlanningPaginationControls";
import type { DraftJobOrderRecord } from "../hooks/useDraftJobOrderStage";
import {
    type PlanningStage,
    getStageMeta,
    normalizePlanningStage
} from "../stage-config";

interface DraftJobPickerCardProps {
    stage: PlanningStage;
    eligibleJobs: DraftJobOrderRecord[];
    loading: boolean;
    onSelectJob: (job: DraftJobOrderRecord) => void;
}

export function DraftJobPickerCard({
    stage,
    eligibleJobs,
    loading,
    onSelectJob
}: DraftJobPickerCardProps) {
    const meta = getStageMeta(stage);
    const [searchQuery, setSearchQuery] = useState("");
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);

    const filteredJobs = useMemo(() => {
        const query = searchQuery.trim().toLowerCase();
        if (!query) return eligibleJobs;
        return eligibleJobs.filter((job) =>
            String(job.jo_id || "").toLowerCase().includes(query)
            || String(job.product_name || "").toLowerCase().includes(query)
            || String(job.planning_batch_id || "").toLowerCase().includes(query)
            || String(job.remarks || "").toLowerCase().includes(query)
        );
    }, [eligibleJobs, searchQuery]);

    const totalPages = Math.max(1, Math.ceil(filteredJobs.length / pageSize));
    const safePage = Math.min(page, totalPages);
    const paginatedJobs = useMemo(() => {
        const start = (safePage - 1) * pageSize;
        return filteredJobs.slice(start, start + pageSize);
    }, [filteredJobs, safePage, pageSize]);

    const handleSearchChange = (query: string) => {
        setSearchQuery(query);
        setPage(1);
    };

    const handlePageSizeChange = (nextSize: number) => {
        setPageSize(nextSize);
        setPage(1);
    };

    return (
        <div className="rounded-xl border border-border/70 bg-card p-5 shadow-sm space-y-4">
            <div>
                <h2 className="text-base font-bold text-foreground">
                    Select a Draft Job Order for {meta.label}
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                    {meta.description}
                </p>
            </div>

            {!loading && eligibleJobs.length > 0 && (
                <PlanningTableSearchBar
                    searchQuery={searchQuery}
                    onSearchQueryChange={handleSearchChange}
                    placeholder="Search JO #, product, batch, or notes..."
                    filteredCount={filteredJobs.length}
                    totalCount={eligibleJobs.length}
                    itemLabel="Draft Job Orders"
                />
            )}

            {loading ? (
                <div className="py-8 text-center text-sm text-muted-foreground">
                    Loading Draft Job Orders...
                </div>
            ) : eligibleJobs.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border/80 bg-muted/20 p-8 text-center space-y-2">
                    <Layers className="mx-auto h-7 w-7 text-muted-foreground/70" />
                    <p className="text-sm font-semibold text-foreground">
                        No Draft Job Orders are ready for {meta.label} yet
                    </p>
                    <p className="text-xs text-muted-foreground max-w-md mx-auto">
                        Create a Job Order in <strong>Job order request</strong> or complete the preceding planning stages first.
                    </p>
                </div>
            ) : filteredJobs.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border/80 bg-muted/20 p-8 text-center space-y-1">
                    <p className="text-sm font-semibold text-foreground">
                        No matching Draft Job Orders
                    </p>
                    <p className="text-xs text-muted-foreground">
                        Try clearing or adjusting your search query.
                    </p>
                </div>
            ) : (
                <>
                    <div className="divide-y divide-border/60 rounded-lg border border-border/70 overflow-hidden">
                        {paginatedJobs.map((job) => {
                            const completed = normalizePlanningStage(job.planning_stage);
                            return (
                                <div
                                    key={String(job.job_order_id ?? job.jo_id)}
                                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-muted/40 transition-colors"
                                >
                                    <div className="min-w-0 space-y-0.5">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <span className="font-mono text-sm font-bold text-foreground">
                                                {job.jo_id}
                                            </span>
                                            <Badge variant="secondary" className="text-[11px]">
                                                {job.product_name}
                                            </Badge>
                                            {job.planning_batch_id && (
                                                <Badge variant="outline" className="font-mono text-[10px]">
                                                    Batch: {job.planning_batch_id}
                                                </Badge>
                                            )}
                                        </div>
                                        <div className="text-xs text-muted-foreground flex items-center gap-3 flex-wrap">
                                            <span>Target: <strong>{Number(job.quantity || 0).toLocaleString()}</strong> {job.unit_of_measurement || "pcs"}</span>
                                            {job.due_date && <span>Due: {job.due_date}</span>}
                                            <span>Last completed: <strong>{completed ? getStageMeta(completed).label : "Legacy Draft"}</strong></span>
                                        </div>
                                    </div>
                                    <Button size="sm" onClick={() => onSelectJob(job)}>
                                        Open in {meta.shortLabel}
                                        <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                                    </Button>
                                </div>
                            );
                        })}
                    </div>

                    <PlanningPaginationControls
                        page={safePage}
                        pageSize={pageSize}
                        totalItems={filteredJobs.length}
                        itemLabel="Draft Job Orders"
                        onPageChange={setPage}
                        onPageSizeChange={handlePageSizeChange}
                    />
                </>
            )}
        </div>
    );
}
