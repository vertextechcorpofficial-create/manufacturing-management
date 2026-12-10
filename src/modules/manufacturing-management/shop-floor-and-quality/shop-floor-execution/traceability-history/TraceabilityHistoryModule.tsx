"use client";

import React, { useMemo, useState } from "react";
import {
    ArrowLeftRight,
    ArrowRight,
    Clock,
    GitBranch,
    History,
    LayoutList,
    Table as TableIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { JobOrderStatusBadge } from "@/modules/manufacturing-management/shared/components/JobOrderStatusBadge";
import { MotionEmptyState, MotionTabPanel, TerminalMotionRoot } from "../shared/components/MotionPrimitives";
import { JobOrderContextBar } from "../shared/components/JobOrderContextBar";
import { LockedGateCard, OrderProgressStrip } from "../shared/components/OrderGuidance";
import { SearchableCombobox } from "../shared/components/SearchableCombobox";
import { SortablePaginatedTable, type TableColumnDef } from "../shared/components/SortablePaginatedTable";
import { ScrollQuickNav } from "../shared/components/ScrollQuickNav";
import {
    dash,
    formatActionLabel,
    formatQty,
    formatZoneDateTime,
    isEvidenceVideo,
    TERMINAL_ROUTES,
} from "../shared/labels";
import type { StatusHistoryItem, StockMovementRecord, TraceabilityBatchRecord } from "../shared/types";
import { useTraceabilityHistory } from "./hooks/useTraceabilityHistory";

type AuditTabKey = "batches" | "movements" | "history";

export default function TraceabilityHistoryModule({
    initialJobOrderId,
    initialJobOrderNo,
    initialTab = "batches",
}: {
    initialJobOrderId: number | null;
    initialJobOrderNo: string | null;
    initialTab?: AuditTabKey;
}) {
    const {
        queue,
        selectedJoId,
        selectJobOrder,
        detail,
        allMaterialsStaged,
        genealogy,
        movements,
        statusHistory,
        timeZone,
        isInitialLoading,
        isRefreshing,
        refresh,
    } = useTraceabilityHistory(initialJobOrderId, initialJobOrderNo);

    const [activeTab, setActiveTab] = useState<AuditTabKey>(initialTab);
    const [historyView, setHistoryView] = useState<"table" | "timeline">("table");
    const [historyStatusFilter, setHistoryStatusFilter] = useState("All");

    const joNo = detail?.job_order_no || detail?.jo_id || "";
    const steps = detail?.routing_tasks || [];
    const completedSteps = steps.filter((s) =>
        ["completed", "done", "closed"].includes(String(s.status || "").trim().toLowerCase())
    ).length;

    const historyStatusOptions = useMemo(() => {
        const statuses = [...new Set(statusHistory.map((h) => h.status).filter(Boolean))];
        return [
            { value: "All", label: "All Status Events" },
            ...statuses.map((s) => ({ value: s, label: s })),
        ];
    }, [statusHistory]);

    const filteredHistory = useMemo(() => {
        if (historyStatusFilter === "All") return statusHistory;
        return statusHistory.filter((h) => h.status === historyStatusFilter);
    }, [statusHistory, historyStatusFilter]);

    const batchColumns = useMemo<TableColumnDef<TraceabilityBatchRecord>[]>(
        () => [
            {
                id: "finishedBatch",
                header: "Output Batch",
                width: "16%",
                sortable: true,
                sortValue: (g) => g.finished_batch_no || "",
                searchValue: (g) =>
                    `${g.finished_batch_no || ""} ${g.raw_product_description || ""} ${g.raw_batch_no || ""} ${g.created_by_name || ""}`,
                render: (g) => <span className="font-mono text-xs font-bold text-foreground">{dash(g.finished_batch_no)}</span>,
            },
            {
                id: "material",
                header: "Material Used",
                width: "25%",
                sortable: true,
                sortValue: (g) => g.raw_product_description || "",
                render: (g) => <span className="font-semibold text-foreground">{dash(g.raw_product_description)}</span>,
            },
            {
                id: "sourceBatch",
                header: "Source Material Batch",
                width: "17%",
                sortable: true,
                sortValue: (g) => g.raw_batch_no || "",
                render: (g) => (
                    <span className="font-mono text-xs font-semibold text-sky-700 dark:text-sky-400">
                        {dash(g.raw_batch_no)}
                    </span>
                ),
            },
            {
                id: "qty",
                header: "Quantity Used",
                width: "13%",
                sortable: true,
                align: "right",
                sortValue: (g) => Number(g.quantity_consumed || 0),
                render: (g) => (
                    <span className="whitespace-nowrap font-mono text-xs font-bold tabular-nums">
                        {formatQty(g.quantity_consumed)} {dash(g.unit_shortcut)}
                    </span>
                ),
            },
            {
                id: "recordedBy",
                header: "Recorded By",
                width: "14%",
                sortable: true,
                sortValue: (g) => g.created_by_name || "",
                render: (g) => <span className="text-xs text-muted-foreground">{dash(g.created_by_name)}</span>,
            },
            {
                id: "createdAt",
                header: "Date & Time",
                width: "15%",
                sortable: true,
                sortValue: (g) => g.created_at || "",
                render: (g) => (
                    <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                        {formatZoneDateTime(g.created_at, timeZone)}
                    </span>
                ),
            },
        ],
        [timeZone]
    );

    const movementColumns = useMemo<TableColumnDef<StockMovementRecord>[]>(
        () => [
            {
                id: "material",
                header: "Material",
                width: "24%",
                sortable: true,
                sortValue: (m) => m.product_description || "",
                searchValue: (m) =>
                    `${m.product_description || ""} ${m.batch_no || ""} ${m.movement_type || ""} ${m.remarks || ""}`,
                render: (m) => <span className="font-semibold text-foreground">{dash(m.product_description)}</span>,
            },
            {
                id: "batch",
                header: "Batch No.",
                width: "14%",
                sortable: true,
                sortValue: (m) => m.batch_no || "",
                render: (m) => <span className="font-mono text-xs text-muted-foreground">{dash(m.batch_no)}</span>,
            },
            {
                id: "type",
                header: "Movement",
                width: "14%",
                sortable: true,
                sortValue: (m) => m.movement_type || m.transaction_type || "",
                render: (m) => <Badge variant="outline" className="text-xs">{dash(m.movement_type || m.transaction_type)}</Badge>,
            },
            {
                id: "qty",
                header: "Quantity",
                width: "13%",
                sortable: true,
                align: "right",
                sortValue: (m) => Number(m.quantity || 0),
                render: (m) => (
                    <span className="whitespace-nowrap font-mono text-xs font-bold tabular-nums">
                        {formatQty(m.quantity)} {dash(m.unit_shortcut)}
                    </span>
                ),
            },
            {
                id: "createdAt",
                header: "Date & Time",
                width: "15%",
                sortable: true,
                sortValue: (m) => m.created_at || "",
                render: (m) => (
                    <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                        {formatZoneDateTime(m.created_at, timeZone)}
                    </span>
                ),
            },
            {
                id: "remarks",
                header: "Notes",
                width: "20%",
                sortable: true,
                sortValue: (m) => m.remarks || "",
                render: (m) => <p className="truncate text-xs text-muted-foreground" title={m.remarks || undefined}>{dash(m.remarks)}</p>,
            },
        ],
        [timeZone]
    );

    const historyColumns = useMemo<TableColumnDef<StatusHistoryItem>[]>(
        () => [
            {
                id: "changedAt",
                header: "Date & Time",
                width: "15%",
                sortable: true,
                sortValue: (h) => h.changed_at || "",
                searchValue: (h) =>
                    `${h.status} ${h.previous_status || ""} ${h.workflow_action || ""} ${h.changed_by_name || ""} ${h.remarks || ""}`,
                render: (h) => (
                    <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                        {formatZoneDateTime(h.changed_at, timeZone)}
                    </span>
                ),
            },
            {
                id: "transition",
                header: "Status Change",
                width: "21%",
                sortable: true,
                sortValue: (h) => h.status,
                render: (h) => (
                    <div className="flex flex-wrap items-center gap-1.5">
                        {h.previous_status ? (
                            <>
                                <Badge variant="outline" className="text-[11px]">{h.previous_status}</Badge>
                                <ArrowRight className="h-3 w-3 text-muted-foreground" />
                            </>
                        ) : null}
                        <JobOrderStatusBadge status={h.status} className="text-[11px]" />
                    </div>
                ),
            },
            {
                id: "event",
                header: "Event",
                width: "15%",
                sortable: true,
                sortValue: (h) => formatActionLabel(h.workflow_action),
                render: (h) => <span className="text-xs font-semibold text-foreground">{formatActionLabel(h.workflow_action)}</span>,
            },
            {
                id: "workstation",
                header: "Workstation",
                width: "14%",
                sortable: true,
                sortValue: (h) => h.work_center_names?.join(" · ") || h.work_center_name || "",
                render: (h) => (
                    <span className="text-xs text-muted-foreground">
                        {dash(h.work_center_names?.join(" · ") || h.work_center_name)}
                    </span>
                ),
            },
            {
                id: "changedBy",
                header: "Updated By",
                width: "13%",
                sortable: true,
                sortValue: (h) => h.changed_by_name || "",
                render: (h) => <span className="text-xs text-foreground">{dash(h.changed_by_name)}</span>,
            },
            {
                id: "remarks",
                header: "Notes & Evidence",
                width: "22%",
                sortable: true,
                sortValue: (h) => h.remarks || "",
                render: (h) => (
                    <div className="space-y-1 text-xs">
                        <p className="text-muted-foreground">{dash(h.remarks)}</p>
                        {h.evidence_files && h.evidence_files.length > 0 ? (
                            <span className="inline-block rounded bg-muted px-2 py-0.5 text-[11px] font-semibold text-foreground">
                                {h.evidence_files.length} attachment{h.evidence_files.length > 1 ? "s" : ""} (view in Timeline)
                            </span>
                        ) : null}
                    </div>
                ),
            },
        ],
        [timeZone]
    );

    return (
        <TerminalMotionRoot>
            <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 pb-16">
                <JobOrderContextBar
                    activeSection="traceability"
                    title="Traceability & Activity History"
                    subtitle="Review which material batches went into this order and every recorded status change."
                    queueOptions={queue}
                    selectedJobOrderId={selectedJoId}
                    selectedJobOrderNo={joNo}
                    onSelectJobOrder={selectJobOrder}
                    showOrderPicker
                    onRefresh={refresh}
                    isRefreshing={isRefreshing}
                />

                {isInitialLoading && !detail ? (
                    <div className="space-y-4">
                        <Skeleton className="h-20 w-full rounded-xl" />
                        <Skeleton className="h-72 w-full rounded-2xl" />
                    </div>
                ) : !detail ? (
                    <LockedGateCard
                        title="No Production Order Selected"
                        reason="Select a production order from the dropdown above or open one from the Production Queue."
                        unlockHref={TERMINAL_ROUTES.queue}
                        unlockLabel="Go to Production Queue"
                    />
                ) : (
                    <>
                        <OrderProgressStrip
                            status={detail.status}
                            producedQty={Number(detail.producedQty ?? detail.completed_quantity ?? 0)}
                            targetQty={Number(detail.target_quantity ?? detail.quantity ?? 0)}
                            allMaterialsStaged={allMaterialsStaged}
                            completedSteps={completedSteps}
                            totalSteps={steps.length}
                        />

                        {/* Order Header */}
                        <div className="flex flex-col gap-3 rounded-2xl border border-border/80 bg-card p-4 shadow-2xs sm:flex-row sm:items-center sm:justify-between sm:p-5">
                            <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                    <h2 className="text-lg font-extrabold text-foreground">{dash(joNo)}</h2>
                                    <JobOrderStatusBadge status={detail.status} className="text-xs" />
                                </div>
                                <p className="mt-0.5 text-sm font-medium text-foreground">
                                    {dash(detail.product_description)}
                                </p>
                            </div>
                        </div>

                        {/* 3 Calm Audit Tabs */}
                        <div
                            role="tablist"
                            aria-label="Traceability and history sections"
                            className="flex flex-wrap gap-2 border-b border-border/80 pb-3"
                        >
                            {[
                                { key: "batches" as const, label: `Material Batches Used (${genealogy.length})`, icon: GitBranch },
                                { key: "movements" as const, label: `Stock Movements (${movements.length})`, icon: ArrowLeftRight },
                                { key: "history" as const, label: `Activity & Status History (${statusHistory.length})`, icon: History },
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
                                            "inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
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
                            {activeTab === "batches" ? (
                                <div className="rounded-2xl border border-border/80 bg-card p-4 shadow-2xs sm:p-5">
                                    <SortablePaginatedTable
                                        data={genealogy}
                                        columns={batchColumns}
                                        getRowKey={(g, i) => String(g.genealogy_id ?? g.id ?? i)}
                                        searchPlaceholder="Search finished batch, material description, or source batch..."
                                        defaultPageSize={10}
                                        isRefreshing={isRefreshing}
                                        minHeightClass="min-h-[340px]"
                                        tableMinWidthClass="min-w-[880px]"
                                        emptyTitle="No material batch usage recorded yet"
                                        emptyDescription="Batch links appear automatically when shift runs are submitted."
                                    />
                                </div>
                            ) : activeTab === "movements" ? (
                                <div className="rounded-2xl border border-border/80 bg-card p-4 shadow-2xs sm:p-5">
                                    <SortablePaginatedTable
                                        data={movements}
                                        columns={movementColumns}
                                        getRowKey={(m, i) => String(m.movement_id ?? m.id ?? i)}
                                        searchPlaceholder="Search material description, batch, or movement type..."
                                        defaultPageSize={10}
                                        isRefreshing={isRefreshing}
                                        minHeightClass="min-h-[340px]"
                                        tableMinWidthClass="min-w-[880px]"
                                        emptyTitle="No stock movements recorded yet"
                                        emptyDescription="Staging, floor usage, and stock return movements will appear here."
                                    />
                                </div>
                            ) : (
                                <div className="space-y-4 rounded-2xl border border-border/80 bg-card p-4 shadow-2xs sm:p-5">
                                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                        <div className="w-full sm:w-64">
                                            <SearchableCombobox
                                                options={historyStatusOptions}
                                                value={historyStatusFilter}
                                                onValueChange={setHistoryStatusFilter}
                                                placeholder="All Status Events"
                                                searchPlaceholder="Filter status..."
                                            />
                                        </div>
                                        <div className="inline-flex rounded-xl border border-border bg-muted/30 p-1">
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant={historyView === "table" ? "default" : "ghost"}
                                                onClick={() => setHistoryView("table")}
                                                className="min-h-10 gap-1.5 px-3 text-xs font-semibold"
                                            >
                                                <TableIcon className="h-4 w-4" />
                                                Table View
                                            </Button>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant={historyView === "timeline" ? "default" : "ghost"}
                                                onClick={() => setHistoryView("timeline")}
                                                className="min-h-10 gap-1.5 px-3 text-xs font-semibold"
                                            >
                                                <LayoutList className="h-4 w-4" />
                                                Timeline &amp; Media
                                            </Button>
                                        </div>
                                    </div>

                                    {historyView === "table" ? (
                                        <SortablePaginatedTable
                                            data={filteredHistory}
                                            columns={historyColumns}
                                            getRowKey={(h, i) => String(h.history_id ?? h.id ?? i)}
                                            filterResetKey={historyStatusFilter}
                                            searchPlaceholder="Search status, event, person, or notes..."
                                            defaultPageSize={10}
                                            isRefreshing={isRefreshing}
                                            minHeightClass="min-h-[340px]"
                                            tableMinWidthClass="min-w-[940px]"
                                            emptyTitle="No activity history recorded yet"
                                            emptyDescription="Status updates, holds, breakdowns, and handovers will be logged here."
                                        />
                                    ) : filteredHistory.length === 0 ? (
                                        <MotionEmptyState
                                            icon={<Clock className="h-6 w-6" />}
                                            title="No activity history found"
                                            description="Try selecting All Status Events to see the full timeline."
                                        />
                                    ) : (
                                        <div className="relative ml-3 space-y-4 border-l-2 border-primary/30 pl-5">
                                            {filteredHistory.map((rec, idx) => (
                                                <div
                                                    key={rec.history_id ?? rec.id ?? idx}
                                                    className="relative rounded-xl border border-border/80 bg-background p-4 shadow-2xs"
                                                >
                                                    <span className="absolute -left-[29px] top-4 h-3.5 w-3.5 rounded-full border-2 border-primary bg-background" />
                                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                                        <div className="flex flex-wrap items-center gap-2">
                                                            {rec.previous_status ? (
                                                                <>
                                                                    <Badge variant="outline" className="text-xs">{rec.previous_status}</Badge>
                                                                    <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                                                                </>
                                                            ) : null}
                                                            <JobOrderStatusBadge status={rec.status} className="text-xs" />
                                                            {rec.workflow_action ? (
                                                                <Badge variant="outline" className="text-xs">
                                                                    {formatActionLabel(rec.workflow_action)}
                                                                </Badge>
                                                            ) : null}
                                                        </div>
                                                        <span className="font-mono text-xs text-muted-foreground">
                                                            {formatZoneDateTime(rec.changed_at, timeZone)}
                                                        </span>
                                                    </div>

                                                    {rec.remarks ? (
                                                        <p className="mt-2 rounded-lg border border-border/60 bg-muted/20 p-2.5 text-xs text-foreground">
                                                            {rec.remarks}
                                                        </p>
                                                    ) : null}

                                                    <div className="mt-2 flex flex-wrap gap-4 text-xs text-muted-foreground">
                                                        <span>
                                                            By: <strong className="text-foreground">{dash(rec.changed_by_name)}</strong>
                                                        </span>
                                                        <span>
                                                            Workstation:{" "}
                                                            <strong className="text-foreground">
                                                                {dash(rec.work_center_names?.join(" · ") || rec.work_center_name)}
                                                            </strong>
                                                        </span>
                                                        {rec.reported_yield_quantity !== null && rec.reported_yield_quantity !== undefined ? (
                                                            <span>
                                                                Output at Event:{" "}
                                                                <strong className="font-mono text-foreground">
                                                                    {formatQty(rec.reported_yield_quantity)}
                                                                </strong>
                                                            </span>
                                                        ) : null}
                                                    </div>

                                                    {rec.evidence_files && rec.evidence_files.length > 0 ? (
                                                        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                                                            {rec.evidence_files.map((ev, evIdx) => {
                                                                const url =
                                                                    ev.url ||
                                                                    `/api/manufacturing/shop-floor-and-quality/shop-floor-execution/files?id=${encodeURIComponent(ev.directus_file_id)}`;
                                                                const isVid = isEvidenceVideo(ev.mime_type, ev.file_name);
                                                                return (
                                                                    <div
                                                                        key={`${ev.directus_file_id}-${evIdx}`}
                                                                        className="overflow-hidden rounded-lg border border-border bg-muted/20"
                                                                    >
                                                                        {isVid ? (
                                                                            <video
                                                                                src={url}
                                                                                controls
                                                                                playsInline
                                                                                preload="metadata"
                                                                                className="max-h-56 w-full bg-black"
                                                                            />
                                                                        ) : (
                                                                            // eslint-disable-next-line @next/next/no-img-element
                                                                            <img
                                                                                src={url}
                                                                                alt={ev.file_name || `Event photo ${evIdx + 1}`}
                                                                                className="h-44 w-full object-cover"
                                                                            />
                                                                        )}
                                                                        <p className="truncate px-2.5 py-1.5 text-[11px] text-muted-foreground">
                                                                            {dash(ev.file_name || `Attachment ${evIdx + 1}`)}
                                                                        </p>
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                    ) : null}
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}
                        </MotionTabPanel>
                    </>
                )}

                <ScrollQuickNav />
            </div>
        </TerminalMotionRoot>
    );
}
