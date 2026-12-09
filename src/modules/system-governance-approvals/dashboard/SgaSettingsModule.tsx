"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import type { ColumnDef } from "@tanstack/react-table";
import {
    AlertCircle,
    AlertTriangle,
    ArrowLeft,
    History,
    RefreshCw,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { useTimeZone } from "@/providers/TimeZoneProvider";
import { SortableDataTable } from "@/modules/shared/kpi/components/SortableDataTable";
import type { KpiAuditLogRecord, KpiTargetVersionRecord } from "@/modules/shared/kpi/types";
import { useSgaDashboard } from "./hooks/useSgaDashboard";
import type { SgaMergedKpiRow } from "./types";
import { KpiConfigurationPanel } from "./components/KpiConfigurationPanel";
import { KpiDefinitionModal } from "./components/KpiDefinitionModal";
import { TargetVersionModal } from "./components/TargetVersionModal";

export default function SgaSettingsModule() {
    const { formatDateTime } = useTimeZone();
    const {
        payload,
        isLoading,
        isRefreshing,
        error,
        isSubmitting,
        refresh,
        saveKpiDefinition,
        createTargetDraft,
        submitBatchTargets,
    } = useSgaDashboard();

    const [editingKpiRow, setEditingKpiRow] = useState<SgaMergedKpiRow | null>(null);
    const [defModalOpen, setDefModalOpen] = useState(false);

    const [targetKpiRow, setTargetKpiRow] = useState<SgaMergedKpiRow | null>(null);
    const [inspectVersion, setInspectVersion] = useState<KpiTargetVersionRecord | null>(null);
    const [targetModalOpen, setTargetModalOpen] = useState(false);

    const [historyExpanded, setHistoryExpanded] = useState(false);

    const kpiByIdMap = useMemo(() => {
        const map = new Map<number, SgaMergedKpiRow>();
        if (!payload) return map;
        for (const m of payload.mergedKpis) {
            if (m.definition) map.set(m.definition.kpiId, m);
        }
        return map;
    }, [payload]);

    const versionColumns = useMemo<ColumnDef<KpiTargetVersionRecord, unknown>[]>(
        () => [
            {
                id: "kpiCode",
                accessorFn: (v) => kpiByIdMap.get(v.kpiId)?.definition?.kpiCode || `KPI-${v.kpiId}`,
                header: "KPI",
                cell: ({ row }) => {
                    const m = kpiByIdMap.get(row.original.kpiId);
                    return (
                        <div className="flex flex-col">
                            <span className="font-semibold">
                                {m?.definition?.kpiCode || `KPI-${row.original.kpiId}`}
                            </span>
                            <span className="text-[10px] text-muted-foreground">
                                {m?.displayName || "-"}
                            </span>
                        </div>
                    );
                },
            },
            {
                accessorKey: "versionNo",
                header: "Ver.",
                cell: ({ row }) => <span className="font-mono">v{row.original.versionNo}</span>,
            },
            {
                accessorKey: "status",
                header: "Status",
                cell: ({ row }) => {
                    const st = row.original.status;
                    const cls =
                        st === "APPROVED"
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : st === "FOR_APPROVAL"
                              ? "bg-sky-50 text-sky-700 border-sky-200"
                              : st === "REJECTED"
                                ? "bg-rose-50 text-rose-700 border-rose-200"
                                : "bg-slate-100 text-slate-600 border-slate-200";
                    return (
                        <Badge variant="outline" className={`text-[10px] font-semibold ${cls}`}>
                            {st}
                        </Badge>
                    );
                },
            },
            {
                accessorKey: "targetValue",
                header: "Target",
                cell: ({ row }) => (
                    <span className="font-semibold tabular-nums">
                        {row.original.targetValue ?? row.original.baselineValue ?? "-"}
                    </span>
                ),
            },
            {
                accessorKey: "warningThreshold",
                header: "Warning",
                cell: ({ row }) => (
                    <span className="tabular-nums">{row.original.warningThreshold ?? "-"}</span>
                ),
            },
            { accessorKey: "effectiveFrom", header: "Effective From" },
            {
                accessorKey: "derivedEffectiveTo",
                header: "Effective Until (Derived)",
                cell: ({ row }) => (
                    <span className="tabular-nums text-muted-foreground">
                        {row.original.status === "APPROVED"
                            ? row.original.derivedEffectiveTo || "Current / Open"
                            : "-"}
                    </span>
                ),
            },
            {
                accessorKey: "approvedAt",
                header: "Activated At",
                cell: ({ row }) => (
                    <span className="tabular-nums">{formatDateTime(row.original.approvedAt)}</span>
                ),
            },
            {
                id: "actions",
                header: "Details",
                enableSorting: false,
                cell: ({ row }) => {
                    const v = row.original;
                    const m = kpiByIdMap.get(v.kpiId);
                    if (!m) return null;
                    return (
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-[11px]"
                            onClick={() => {
                                setTargetKpiRow(m);
                                setInspectVersion(v);
                                setTargetModalOpen(true);
                            }}
                        >
                            View
                        </Button>
                    );
                },
            },
        ],
        [kpiByIdMap, formatDateTime]
    );

    const auditColumns = useMemo<ColumnDef<KpiAuditLogRecord, unknown>[]>(
        () => [
            {
                accessorKey: "performedAt",
                header: "Timestamp",
                cell: ({ row }) => (
                    <span className="tabular-nums">{formatDateTime(row.original.performedAt)}</span>
                ),
            },
            { accessorKey: "kpiCode", header: "KPI", cell: ({ row }) => row.original.kpiCode || "-" },
            {
                accessorKey: "action",
                header: "Action",
                cell: ({ row }) => (
                    <Badge variant="outline" className="text-[10px] font-mono">
                        {row.original.action}
                    </Badge>
                ),
            },
            {
                accessorKey: "performedByName",
                header: "Performed By",
                cell: ({ row }) => row.original.performedByName || "-",
            },
            {
                accessorKey: "remarks",
                header: "Remarks",
                cell: ({ row }) => (
                    <span className="max-w-md whitespace-normal block leading-snug">
                        {row.original.remarks || "-"}
                    </span>
                ),
            },
        ],
        [formatDateTime]
    );

    return (
        <div className="space-y-5 pb-10">
            {/* Header */}
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Dashboard configuration
                    </p>
                    <h1 className="text-2xl font-bold tracking-tight">
                        KPI Settings
                    </h1>
                    <p className="text-xs text-muted-foreground mt-0.5">
                        Review Manufacturing & R&D targets, thresholds, SLAs, and effective-dated configuration versions
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <Button asChild variant="outline" size="sm" className="h-9 gap-1.5 text-xs">
                        <Link href="/sga/dashboard">
                            <ArrowLeft className="h-3.5 w-3.5" />
                            Back to dashboard
                        </Link>
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={refresh}
                        disabled={isRefreshing}
                        className="h-9 gap-1.5 text-xs"
                    >
                        <RefreshCw className={cn("h-3.5 w-3.5", isRefreshing && "animate-spin")} />
                        Refresh
                    </Button>
                </div>
            </div>

            {error && (
                <div className="flex items-center justify-between rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs text-destructive">
                    <div className="flex items-center gap-2">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        <span>{error}</span>
                    </div>
                    <Button variant="outline" size="sm" onClick={refresh} className="h-7 text-xs">
                        Retry
                    </Button>
                </div>
            )}

            {payload?.configError && (
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                    <div>
                        <p className="font-semibold">KPI Governance Tables Not Detected Yet</p>
                        <p className="mt-0.5">
                            {payload.configError} Run the provided DDL migration for{" "}
                            <code className="font-mono">mm_kpi_definitions</code>,{" "}
                            <code className="font-mono">mm_kpi_target_versions</code>, and{" "}
                            <code className="font-mono">mm_kpi_audit_logs</code> in MySQL/Directus to enable target editing.
                        </p>
                    </div>
                </div>
            )}

            {isLoading && !payload ? (
                <div className="space-y-4">
                    <Skeleton className="h-56 rounded-xl" />
                    <Skeleton className="h-40 rounded-xl" />
                    <Skeleton className="h-96 rounded-xl" />
                </div>
            ) : payload ? (
                <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                    className="space-y-5"
                >
                    <KpiConfigurationPanel
                        mergedKpis={payload.mergedKpis}
                        allVersions={payload.allVersions}
                        configError={payload.configError}
                        isSubmitting={isSubmitting}
                        onEditDefinition={(row) => {
                            setEditingKpiRow(row);
                            setDefModalOpen(true);
                        }}
                        onSaveVersion={submitBatchTargets}
                    />

                    {/* Card 4: On-Demand Version History & Audit Trail */}
                    <Card className="shadow-xs">
                        <CardHeader className="pb-3">
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                <div>
                                    <div className="flex items-center gap-2">
                                        <History className="h-4 w-4 text-primary" />
                                        <CardTitle className="text-base font-bold">
                                            Version history
                                        </CardTitle>
                                        <Badge variant="secondary" className="text-[10px] font-semibold">
                                            {payload.allVersions.length} versions • {payload.auditLogs.length} audit events
                                        </Badge>
                                    </div>
                                    <CardDescription className="text-xs mt-0.5">
                                        Audit trail of saved and superseded configurations.
                                    </CardDescription>
                                </div>

                                <Button
                                    type="button"
                                    variant={historyExpanded ? "outline" : "default"}
                                    size="sm"
                                    onClick={() => setHistoryExpanded((prev) => !prev)}
                                    className="h-8 text-xs shrink-0"
                                >
                                    {historyExpanded ? "Hide history" : "Load history"}
                                </Button>
                            </div>
                        </CardHeader>

                        <CardContent className="pt-0">
                            {!historyExpanded ? (
                                <div className="rounded-lg border border-dashed bg-muted/20 px-4 py-6 text-center text-xs text-muted-foreground">
                                    <p className="font-medium text-foreground">Version history is ready</p>
                                    <p className="mt-0.5">
                                        Click &ldquo;Load history&rdquo; above to inspect prior target versions and the full audit trail.
                                    </p>
                                </div>
                            ) : (
                                <div className="space-y-6 pt-2">
                                    <div className="space-y-2">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                            Effective-Dated Target Versions
                                        </h3>
                                        <SortableDataTable
                                            columns={versionColumns}
                                            data={payload.allVersions}
                                            searchPlaceholder="Search KPI target versions..."
                                            emptyTitle="No target versions saved yet"
                                            emptyDescription="Edit any KPI target above and save a new version to populate history."
                                        />
                                    </div>

                                    <div className="space-y-2 pt-4 border-t">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                            Immutable Audit Trail
                                        </h3>
                                        <SortableDataTable
                                            columns={auditColumns}
                                            data={payload.auditLogs}
                                            searchPlaceholder="Search audit actions, KPIs, or users..."
                                            emptyTitle="No audit history recorded yet"
                                            emptyDescription="Configuration changes and target updates will be recorded here automatically."
                                        />
                                    </div>
                                </div>
                            )}
                        </CardContent>
                    </Card>
                </motion.div>
            ) : null}

            {/* Modals */}
            <KpiDefinitionModal
                open={defModalOpen}
                onOpenChange={setDefModalOpen}
                row={editingKpiRow}
                users={payload?.users ?? []}
                submitting={isSubmitting}
                onSave={saveKpiDefinition}
            />

            <TargetVersionModal
                open={targetModalOpen}
                onOpenChange={setTargetModalOpen}
                row={targetKpiRow}
                inspectVersion={inspectVersion}
                submitting={isSubmitting}
                onCreateDraft={createTargetDraft}
            />
        </div>
    );
}
