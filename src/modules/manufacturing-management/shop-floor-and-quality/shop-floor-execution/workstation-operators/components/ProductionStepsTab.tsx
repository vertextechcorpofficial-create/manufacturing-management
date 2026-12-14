"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
    AlertTriangle,
    ArrowLeftRight,
    CheckCircle2,
    ChevronDown,
    Clock,
    ExternalLink,
    MoreHorizontal,
    Package,
    Pencil,
    Play,
    Plus,
    Square,
    Trash2,
    User,
    Wrench,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { parseUtc } from "@/lib/datetime";
import { MotionCollapsible, MotionEmptyState } from "../../shared/components/MotionPrimitives";
import { SearchableCombobox } from "../../shared/components/SearchableCombobox";
import {
    dash,
    formatBreakdownStageLabel,
    formatHoursDuration,
    formatQty,
    formatZoneDateTime,
    getOperatorFullName,
    TERMINAL_ROUTES,
} from "../../shared/labels";
import type {
    ActiveRunningOperator,
    JobOrderDetail,
    JobOrderMaterialSummary,
    OperatorUser,
    ProductionStep,
    StepOperatorRecord,
} from "../../shared/types";
import type { RosterModalTarget } from "./FloorModals";

interface OperatorGroup {
    userId: number;
    name: string;
    position: string;
    totalHours: number;
    activeSession: StepOperatorRecord | null;
    latestCompletedSession: StepOperatorRecord | null;
}

function formatSecondsTimer(totalSeconds: number): string {
    const safe = Math.max(0, Math.floor(totalSeconds));
    const hh = String(Math.floor(safe / 3600)).padStart(2, "0");
    const mm = String(Math.floor((safe % 3600) / 60)).padStart(2, "0");
    const ss = String(safe % 60).padStart(2, "0");
    return `${hh}:${mm}:${ss}`;
}

export function ProductionStepsTab({
    detail,
    steps,
    operators,
    assignedPersonnel,
    users,
    materials,
    busyOperatorByUserId,
    timeZone,
    canRunTimers,
    readOnly,
    canChangeWorkstation,
    pendingActionKey,
    onAssignOperator,
    onStartTimer,
    onStopTimer,
    onOpenRosterModal,
    onChangeWorkstation,
    onRequestCompleteStep,
}: {
    detail: JobOrderDetail;
    steps: ProductionStep[];
    operators: StepOperatorRecord[];
    assignedPersonnel: Record<string, number[]>;
    users: OperatorUser[];
    materials: JobOrderMaterialSummary[];
    busyOperatorByUserId: Map<number, ActiveRunningOperator>;
    timeZone: string | null;
    canRunTimers: boolean;
    readOnly: boolean;
    canChangeWorkstation: boolean;
    pendingActionKey: string | null;
    onAssignOperator: (step: ProductionStep, userId: number) => void;
    onStartTimer: (step: ProductionStep, userId: number) => void;
    onStopTimer: (step: ProductionStep, userId: number) => void;
    onOpenRosterModal: (target: RosterModalTarget) => void;
    onChangeWorkstation: (step: ProductionStep) => void;
    onRequestCompleteStep: (step: ProductionStep) => void;
}) {
    const [search, setSearch] = useState("");
    const [expandedMaterials, setExpandedMaterials] = useState<Record<number, boolean>>({});
    const [selectedNewOpByStep, setSelectedNewOpByStep] = useState<Record<number, string>>({});
    const [nowMs, setNowMs] = useState(() => Date.now());

    const anyRunning = useMemo(
        () => operators.some((o) => !o.is_placeholder && Boolean(o.started_at) && !o.stopped_at),
        [operators]
    );

    useEffect(() => {
        if (!anyRunning) return;
        const t = setInterval(() => setNowMs(Date.now()), 1000);
        return () => clearInterval(t);
    }, [anyRunning]);

    const filteredSteps = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return steps;
        return steps.filter((s) => {
            const hay = `${s.sequence_order} ${s.name} ${s.status} ${s.work_center?.work_center_name || s.work_center_name || ""}`.toLowerCase();
            return hay.includes(q);
        });
    }, [steps, search]);

    const userMap = useMemo(() => {
        const map = new Map<number, OperatorUser>();
        users.forEach((u) => {
            const id = Number(u.user_id || u.id);
            if (id > 0) map.set(id, u);
        });
        return map;
    }, [users]);

    const buildGroupsForStep = (step: ProductionStep): OperatorGroup[] => {
        const groups = new Map<number, OperatorGroup>();
        const stepOps = operators.filter(
            (o) => Number(o.task_id) === Number(step.id) && (o.is_active !== false || (o.started_at && !o.stopped_at))
        );

        for (const op of stepOps) {
            const uid = Number(op.user_id);
            if (!uid) continue;
            const user = userMap.get(uid);
            const existing = groups.get(uid) || {
                userId: uid,
                name: op.user_name?.trim() || getOperatorFullName(user),
                position: op.user_position || user?.user_position || user?.position || "Operator",
                totalHours: 0,
                activeSession: null,
                latestCompletedSession: null,
            };
            existing.totalHours += Number(op.actual_hours || 0);
            if (op.started_at && !op.stopped_at) existing.activeSession = op;
            if (op.started_at && op.stopped_at) existing.latestCompletedSession = op;
            groups.set(uid, existing);
        }

        const fromJson =
            assignedPersonnel[String(step.id)] ??
            (step.jo_route_id ? assignedPersonnel[String(step.jo_route_id)] : undefined) ??
            (step.routing_id ? assignedPersonnel[String(step.routing_id)] : undefined) ??
            [];
        if (Array.isArray(fromJson)) {
            for (const rawUid of fromJson) {
                const uid = Number(rawUid);
                if (!uid || groups.has(uid)) continue;
                const user = userMap.get(uid);
                groups.set(uid, {
                    userId: uid,
                    name: getOperatorFullName(user),
                    position: user?.user_position || user?.position || "Operator",
                    totalHours: 0,
                    activeSession: null,
                    latestCompletedSession: null,
                });
            }
        }

        return [...groups.values()];
    };

    const getBatchesForProduct = (productId: number): string[] => {
        const found = new Set<string>();
        materials
            .filter((m) => Number(m.product_id) === Number(productId))
            .forEach((m) => {
                (m.reservations || []).forEach((r) => {
                    if (r.batch_no) found.add(r.batch_no);
                });
            });
        return [...found];
    };

    return (
        <div className="space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <Input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter production steps or workstations..."
                    aria-label="Filter production steps"
                    className="sm:max-w-sm"
                />
                <span className="text-xs font-medium text-muted-foreground">
                    Showing <strong className="text-foreground">{filteredSteps.length}</strong> of{" "}
                    <strong className="text-foreground">{steps.length}</strong> steps
                </span>
            </div>

            {filteredSteps.length === 0 ? (
                <MotionEmptyState
                    title="No matching production steps"
                    description="Clear your search filter to view all steps for this order."
                />
            ) : (
                <div className="space-y-4 min-h-[340px]">
                    {filteredSteps.map((step) => {
                        const isCompleted = ["completed", "done", "closed"].includes(
                            String(step.status || "").trim().toLowerCase()
                        );
                        const groups = buildGroupsForStep(step);
                        const requiredCrew = Math.max(1, step.required_crew || 1);
                        const isUnderstaffed = !isCompleted && groups.length < requiredCrew;
                        const hasRunningTimer = groups.some((g) => g.activeSession !== null);
                        const machineCondition = String(step.work_center?.asset?.condition || "").trim().toLowerCase();
                        const machineDown =
                            Boolean(step.open_breakdown) ||
                            ["under maintenance", "bad", "discontinued"].includes(machineCondition);

                        const completeDisabledReason = isCompleted
                            ? "Step already completed."
                            : readOnly
                                ? "Order is read-only."
                                : !canRunTimers
                                    ? "Start production first."
                                    : machineDown
                                        ? "Resolve open machine breakdown before completing this step."
                                        : hasRunningTimer
                                            ? "Stop all running operator timers on this step before completing it."
                                            : null;

                        const assignedIds = new Set(groups.map((g) => g.userId));
                        const availableOperatorOptions = users
                            .map((u) => {
                                const uid = Number(u.user_id || u.id);
                                if (!uid || assignedIds.has(uid)) return null;
                                const busy = busyOperatorByUserId.get(uid);
                                if (busy && busy.taskId !== step.id) return null; // Hide operators running a timer elsewhere
                                return {
                                    value: String(uid),
                                    label: getOperatorFullName(u),
                                    sublabel: u.user_position || u.position || "Operator",
                                };
                            })
                            .filter((x): x is NonNullable<typeof x> => x !== null);

                        const materialsOpen = Boolean(expandedMaterials[step.id]);
                        const bomItems = step.bom_items || [];
                        const plannedHours =
                            Number(step.planned_setup_hours || 0) + Number(step.planned_run_hours || 0);

                        return (
                            <article
                                key={step.id}
                                className={cn(
                                    "rounded-2xl border bg-card p-4 shadow-2xs transition-colors sm:p-5",
                                    machineDown
                                        ? "border-destructive/50"
                                        : isCompleted
                                            ? "border-emerald-500/40 bg-emerald-500/[0.02]"
                                            : hasRunningTimer
                                                ? "border-primary/50"
                                                : "border-border/80"
                                )}
                            >
                                {/* Step Header Row */}
                                <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                                    <div className="flex items-start gap-3">
                                        <span
                                            className={cn(
                                                "flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-sm font-bold",
                                                isCompleted
                                                    ? "border-emerald-600 bg-emerald-600 text-white"
                                                    : machineDown
                                                        ? "border-destructive bg-destructive text-white"
                                                        : hasRunningTimer
                                                            ? "border-primary bg-primary text-primary-foreground"
                                                            : "border-border bg-muted text-foreground"
                                            )}
                                        >
                                            {isCompleted ? <CheckCircle2 className="h-5 w-5" /> : step.sequence_order}
                                        </span>
                                        <div className="min-w-0 space-y-1">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <h3 className="text-base font-bold text-foreground">
                                                    {dash(step.name)}
                                                </h3>
                                                <Badge variant="outline" className="text-xs font-semibold">
                                                    {dash(step.status)}
                                                </Badge>
                                                <Badge
                                                    variant="outline"
                                                    className={cn(
                                                        "text-xs font-semibold",
                                                        isUnderstaffed
                                                            ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                                                            : "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                                                    )}
                                                >
                                                    Crew {groups.length} / {requiredCrew}
                                                </Badge>
                                            </div>
                                            <p className="text-xs text-muted-foreground">
                                                Workstation:{" "}
                                                <strong className="text-foreground">
                                                    {dash(step.work_center?.work_center_name || step.work_center_name)}
                                                </strong>
                                                {step.work_center?.production_line?.line_name ? (
                                                    <>
                                                        {" "}
                                                        · Line:{" "}
                                                        <strong className="text-foreground">
                                                            {step.work_center.production_line.line_name}
                                                        </strong>
                                                    </>
                                                ) : null}
                                                {step.work_center?.asset?.condition ? (
                                                    <>
                                                        {" "}
                                                        · Condition:{" "}
                                                        <strong
                                                            className={cn(
                                                                machineDown ? "text-destructive" : "text-emerald-700 dark:text-emerald-400"
                                                            )}
                                                        >
                                                            {step.work_center.asset.condition}
                                                        </strong>
                                                    </>
                                                ) : null}
                                                {" · "}Planned: <span className="font-mono">{formatHoursDuration(plannedHours)}</span>
                                            </p>
                                        </div>
                                    </div>

                                    {/* Step Actions */}
                                    <div className="flex flex-wrap items-center gap-2">
                                        {canChangeWorkstation && !isCompleted ? (
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                disabled={hasRunningTimer}
                                                title={
                                                    hasRunningTimer
                                                        ? "Stop running operator timers on this step before changing its workstation."
                                                        : "Switch this step to another workstation"
                                                }
                                                onClick={() => onChangeWorkstation(step)}
                                                className={cn(
                                                    "gap-1.5 text-xs font-semibold",
                                                    machineDown && "border-amber-500/60 bg-amber-500/10 text-amber-800 hover:bg-amber-500/20 dark:text-amber-300"
                                                )}
                                            >
                                                <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                                                Change Workstation
                                            </Button>
                                        ) : null}
                                        {bomItems.length > 0 ? (
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={() =>
                                                    setExpandedMaterials((prev) => ({
                                                        ...prev,
                                                        [step.id]: !prev[step.id],
                                                    }))
                                                }
                                                className="gap-1.5 text-xs font-semibold"
                                            >
                                                <Package className="h-3.5 w-3.5" aria-hidden="true" />
                                                Materials ({bomItems.length})
                                                <ChevronDown
                                                    className={cn(
                                                        "h-3.5 w-3.5 transition-transform",
                                                        materialsOpen && "rotate-180"
                                                    )}
                                                />
                                            </Button>
                                        ) : null}

                                        {!isCompleted && !readOnly ? (
                                            (() => {
                                                const breakdownDisabled = !canRunTimers || machineDown;
                                                const breakdownParams = new URLSearchParams({ tab: "report" });
                                                const assetId = step.work_center?.asset_id ?? step.work_center?.asset?.id;
                                                if (assetId) breakdownParams.set("machineId", String(assetId));
                                                const joLabel = detail.job_order_no || detail.jo_id;
                                                if (joLabel) breakdownParams.set("jo", joLabel);
                                                if (step.name) breakdownParams.set("step", step.name);
                                                const breakdownHref = `${TERMINAL_ROUTES.breakdownTracker}?${breakdownParams.toString()}`;

                                                if (breakdownDisabled) {
                                                    return (
                                                        <Button
                                                            type="button"
                                                            variant="outline"
                                                            size="sm"
                                                            disabled
                                                            className="gap-1.5 border-destructive/40 text-xs font-semibold text-destructive hover:bg-destructive/10 hover:text-destructive"
                                                        >
                                                            <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                                                            Breakdown
                                                        </Button>
                                                    );
                                                }

                                                return (
                                                    <Button
                                                        asChild
                                                        variant="outline"
                                                        size="sm"
                                                        className="gap-1.5 border-destructive/40 text-xs font-semibold text-destructive hover:bg-destructive/10 hover:text-destructive"
                                                    >
                                                        <Link href={breakdownHref}>
                                                            <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                                                            Breakdown
                                                        </Link>
                                                    </Button>
                                                );
                                            })()
                                        ) : null}

                                        {!isCompleted ? (
                                            <Button
                                                type="button"
                                                size="sm"
                                                disabled={Boolean(completeDisabledReason) || pendingActionKey === `complete:${step.id}`}
                                                title={completeDisabledReason || "Mark this step complete"}
                                                onClick={() => onRequestCompleteStep(step)}
                                                className="gap-1.5 bg-emerald-600 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                                            >
                                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                                {pendingActionKey === `complete:${step.id}` ? "Completing..." : "Complete Step"}
                                            </Button>
                                        ) : (
                                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                                                <CheckCircle2 className="h-4 w-4" />
                                                Completed {step.completed_at ? `· ${formatZoneDateTime(step.completed_at, timeZone)}` : ""}
                                            </span>
                                        )}
                                    </div>
                                </div>

                                {/* Open Breakdown Alert Banner */}
                                {machineDown ? (
                                    <div className="mt-3 flex flex-col items-start justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/[0.06] p-3.5 text-xs sm:flex-row sm:items-center">
                                        <div className="space-y-1">
                                            <p className="flex items-center gap-1.5 font-bold text-destructive">
                                                <AlertTriangle className="h-4 w-4 shrink-0" />
                                                Machine Breakdown Open
                                                {step.open_breakdown ? ` — ${step.open_breakdown.ticketNo}` : ""}
                                            </p>
                                            <p className="text-foreground">
                                                {step.open_breakdown
                                                    ? `${step.open_breakdown.category} · Stage: ${formatBreakdownStageLabel(step.open_breakdown.stage)} · ${step.open_breakdown.description}`
                                                    : "Machine is currently under maintenance. Complete Step and operator timers are locked until restored."}
                                            </p>
                                            {step.open_breakdown?.technicianName ? (
                                                <p className="text-muted-foreground">
                                                    Assigned Technician: <strong className="text-foreground">{step.open_breakdown.technicianName}</strong>
                                                </p>
                                            ) : null}
                                        </div>
                                        <Button asChild size="sm" variant="outline" className="shrink-0 gap-1.5 bg-background text-xs font-semibold">
                                            <Link href={TERMINAL_ROUTES.breakdownTracker}>
                                                Open Breakdown Tracker
                                                <ExternalLink className="h-3.5 w-3.5" />
                                            </Link>
                                        </Button>
                                    </div>
                                ) : null}

                                {/* Complete Step Guidance Note when timers are running */}
                                {!isCompleted && !machineDown && hasRunningTimer && canRunTimers ? (
                                    <p className="mt-2.5 text-xs text-muted-foreground">
                                        Stop all running operator timers on this step before clicking <strong>Complete Step</strong>.
                                    </p>
                                ) : null}

                                {/* Smooth Collapsible Step Materials */}
                                <MotionCollapsible open={materialsOpen}>
                                    <div className="mt-3 rounded-xl border border-border/70 bg-muted/20 p-3.5">
                                        <p className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                                            Materials Used in This Step
                                        </p>
                                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                            {bomItems.map((item, idx) => {
                                                const batches = getBatchesForProduct(item.product_id);
                                                return (
                                                    <div
                                                        key={`${item.product_id}-${idx}`}
                                                        className="rounded-lg border border-border/70 bg-background px-3 py-2 text-xs"
                                                    >
                                                        <p className="font-semibold text-foreground">
                                                            {dash(item.product_description)}
                                                        </p>
                                                        <p className="mt-0.5 text-muted-foreground">
                                                            Needed:{" "}
                                                            <strong className="font-mono text-foreground">
                                                                {formatQty(item.total_needed)} {dash(item.unit_shortcut)}
                                                            </strong>
                                                            {batches.length > 0 ? ` · Batches: ${batches.join(", ")}` : ""}
                                                        </p>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                </MotionCollapsible>

                                {/* Operator Crew Cards */}
                                <div className="mt-4 space-y-3 border-t border-border/70 pt-3.5">
                                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                                        {groups.length === 0 ? (
                                            <div className="col-span-full rounded-xl border border-dashed border-amber-500/40 bg-amber-500/[0.04] px-4 py-3 text-xs font-medium text-amber-800 dark:text-amber-300">
                                                No operators assigned yet. Assign at least {requiredCrew} operator
                                                {requiredCrew > 1 ? "s" : ""} to this step.
                                            </div>
                                        ) : (
                                            groups.map((op) => {
                                                const isRunning = op.activeSession !== null;
                                                const startedMs = op.activeSession?.started_at
                                                    ? parseUtc(op.activeSession.started_at)?.getTime()
                                                    : null;
                                                const liveSec =
                                                    isRunning && startedMs
                                                        ? Math.max(0, Math.floor((nowMs - startedMs) / 1000))
                                                        : 0;
                                                const totalSeconds = Math.round(op.totalHours * 3600) + liveSec;
                                                const timerKey = `${step.id}:${op.userId}`;
                                                const isBusy = pendingActionKey === timerKey;

                                                return (
                                                    <div
                                                        key={op.userId}
                                                        className={cn(
                                                            "flex flex-col justify-between gap-2.5 rounded-xl border p-3 transition-colors",
                                                            isRunning
                                                                ? "border-emerald-500/50 bg-emerald-500/[0.05]"
                                                                : "border-border/70 bg-muted/20"
                                                        )}
                                                    >
                                                        <div className="flex items-start justify-between gap-2">
                                                            <div className="min-w-0">
                                                                <p className="flex items-center gap-1.5 truncate text-sm font-bold text-foreground">
                                                                    <User className="h-3.5 w-3.5 shrink-0 text-primary" />
                                                                    <span className="truncate">{op.name}</span>
                                                                </p>
                                                                <p className="text-xs text-muted-foreground">{op.position}</p>
                                                            </div>

                                                            <span
                                                                className={cn(
                                                                    "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-xs font-bold tabular-nums",
                                                                    isRunning
                                                                        ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                                                        : "border-border bg-background text-muted-foreground"
                                                                )}
                                                            >
                                                                <Clock className="h-3 w-3" aria-hidden="true" />
                                                                {formatSecondsTimer(totalSeconds)}
                                                            </span>
                                                        </div>

                                                        {isRunning || (!isCompleted && !readOnly) ? (
                                                            <div className="flex items-center gap-1.5 pt-1">
                                                                {isRunning ? (
                                                                    <Button
                                                                        type="button"
                                                                        size="sm"
                                                                        disabled={isBusy}
                                                                        onClick={() => onStopTimer(step, op.userId)}
                                                                        className="flex-1 gap-1.5 bg-amber-600 text-xs font-semibold text-white hover:bg-amber-500"
                                                                    >
                                                                        <Square className="h-3.5 w-3.5" aria-hidden="true" />
                                                                        {isBusy ? "Stopping..." : "Stop Timer"}
                                                                    </Button>
                                                                ) : (
                                                                    <Button
                                                                        type="button"
                                                                        size="sm"
                                                                        disabled={!canRunTimers || machineDown || isBusy}
                                                                        onClick={() => onStartTimer(step, op.userId)}
                                                                        className="flex-1 gap-1.5 bg-emerald-600 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                                                                    >
                                                                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                                                                        {isBusy ? "Starting..." : "Start Timer"}
                                                                    </Button>
                                                                )}

                                                                {!isCompleted && !readOnly ? (
                                                                    <DropdownMenu>
                                                                        <DropdownMenuTrigger asChild>
                                                                            <Button
                                                                                type="button"
                                                                                variant="outline"
                                                                                size="icon-sm"
                                                                                aria-label={`Manage ${op.name}`}
                                                                                className="shrink-0"
                                                                            >
                                                                                <MoreHorizontal className="h-4 w-4" />
                                                                            </Button>
                                                                        </DropdownMenuTrigger>
                                                                        <DropdownMenuContent align="end" className="w-48">
                                                                            <DropdownMenuItem
                                                                                onClick={() =>
                                                                                    onOpenRosterModal({
                                                                                        mode: "swap",
                                                                                        step,
                                                                                        operatorUserId: op.userId,
                                                                                        operatorName: op.name,
                                                                                    })
                                                                                }
                                                                                className="min-h-10 cursor-pointer"
                                                                            >
                                                                                <ArrowLeftRight className="mr-2 h-4 w-4" />
                                                                                Swap Operator
                                                                            </DropdownMenuItem>
                                                                            {op.latestCompletedSession ? (
                                                                                <DropdownMenuItem
                                                                                onClick={() =>
                                                                                    onOpenRosterModal({
                                                                                        mode: "edit-times",
                                                                                        step,
                                                                                        operatorUserId: op.userId,
                                                                                        operatorName: op.name,
                                                                                        routeOperatorId: op.latestCompletedSession?.id,
                                                                                        startedAt: op.latestCompletedSession?.started_at,
                                                                                        stoppedAt: op.latestCompletedSession?.stopped_at,
                                                                                    })
                                                                                }
                                                                                className="min-h-10 cursor-pointer"
                                                                            >
                                                                                <Pencil className="mr-2 h-4 w-4" />
                                                                                Edit Shift Times
                                                                            </DropdownMenuItem>
                                                                        ) : null}
                                                                        {!isRunning ? (
                                                                            <DropdownMenuItem
                                                                                onClick={() =>
                                                                                    onOpenRosterModal({
                                                                                        mode: "remove",
                                                                                        step,
                                                                                        operatorUserId: op.userId,
                                                                                        operatorName: op.name,
                                                                                    })
                                                                                }
                                                                                className="min-h-10 cursor-pointer text-destructive focus:text-destructive"
                                                                            >
                                                                                <Trash2 className="mr-2 h-4 w-4" />
                                                                                Remove from Step
                                                                            </DropdownMenuItem>
                                                                        ) : null}
                                                                    </DropdownMenuContent>
                                                                </DropdownMenu>
                                                                ) : null}
                                                            </div>
                                                        ) : null}
                                                    </div>
                                                );
                                            })
                                        )}
                                    </div>

                                    {/* Add Operator Picker (hides operators running timers elsewhere) */}
                                    {!isCompleted && !readOnly ? (
                                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                                            <div className="w-full sm:max-w-xs">
                                                <SearchableCombobox
                                                    options={availableOperatorOptions}
                                                    value={selectedNewOpByStep[step.id] || ""}
                                                    onValueChange={(val) =>
                                                        setSelectedNewOpByStep((prev) => ({ ...prev, [step.id]: val }))
                                                    }
                                                    placeholder="Assign operator to this step..."
                                                    searchPlaceholder="Search available operators..."
                                                    emptyText="No available operators (busy operators are hidden)."
                                                    ariaLabel={`Assign operator to ${step.name}`}
                                                />
                                            </div>
                                            <Button
                                                type="button"
                                                variant="outline"
                                                disabled={
                                                    !selectedNewOpByStep[step.id] ||
                                                    pendingActionKey === `assign:${step.id}`
                                                }
                                                onClick={() => {
                                                    const uid = Number(selectedNewOpByStep[step.id]);
                                                    if (!uid) return;
                                                    onAssignOperator(step, uid);
                                                    setSelectedNewOpByStep((prev) => ({ ...prev, [step.id]: "" }));
                                                }}
                                                className="gap-1.5 px-3.5 text-xs font-semibold"
                                            >
                                                <Plus className="h-4 w-4" aria-hidden="true" />
                                                Assign Operator
                                            </Button>
                                        </div>
                                    ) : null}
                                </div>
                            </article>
                        );
                    })}
                </div>
            )}
            <p className="text-xs text-muted-foreground">
                Note: Operators currently running a timer on another production step are automatically hidden from assignment dropdowns to prevent double-booking.
            </p>
            <span className="sr-only">Order {detail.job_order_no || detail.jo_id}</span>
        </div>
    );
}
