"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
    AlertTriangle,
    ArrowRight,
    CheckCircle2,
    ClipboardCheck,
    ClipboardList,
    CornerDownRight,
    GitBranch,
    HelpCircle,
    MoreHorizontal,
    PauseCircle,
    Play,
    RotateCcw,
    SlidersHorizontal,
    Undo2,
    Users,
    Wrench,
    XCircle,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import {
    isCancellableJobOrderStatus,
    isJobOrderStatus,
    JOB_ORDER_STATUS,
} from "../shared/job-order-status";
import { JobOrderStatusBadge } from "../shared/components/JobOrderStatusBadge";
import {
    MotionCollapsible,
    MotionList,
    MotionListItem,
    TerminalMotionRoot,
} from "../shared/components/MotionPrimitives";
import { JobOrderContextBar } from "../shared/components/JobOrderContextBar";
import { SearchableCombobox } from "../shared/components/SearchableCombobox";
import { SortablePaginatedTable, type TableColumnDef } from "../shared/components/SortablePaginatedTable";
import { ScrollQuickNav } from "../shared/components/ScrollQuickNav";
import {
    OrderLifecycleActionModal,
    type OrderLifecycleActionType,
} from "../shared/components/OrderLifecycleActionModal";
import { OrderCancellationReturnModal } from "../shared/components/OrderCancellationReturnModal";
import { buildTerminalHref, dash, formatQty, formatZoneDateOnly, getTodayInZone, TERMINAL_ROUTES } from "../shared/labels";
import type { QueueJobOrderItem } from "../shared/types";
import { useJobOrderQueue } from "./hooks/useJobOrderQueue";

function getDueCue(
    dueDate: string | null,
    status: string,
    timeZone: string | null
): { label: string; className: string } | null {
    if (!dueDate) return null;
    if (isJobOrderStatus(status, JOB_ORDER_STATUS.CLOSED, JOB_ORDER_STATUS.CANCELLED)) return null;
    const todayIso = getTodayInZone(timeZone);
    if (!todayIso) return null;
    const dueIso = formatZoneDateOnly(dueDate, timeZone);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueIso)) return null;
    if (dueIso < todayIso) {
        return {
            label: "Overdue",
            className: "border-destructive/40 bg-destructive/10 text-destructive",
        };
    }
    if (dueIso === todayIso) {
        return {
            label: "Due Today",
            className: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
        };
    }
    return null;
}

const STATUS_GUIDE_ITEMS = [
    { status: "For Picking", desc: "Materials still need to be picked and staged on the floor." },
    { status: "Picked", desc: "Materials are staged on the floor and ready once required crew is assigned." },
    { status: "In Production", desc: "Active run on the floor — clock operators in/out and log shift output." },
    { status: "On Hold", desc: "Temporarily paused (for example, due to a machine breakdown or issue)." },
    { status: "QA Hold", desc: "Held for quality review before production can resume." },
    { status: "For QA and Reconciliation", desc: "Production finished; handed over for final quality inspection and reconciliation." },
    { status: "Production Completed", desc: "Production finished; waiting for quality check and closing." },
];

export default function JobOrderQueueModule({ initialSearch = "" }: { initialSearch?: string }) {
    const router = useRouter();
    const {
        filteredQueue,
        timeZone,
        metrics,
        isInitialLoading,
        isRefreshing,
        actionLoadingId,
        searchQuery,
        setSearchQuery,
        statusFilter,
        setStatusFilter,
        productFilter,
        setProductFilter,
        customerFilter,
        setCustomerFilter,
        branchFilter,
        setBranchFilter,
        statusOptions,
        productOptions,
        customerOptions,
        branchOptions,
        secondaryFilterCount,
        hasActiveFilters,
        clearFilters,
        refreshQueue,
        executeWorkflow,
    } = useJobOrderQueue(initialSearch);

    const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);
    const [navigatingJoId, setNavigatingJoId] = useState<number | null>(null);

    const [lifecycleModal, setLifecycleModal] = useState<{
        joId: number;
        joNo: string;
        action: OrderLifecycleActionType;
    } | null>(null);

    const [cancelModal, setCancelModal] = useState<{
        joId: number;
        joNo: string;
        mode: "cancel" | "return";
    } | null>(null);

    const handlePrimaryLinkClick = (
        event: React.MouseEvent<HTMLAnchorElement>,
        href: string,
        joId: number
    ) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
            return;
        }
        event.preventDefault();
        setNavigatingJoId(joId);
        router.push(href);
    };

    const renderPrimaryAction = (jo: QueueJobOrderItem) => {
        const joId = jo.job_order_id || jo.order_id;
        const joNo = jo.job_order_no || jo.jo_id;
        const isForPicking = isJobOrderStatus(jo.status, JOB_ORDER_STATUS.FOR_PICKING);
        const isPicked = isJobOrderStatus(jo.status, JOB_ORDER_STATUS.PICKED);
        const isOnHold = isJobOrderStatus(jo.status, JOB_ORDER_STATUS.ON_HOLD, JOB_ORDER_STATUS.QA_HOLD);
        const crewReady = (jo.crew_summary?.understaffedSteps ?? 0) === 0;
        const isNavigating = navigatingJoId === joId;

        if (isForPicking) {
            const stagingHref = `${TERMINAL_ROUTES.materialStaging}?jo=${encodeURIComponent(joNo)}`;
            return (
                <Link
                    href={stagingHref}
                    prefetch={true}
                    onMouseDown={(e) => {
                        if (e.button === 0) e.preventDefault();
                    }}
                    onClick={(e) => handlePrimaryLinkClick(e, stagingHref, joId)}
                    aria-disabled={isNavigating}
                    className={cn(
                        buttonVariants({ size: "sm", variant: "outline" }),
                        "gap-1.5 whitespace-nowrap text-xs font-semibold",
                        isNavigating && "pointer-events-none opacity-80"
                    )}
                >
                    {isNavigating ? "Opening..." : "Stage Materials"}
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
            );
        }

        if (isPicked && crewReady) {
            return (
                <Button
                    type="button"
                    size="sm"
                    disabled={actionLoadingId === joId}
                    onClick={async () => {
                        const ok = await executeWorkflow(joId, "start-production");
                        if (ok) router.push(buildTerminalHref(TERMINAL_ROUTES.floor, joId, joNo));
                    }}
                    className="gap-1.5 whitespace-nowrap bg-emerald-600 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    {actionLoadingId === joId ? "Starting..." : "Start Production"}
                </Button>
            );
        }

        const floorHref = buildTerminalHref(TERMINAL_ROUTES.floor, joId, joNo);
        const label = isPicked ? "Assign Crew" : isOnHold ? "Review Hold" : "Open Floor";
        return (
            <Link
                href={floorHref}
                prefetch={true}
                onMouseDown={(e) => {
                    if (e.button === 0) e.preventDefault();
                }}
                onClick={(e) => handlePrimaryLinkClick(e, floorHref, joId)}
                aria-disabled={isNavigating}
                className={cn(
                    buttonVariants({ size: "sm" }),
                    "gap-1.5 whitespace-nowrap text-xs font-semibold",
                    isNavigating && "pointer-events-none opacity-80"
                )}
            >
                {isNavigating ? "Opening..." : label}
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
        );
    };

    const renderMoreActions = (jo: QueueJobOrderItem) => {
        const joId = jo.job_order_id || jo.order_id;
        const joNo = jo.job_order_no || jo.jo_id;
        const isInProd = isJobOrderStatus(jo.status, JOB_ORDER_STATUS.IN_PRODUCTION);
        const isHeld = isJobOrderStatus(jo.status, JOB_ORDER_STATUS.ON_HOLD, JOB_ORDER_STATUS.QA_HOLD);
        const isCancellable = isCancellableJobOrderStatus(jo.status);
        const isCompletedOrCancelled = isJobOrderStatus(
            jo.status,
            JOB_ORDER_STATUS.CANCELLED,
            JOB_ORDER_STATUS.PRODUCTION_COMPLETED,
            JOB_ORDER_STATUS.FOR_QA_RECONCILIATION,
            JOB_ORDER_STATUS.FOR_CLOSING,
            JOB_ORDER_STATUS.CLOSED
        );
        const canReturn = isHeld || isCompletedOrCancelled;

        return (
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        aria-label={`More actions for ${joNo}`}
                        className="shrink-0"
                    >
                        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                    <DropdownMenuItem asChild className="min-h-10 cursor-pointer">
                        <Link href={buildTerminalHref(TERMINAL_ROUTES.floor, joId, joNo)}>
                            <ClipboardCheck className="mr-2 h-4 w-4" />
                            Floor Execution &amp; Timers
                        </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild className="min-h-10 cursor-pointer">
                        <Link href={buildTerminalHref(TERMINAL_ROUTES.shift, joId, joNo)}>
                            <ClipboardList className="mr-2 h-4 w-4" />
                            Shift Output &amp; History
                        </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild className="min-h-10 cursor-pointer">
                        <Link href={buildTerminalHref(TERMINAL_ROUTES.traceability, joId, joNo)}>
                            <GitBranch className="mr-2 h-4 w-4" />
                            Traceability &amp; Activity Log
                        </Link>
                    </DropdownMenuItem>

                    {(isInProd || isHeld || isCancellable || canReturn) ? <DropdownMenuSeparator /> : null}

                    {isInProd ? (
                        <DropdownMenuItem
                            onClick={() => setLifecycleModal({ joId, joNo, action: "place-on-hold" })}
                            className="min-h-10 cursor-pointer text-amber-700 dark:text-amber-400"
                        >
                            <PauseCircle className="mr-2 h-4 w-4" />
                            Place on Hold
                        </DropdownMenuItem>
                    ) : null}

                    {isHeld ? (
                        <DropdownMenuItem
                            onClick={() => setLifecycleModal({ joId, joNo, action: "resume-production" })}
                            className="min-h-10 cursor-pointer text-emerald-700 dark:text-emerald-400"
                        >
                            <CheckCircle2 className="mr-2 h-4 w-4" />
                            Resume Production
                        </DropdownMenuItem>
                    ) : null}

                    {isInProd ? (
                        <DropdownMenuItem
                            onClick={() => setLifecycleModal({ joId, joNo, action: "complete-production" })}
                            className="min-h-10 cursor-pointer text-emerald-700 dark:text-emerald-400"
                        >
                            <CheckCircle2 className="mr-2 h-4 w-4" />
                            Proceed to Final QA Inspection
                        </DropdownMenuItem>
                    ) : null}

                    {canReturn ? (
                        <DropdownMenuItem
                            onClick={() => setCancelModal({ joId, joNo, mode: "return" })}
                            className="min-h-10 cursor-pointer text-amber-700 dark:text-amber-400"
                        >
                            <Undo2 className="mr-2 h-4 w-4" />
                            Return Unused Stock
                        </DropdownMenuItem>
                    ) : null}

                    {isCancellable ? (
                        <DropdownMenuItem
                            onClick={() => setCancelModal({ joId, joNo, mode: "cancel" })}
                            className="min-h-10 cursor-pointer text-destructive focus:text-destructive"
                        >
                            <XCircle className="mr-2 h-4 w-4" />
                            Cancel Order &amp; Return Stock
                        </DropdownMenuItem>
                    ) : null}

                    {(isInProd || isHeld) ? (
                        <DropdownMenuItem
                            onClick={() => setLifecycleModal({ joId, joNo, action: "terminate-production" })}
                            className="min-h-10 cursor-pointer text-destructive focus:text-destructive"
                        >
                            <XCircle className="mr-2 h-4 w-4" />
                            Terminate Permanently
                        </DropdownMenuItem>
                    ) : null}
                </DropdownMenuContent>
            </DropdownMenu>
        );
    };

    const columns = useMemo<TableColumnDef<QueueJobOrderItem>[]>(
        () => [
            {
                id: "orderNo",
                header: "Order No.",
                width: "18%",
                sortable: true,
                sortValue: (jo) => jo.job_order_no || jo.jo_id,
                render: (jo) => (
                    <div className="space-y-1.5">
                        <div className="flex items-center gap-1.5">
                            {jo.parent_job_order_no ? (
                                <CornerDownRight className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                            ) : null}
                            <span className="font-bold text-foreground">{dash(jo.job_order_no || jo.jo_id)}</span>
                        </div>
                        {jo.parent_job_order_no ? (
                            <p className="text-[11px] font-medium text-primary/80">
                                Linked to {jo.parent_job_order_no}
                            </p>
                        ) : null}
                        <div>
                            <JobOrderStatusBadge status={jo.status} className="text-[11px]" />
                        </div>
                    </div>
                ),
            },
            {
                id: "product",
                header: "Product",
                width: "23%",
                sortable: true,
                sortValue: (jo) => jo.product_description || "",
                render: (jo) => {
                    const tasks = jo.routing_tasks || [];
                    const done = tasks.filter((t) =>
                        ["completed", "done", "closed"].includes(String(t.status || "").trim().toLowerCase())
                    ).length;
                    const pct = tasks.length > 0 ? Math.round((done / tasks.length) * 100) : 0;
                    return (
                        <div className="space-y-1.5">
                            <p className="font-semibold text-foreground leading-snug">
                                {dash(jo.product_description)}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                {jo.version_name ? <span>Recipe: {jo.version_name}</span> : null}
                                <span>
                                    Steps: <strong className="text-foreground">{done}/{tasks.length}</strong>
                                </span>
                            </div>
                            <div className="h-1.5 w-full max-w-[180px] overflow-hidden rounded-full bg-muted">
                                <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
                            </div>
                        </div>
                    );
                },
            },
            {
                id: "output",
                header: "Produced / Target",
                width: "14%",
                sortable: true,
                align: "right",
                sortValue: (jo) => Number(jo.producedQty ?? jo.completed_quantity ?? 0),
                render: (jo) => {
                    const produced = Number(jo.producedQty ?? jo.completed_quantity ?? jo.productionOutputQuantity ?? 0);
                    const target = Number(jo.target_quantity || jo.quantity || 0);
                    const unit = jo.uom_shortcut || "";
                    return (
                        <div className="whitespace-nowrap text-right font-mono text-xs tabular-nums">
                            <span className="font-bold text-emerald-700 dark:text-emerald-400">
                                {formatQty(produced)}
                            </span>
                            <span className="mx-1 text-muted-foreground">/</span>
                            <span className="font-semibold text-foreground">{formatQty(target)}</span>
                            {unit ? <span className="ml-1 text-muted-foreground">{unit}</span> : null}
                        </div>
                    );
                },
            },
            {
                id: "readiness",
                header: "Floor Status",
                width: "14%",
                sortable: true,
                sortValue: (jo) => {
                    if (jo.open_breakdown_count > 0) return 0;
                    if (jo.crew_summary.understaffedSteps > 0) return 1;
                    if (jo.crew_summary.required > 0) return 2;
                    if (isJobOrderStatus(jo.status, JOB_ORDER_STATUS.IN_PRODUCTION)) return 3;
                    if (
                        isJobOrderStatus(
                            jo.status,
                            JOB_ORDER_STATUS.PRODUCTION_COMPLETED,
                            JOB_ORDER_STATUS.FOR_QA_RECONCILIATION,
                            JOB_ORDER_STATUS.FOR_CLOSING,
                            JOB_ORDER_STATUS.QA_HOLD
                        )
                    ) {
                        return 4;
                    }
                    return 5;
                },
                render: (jo) => {
                    const isTerminal = isJobOrderStatus(jo.status, JOB_ORDER_STATUS.CANCELLED, JOB_ORDER_STATUS.CLOSED);
                    const isInQa = isJobOrderStatus(
                        jo.status,
                        JOB_ORDER_STATUS.PRODUCTION_COMPLETED,
                        JOB_ORDER_STATUS.FOR_QA_RECONCILIATION,
                        JOB_ORDER_STATUS.FOR_CLOSING,
                        JOB_ORDER_STATUS.QA_HOLD
                    );
                    const isInProd = isJobOrderStatus(jo.status, JOB_ORDER_STATUS.IN_PRODUCTION);
                    const tasks = jo.routing_tasks || [];
                    const produced = Number(jo.producedQty ?? jo.completed_quantity ?? jo.productionOutputQuantity ?? 0);
                    const target = Number(jo.target_quantity || jo.quantity || 0);

                    return (
                        <div className="space-y-1.5 text-xs">
                            {jo.open_breakdown_count > 0 ? (
                                <Badge variant="outline" className="gap-1 border-destructive/40 bg-destructive/10 text-destructive">
                                    <Wrench className="h-3 w-3" aria-hidden="true" />
                                    {jo.open_breakdown_count} Open Breakdown{jo.open_breakdown_count > 1 ? "s" : ""}
                                </Badge>
                            ) : null}
                            {jo.crew_summary.understaffedSteps > 0 ? (
                                <Badge variant="outline" className="gap-1 border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300">
                                    <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                                    Needs crew ({jo.crew_summary.staffed}/{jo.crew_summary.required})
                                </Badge>
                            ) : jo.crew_summary.required > 0 ? (
                                <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                                    <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                    Crew {jo.crew_summary.staffed}/{jo.crew_summary.required}
                                    {jo.active_operator_count > 0 ? ` · ${jo.active_operator_count} running` : ""}
                                </span>
                            ) : isTerminal ? (
                                <span className="text-muted-foreground">-</span>
                            ) : isInQa ? (
                                <Badge variant="outline" className="gap-1 border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-300">
                                    <ClipboardCheck className="h-3 w-3" aria-hidden="true" />
                                    Handed to QA
                                </Badge>
                            ) : isInProd && tasks.length > 0 ? (
                                <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                    {target > 0 && produced >= target ? "Ready for Final QA" : "All steps done"}
                                </span>
                            ) : (
                                <span className="text-muted-foreground">-</span>
                            )}
                        </div>
                    );
                },
            },
            {
                id: "dueDate",
                header: "Due Date",
                width: "11%",
                sortable: true,
                sortValue: (jo) => jo.due_date || "9999-12-31",
                render: (jo) => {
                    const cue = getDueCue(jo.due_date, jo.status, timeZone);
                    return (
                        <div className="whitespace-nowrap space-y-1 text-xs">
                            <p className="font-semibold text-foreground">{formatZoneDateOnly(jo.due_date, timeZone)}</p>
                            {cue ? (
                                <Badge variant="outline" className={cn("text-[10px] font-semibold", cue.className)}>
                                    {cue.label}
                                </Badge>
                            ) : null}
                        </div>
                    );
                },
            },
            {
                id: "actions",
                header: "Action",
                width: "20%",
                align: "right",
                render: (jo) => (
                    <div className="flex items-center justify-end gap-1.5">
                        {renderPrimaryAction(jo)}
                        {renderMoreActions(jo)}
                    </div>
                ),
            },
        ],
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [timeZone, actionLoadingId, navigatingJoId]
    );

    return (
        <TerminalMotionRoot>
            <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 pb-16">
                <JobOrderContextBar
                    title="Production Queue"
                    subtitle="See which orders are ready to start, currently running on the floor, or need attention."
                    onRefresh={refreshQueue}
                    isRefreshing={isRefreshing}
                    rightSlot={
                        <Popover>
                            <PopoverTrigger asChild>
                                <Button type="button" variant="outline" size="sm" className="gap-1.5 text-xs font-semibold">
                                    <HelpCircle className="h-4 w-4" aria-hidden="true" />
                                    Status Guide
                                </Button>
                            </PopoverTrigger>
                            <PopoverContent align="end" className="w-80 space-y-2.5 p-4">
                                <p className="text-sm font-bold text-foreground">Order Status Guide</p>
                                <div className="space-y-2">
                                    {STATUS_GUIDE_ITEMS.map((item) => (
                                        <div key={item.status} className="space-y-0.5 text-xs">
                                            <JobOrderStatusBadge status={item.status} className="text-[10px]" />
                                            <p className="text-muted-foreground">{item.desc}</p>
                                        </div>
                                    ))}
                                </div>
                            </PopoverContent>
                        </Popover>
                    }
                />

                {/* Calm 3-card KPI strip */}
                <MotionList className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <MotionListItem>
                        <div className="flex items-center justify-between rounded-2xl border border-border/80 bg-card p-4 shadow-2xs">
                            <div>
                                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                    Active Production Orders
                                </p>
                                <p className="mt-1 text-2xl font-extrabold tabular-nums text-foreground">
                                    {isInitialLoading ? "-" : metrics.inProductionCount}
                                </p>
                            </div>
                            <div className="rounded-xl bg-primary/10 p-3 text-primary">
                                <ClipboardCheck className="h-5 w-5" aria-hidden="true" />
                            </div>
                        </div>
                    </MotionListItem>

                    <MotionListItem>
                        <div className="flex items-center justify-between rounded-2xl border border-border/80 bg-card p-4 shadow-2xs">
                            <div>
                                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                    Operators Currently Clocked In
                                </p>
                                <p className="mt-1 text-2xl font-extrabold tabular-nums text-foreground">
                                    {metrics.activeOperatorCount === null ? "-" : metrics.activeOperatorCount}
                                </p>
                            </div>
                            <div className="rounded-xl bg-emerald-500/10 p-3 text-emerald-600 dark:text-emerald-400">
                                <Users className="h-5 w-5" aria-hidden="true" />
                            </div>
                        </div>
                    </MotionListItem>

                    <MotionListItem>
                        <div className="flex items-center justify-between rounded-2xl border border-border/80 bg-card p-4 shadow-2xs">
                            <div>
                                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                    Completed Steps (Active Orders)
                                </p>
                                <p className="mt-1 text-2xl font-extrabold tabular-nums text-foreground">
                                    {isInitialLoading ? "-" : `${metrics.completedSteps} / ${metrics.totalSteps}`}
                                </p>
                            </div>
                            <div className="rounded-xl bg-amber-500/10 p-3 text-amber-600 dark:text-amber-400">
                                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                            </div>
                        </div>
                    </MotionListItem>
                </MotionList>

                {/* Collapsible Secondary Filters + Main Queue Table */}
                <div className="rounded-2xl border border-border/80 bg-card p-4 shadow-2xs sm:p-5">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <h2 className="text-base font-bold text-foreground">Orders on the Shop Floor</h2>
                            <p className="text-xs text-muted-foreground">
                                Click any column header to sort. Use the action button to open an order directly.
                            </p>
                        </div>
                    </div>

                    {/* Smooth Collapsible Secondary Filter Panel (padding inside motion wrapper prevents margin snap) */}
                    <MotionCollapsible open={moreFiltersOpen}>
                        <div className="pt-3">
                            <div className="grid grid-cols-1 gap-3 rounded-xl border border-border/70 bg-muted/20 p-3.5 sm:grid-cols-3">
                                <div className="space-y-1">
                                    <label className="text-xs font-semibold text-muted-foreground">Product</label>
                                    <SearchableCombobox
                                        options={productOptions}
                                        value={productFilter}
                                        onValueChange={setProductFilter}
                                        placeholder="All Products"
                                        searchPlaceholder="Search product description..."
                                        ariaLabel="Filter by Product"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <label className="text-xs font-semibold text-muted-foreground">Customer</label>
                                    <SearchableCombobox
                                        options={customerOptions}
                                        value={customerFilter}
                                        onValueChange={setCustomerFilter}
                                        placeholder="All Customers"
                                        searchPlaceholder="Search customer..."
                                        ariaLabel="Filter by Customer"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <label className="text-xs font-semibold text-muted-foreground">Branch</label>
                                    <SearchableCombobox
                                        options={branchOptions}
                                        value={branchFilter}
                                        onValueChange={setBranchFilter}
                                        placeholder="All Branches"
                                        searchPlaceholder="Search branch..."
                                        ariaLabel="Filter by Branch"
                                    />
                                </div>
                            </div>
                        </div>
                    </MotionCollapsible>

                    <div className="mt-3">
                    <SortablePaginatedTable
                        data={filteredQueue}
                        columns={columns}
                        getRowKey={(jo) => String(jo.job_order_id || jo.jo_id)}
                        searchQuery={searchQuery}
                        onSearchChange={setSearchQuery}
                        filterResetKey={`${searchQuery}|${statusFilter}|${productFilter}|${customerFilter}|${branchFilter}`}
                        searchPlaceholder="Search by Order No., Product, or Customer..."
                        isLoading={isInitialLoading}
                        isRefreshing={isRefreshing}
                        defaultPageSize={10}
                        minHeightClass="min-h-[380px]"
                        tableMinWidthClass="min-w-[820px]"
                        emptyTitle="No production orders match your filters"
                        emptyDescription="Clear your filters or refresh the queue to check for newly released orders."
                        emptyAction={
                            hasActiveFilters ? (
                                <Button type="button" variant="outline" size="sm" onClick={clearFilters} className="gap-1.5">
                                    <RotateCcw className="h-3.5 w-3.5" />
                                    Reset Filters
                                </Button>
                            ) : undefined
                        }
                        toolbarLeft={
                            <div className="flex flex-wrap items-center gap-2">
                                <div className="w-full sm:w-[210px]">
                                    <SearchableCombobox
                                        options={statusOptions}
                                        value={statusFilter}
                                        onValueChange={setStatusFilter}
                                        placeholder="All Statuses"
                                        searchPlaceholder="Filter status..."
                                        ariaLabel="Filter by Status"
                                    />
                                </div>
                                <Button
                                    type="button"
                                    variant={moreFiltersOpen || secondaryFilterCount > 0 ? "secondary" : "outline"}
                                    onClick={() => setMoreFiltersOpen((prev) => !prev)}
                                    className="gap-2 px-3 text-xs font-semibold"
                                >
                                    <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span>More Filters</span>
                                    {secondaryFilterCount > 0 ? (
                                        <Badge className="h-5 min-w-5 px-1.5 text-[10px]">{secondaryFilterCount}</Badge>
                                    ) : null}
                                </Button>
                                {hasActiveFilters ? (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        onClick={clearFilters}
                                        className="gap-1.5 px-2.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
                                    >
                                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                                        Reset
                                    </Button>
                                ) : null}
                            </div>
                        }
                        renderMobileCard={(jo) => {
                            const produced = Number(jo.producedQty ?? jo.completed_quantity ?? 0);
                            const target = Number(jo.target_quantity || jo.quantity || 0);
                            const dueCue = getDueCue(jo.due_date, jo.status, timeZone);
                            return (
                                <div className="space-y-3">
                                    <div className="flex items-start justify-between gap-2">
                                        <div>
                                            <p className="text-sm font-bold text-foreground">
                                                {dash(jo.job_order_no || jo.jo_id)}
                                            </p>
                                            <p className="mt-0.5 text-sm font-medium text-foreground">
                                                {dash(jo.product_description)}
                                            </p>
                                        </div>
                                        <JobOrderStatusBadge status={jo.status} className="shrink-0 text-[11px]" />
                                    </div>
                                    <div className="grid grid-cols-2 gap-2 text-xs">
                                        <div>
                                            <span className="text-muted-foreground">Produced / Target</span>
                                            <p className="font-mono font-bold text-foreground">
                                                {formatQty(produced)} / {formatQty(target)} {jo.uom_shortcut || ""}
                                            </p>
                                        </div>
                                        <div>
                                            <span className="text-muted-foreground">Due Date</span>
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <span className="font-semibold text-foreground">
                                                    {formatZoneDateOnly(jo.due_date, timeZone)}
                                                </span>
                                                {dueCue ? (
                                                    <Badge variant="outline" className={cn("text-[10px]", dueCue.className)}>
                                                        {dueCue.label}
                                                    </Badge>
                                                ) : null}
                                            </div>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2 pt-1">
                                        <div className="flex-1">{renderPrimaryAction(jo)}</div>
                                        {renderMoreActions(jo)}
                                    </div>
                                </div>
                            );
                        }}
                    />
                    </div>
                </div>

                {/* Focused Order Lifecycle Modal */}
                <OrderLifecycleActionModal
                    open={lifecycleModal !== null}
                    onOpenChange={(open) => !open && setLifecycleModal(null)}
                    action={lifecycleModal?.action ?? null}
                    jobOrderNo={lifecycleModal?.joNo ?? ""}
                    loading={lifecycleModal !== null && actionLoadingId === lifecycleModal.joId}
                    onConfirm={async (input) => {
                        if (!lifecycleModal) return false;
                        return executeWorkflow(lifecycleModal.joId, lifecycleModal.action, input);
                    }}
                />

                {/* Focused Cancellation / Return Modal */}
                <OrderCancellationReturnModal
                    open={cancelModal !== null}
                    onOpenChange={(open) => !open && setCancelModal(null)}
                    mode={cancelModal?.mode ?? "cancel"}
                    jobOrderId={cancelModal?.joId ?? null}
                    jobOrderNo={cancelModal?.joNo ?? ""}
                    onCompleted={refreshQueue}
                />

                <ScrollQuickNav />
            </div>
        </TerminalMotionRoot>
    );
}
