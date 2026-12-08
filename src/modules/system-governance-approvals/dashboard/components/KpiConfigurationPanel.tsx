"use client";

import React, { useMemo, useState } from "react";
import {
    AlertCircle,
    AlertTriangle,
    CalendarClock,
    CheckCircle2,
    ChevronDown,
    ChevronUp,
    RotateCcw,
    Save,
    Search,
    Settings2,
    SlidersHorizontal,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatInZone, nowUtcSql } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import { useTimeZone } from "@/providers/TimeZoneProvider";
import { KpiNumericInput } from "@/modules/shared/kpi/components/KpiNumericInput";
import type { KpiParametersJson, KpiTargetVersionRecord } from "@/modules/shared/kpi/types";
import type { SgaMergedKpiRow } from "../types";

export interface BatchSubmitItemPayload {
    calculationKey: string;
    targetValue: number | null;
    warningThreshold: number | null;
    criticalThreshold: number | null;
    baselineValue: number | null;
    slaHours: number | null;
    parametersJson: KpiParametersJson | null;
}

export interface BatchSubmitPayload {
    effectiveFrom: string;
    changeReason: string;
    backdateJustification: string | null;
    items: BatchSubmitItemPayload[];
}

interface KpiConfigurationPanelProps {
    mergedKpis: SgaMergedKpiRow[];
    allVersions: KpiTargetVersionRecord[];
    configError: string | null;
    isSubmitting: boolean;
    onEditDefinition: (row: SgaMergedKpiRow) => void;
    onSaveVersion: (payload: BatchSubmitPayload) => Promise<boolean>;
}

interface KpiFieldDraft {
    targetValue: number | null;
    warningThreshold: number | null;
    baselineValue: number | null;
    slaHours: number | null;
    stockAdjSla: number | null;
    lotTransferSla: number | null;
    piSla: number | null;
    minRecurrence: number | null;
}

const DEPARTMENT_ORDER = [
    "Production",
    "Engineering & Maintenance",
    "Manufacturing Admin",
    "Warehouse & Fulfillment",
    "QA & R&D",
    "QC & R&D",
];

function extractInitialDraft(row: SgaMergedKpiRow): KpiFieldDraft {
    const v = row.activeApprovedVersion;
    return {
        targetValue: v?.targetValue ?? null,
        warningThreshold: v?.warningThreshold ?? null,
        baselineValue: v?.baselineValue ?? null,
        slaHours: v?.slaHours ?? null,
        stockAdjSla: v?.parametersJson?.stock_adjustment_sla_hours ?? null,
        lotTransferSla: v?.parametersJson?.lot_transfer_sla_hours ?? null,
        piSla: v?.parametersJson?.physical_inventory_sla_hours ?? null,
        minRecurrence: v?.parametersJson?.min_recurrence_count ?? null,
    };
}

function numsEqual(a: number | null, b: number | null): boolean {
    if (a === null && b === null) return true;
    if (a === null || b === null) return false;
    return Math.abs(a - b) < 1e-9;
}

function isDraftModified(draft: KpiFieldDraft, baseline: KpiFieldDraft): boolean {
    return (
        !numsEqual(draft.targetValue, baseline.targetValue) ||
        !numsEqual(draft.warningThreshold, baseline.warningThreshold) ||
        !numsEqual(draft.baselineValue, baseline.baselineValue) ||
        !numsEqual(draft.slaHours, baseline.slaHours) ||
        !numsEqual(draft.stockAdjSla, baseline.stockAdjSla) ||
        !numsEqual(draft.lotTransferSla, baseline.lotTransferSla) ||
        !numsEqual(draft.piSla, baseline.piSla) ||
        !numsEqual(draft.minRecurrence, baseline.minRecurrence)
    );
}

function validateKpiDraft(row: SgaMergedKpiRow, draft: KpiFieldDraft): string | null {
    const reg = row.registry;
    const refTarget =
        reg.targetType === "COMPLIANCE_100"
            ? (draft.targetValue ?? 100)
            : (draft.targetValue ?? draft.baselineValue);

    if (refTarget === null) {
        return "Enter a Target value (or Baseline for trend KPIs).";
    }
    if (draft.warningThreshold !== null) {
        if (reg.direction === "HIGHER_IS_BETTER" && draft.warningThreshold > refTarget) {
            return "Warning threshold cannot exceed Target.";
        }
        if (reg.direction === "LOWER_IS_BETTER" && draft.warningThreshold < refTarget) {
            return "Warning threshold cannot be below Target.";
        }
    }
    if (reg.requiresSlaHours && (draft.slaHours === null || draft.slaHours <= 0)) {
        return "Positive SLA Hours is required.";
    }
    if (reg.requiresRecurrenceRule) {
        if (
            draft.minRecurrence === null ||
            !Number.isInteger(draft.minRecurrence) ||
            draft.minRecurrence < 2
        ) {
            return "Min Recurrence must be an integer >= 2.";
        }
    }
    if (reg.requiresPerDocSla) {
        const hasAnyPos =
            (draft.stockAdjSla !== null && draft.stockAdjSla > 0) ||
            (draft.lotTransferSla !== null && draft.lotTransferSla > 0) ||
            (draft.piSla !== null && draft.piSla > 0);
        if (!hasAnyPos) {
            return "Enter at least one positive per-document SLA (hrs).";
        }
    }
    return null;
}

function buildParametersJson(row: SgaMergedKpiRow, draft: KpiFieldDraft): KpiParametersJson | null {
    if (row.registry.requiresPerDocSla) {
        return {
            stock_adjustment_sla_hours: draft.stockAdjSla,
            lot_transfer_sla_hours: draft.lotTransferSla,
            physical_inventory_sla_hours: draft.piSla,
        };
    }
    if (row.registry.requiresRecurrenceRule) {
        return {
            min_recurrence_count: draft.minRecurrence,
        };
    }
    return null;
}

function formatDirectionSymbol(direction: string): string {
    return direction === "LOWER_IS_BETTER" ? "<=" : ">=";
}

function formatActiveTargetSummary(row: SgaMergedKpiRow): string {
    const v = row.activeApprovedVersion;
    if (!v) return "Not Set";
    const val = v.targetValue ?? v.baselineValue;
    if (val === null) return "Not Set";
    const sym = formatDirectionSymbol(row.registry.direction);
    const unit = row.registry.unit === "%" ? "%" : ` ${row.registry.unit}`;
    return `${sym} ${val}${unit}`;
}

function groupByDepartment(rows: SgaMergedKpiRow[]): Array<{ department: string; rows: SgaMergedKpiRow[] }> {
    const map = new Map<string, SgaMergedKpiRow[]>();
    for (const row of rows) {
        const dept = row.registry.departmentGroup;
        const list = map.get(dept);
        if (list) list.push(row);
        else map.set(dept, [row]);
    }
    const keys = Array.from(map.keys()).sort((a, b) => {
        const ia = DEPARTMENT_ORDER.indexOf(a);
        const ib = DEPARTMENT_ORDER.indexOf(b);
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return a.localeCompare(b);
    });
    return keys.map((department) => ({
        department,
        rows: map.get(department) ?? [],
    }));
}

export function KpiConfigurationPanel({
    mergedKpis,
    allVersions,
    configError,
    isSubmitting,
    onEditDefinition,
    onSaveVersion,
}: KpiConfigurationPanelProps) {
    const { timeZone } = useTimeZone();
    const [dashboardFilter, setDashboardFilter] = useState<"all" | "MANUFACTURING" | "RND">("all");
    const [searchQuery, setSearchQuery] = useState("");
    const [snapshotExpanded, setSnapshotExpanded] = useState(true);
    const [resetTick, setResetTick] = useState(0);

    const todayYmd = useMemo(() => {
        const formatted = formatInZone(new Date(), timeZone);
        return formatted !== "-" ? formatted.slice(0, 10) : nowUtcSql().slice(0, 10);
    }, [timeZone]);

    // Stable key that remounts the inner batch editor cleanly whenever active approved versions refresh or user resets
    const formSyncKey = useMemo(() => {
        const sig = mergedKpis
            .map((m) => `${m.registry.calculationKey}:${m.activeApprovedVersion?.versionId ?? 0}`)
            .join("|");
        return `${sig}#${resetTick}`;
    }, [mergedKpis, resetTick]);

    const { counts, latestEffectiveFrom, kpiCodeById } = useMemo(() => {
        let mfg = 0;
        let rnd = 0;
        let configured = 0;
        let latestEff: string | null = null;
        const codeMap = new Map<number, string>();

        for (const m of mergedKpis) {
            if (m.registry.dashboardType === "MANUFACTURING") mfg += 1;
            else rnd += 1;
            if (m.definition) {
                codeMap.set(m.definition.kpiId, m.definition.kpiCode || m.registry.defaultCode);
            }
            if (m.activeApprovedVersion) {
                configured += 1;
                if (!latestEff || m.activeApprovedVersion.effectiveFrom > latestEff) {
                    latestEff = m.activeApprovedVersion.effectiveFrom;
                }
            }
        }
        return {
            counts: { total: mergedKpis.length, mfg, rnd, configured },
            latestEffectiveFrom: latestEff,
            kpiCodeById: codeMap,
        };
    }, [mergedKpis]);

    // Effective timeline checkpoints grouped by effectiveFrom date (approved versions only)
    const timelineCheckpoints = useMemo(() => {
        const approved = allVersions.filter((v) => v.status === "APPROVED");
        const byDate = new Map<
            string,
            { effectiveFrom: string; codes: string[]; maxVersion: number; reasons: Set<string> }
        >();

        for (const v of approved) {
            const code = kpiCodeById.get(v.kpiId) || `KPI-${v.kpiId}`;
            const existing = byDate.get(v.effectiveFrom);
            if (existing) {
                if (!existing.codes.includes(code)) existing.codes.push(code);
                if (v.versionNo > existing.maxVersion) existing.maxVersion = v.versionNo;
                if (v.changeReason?.trim()) existing.reasons.add(v.changeReason.trim());
            } else {
                byDate.set(v.effectiveFrom, {
                    effectiveFrom: v.effectiveFrom,
                    codes: [code],
                    maxVersion: v.versionNo,
                    reasons: new Set(v.changeReason?.trim() ? [v.changeReason.trim()] : []),
                });
            }
        }

        const sorted = Array.from(byDate.values()).sort((a, b) =>
            b.effectiveFrom.localeCompare(a.effectiveFrom)
        );
        const currentDate =
            sorted.find((c) => c.effectiveFrom <= todayYmd)?.effectiveFrom ??
            sorted[0]?.effectiveFrom ??
            null;

        return sorted.map((c) => ({
            effectiveFrom: c.effectiveFrom,
            codes: c.codes,
            maxVersion: c.maxVersion,
            reasonSummary: Array.from(c.reasons)[0] || "Effective KPI target baseline",
            isCurrent: c.effectiveFrom === currentDate,
            isScheduled: c.effectiveFrom > todayYmd,
        }));
    }, [allVersions, kpiCodeById, todayYmd]);

    const visibleKpis = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return mergedKpis.filter((m) => {
            if (dashboardFilter !== "all" && m.registry.dashboardType !== dashboardFilter) {
                return false;
            }
            if (!q) return true;
            const code = (m.definition?.kpiCode || m.registry.defaultCode).toLowerCase();
            return (
                code.includes(q) ||
                m.displayName.toLowerCase().includes(q) ||
                m.registry.departmentGroup.toLowerCase().includes(q) ||
                m.registry.calculationKey.toLowerCase().includes(q)
            );
        });
    }, [mergedKpis, dashboardFilter, searchQuery]);

    const visibleGroups = useMemo(() => groupByDepartment(visibleKpis), [visibleKpis]);

    return (
        <div className="space-y-5">
            {/* Card 1: Current Configuration */}
            <Card className="shadow-xs">
                <CardHeader className="pb-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                            <div className="flex items-center gap-2 flex-wrap">
                                <CardTitle className="text-base font-bold">
                                    Current configuration
                                </CardTitle>
                                <Badge variant="secondary" className="text-[10px] font-semibold">
                                    {counts.configured} / {counts.total} Active
                                </Badge>
                            </div>
                            <CardDescription className="text-xs mt-0.5">
                                Active KPI targets used to evaluate Manufacturing & R&D dashboards. Click the gear icon on any KPI to edit its owner, steward, or official name.
                            </CardDescription>
                        </div>

                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setSnapshotExpanded((prev) => !prev)}
                            className="h-8 gap-1 text-xs text-muted-foreground"
                        >
                            {snapshotExpanded ? (
                                <>
                                    Hide Targets <ChevronUp className="h-3.5 w-3.5" />
                                </>
                            ) : (
                                <>
                                    Show Targets <ChevronDown className="h-3.5 w-3.5" />
                                </>
                            )}
                        </Button>
                    </div>

                    {/* Key Summary Strip */}
                    <div className="mt-3 grid gap-2.5 sm:grid-cols-4">
                        <div className="rounded-lg border bg-muted/25 px-3 py-2">
                            <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                                Latest Effective From
                            </span>
                            <span className="text-sm font-bold tabular-nums">
                                {latestEffectiveFrom || "-"}
                            </span>
                        </div>
                        <div className="rounded-lg border bg-muted/25 px-3 py-2">
                            <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                                Configured KPIs
                            </span>
                            <span className="text-sm font-bold tabular-nums">
                                {counts.configured} / {counts.total}
                            </span>
                        </div>
                        <div className="rounded-lg border bg-muted/25 px-3 py-2">
                            <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                                Manufacturing KPIs
                            </span>
                            <span className="text-sm font-bold tabular-nums">{counts.mfg}</span>
                        </div>
                        <div className="rounded-lg border bg-muted/25 px-3 py-2">
                            <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                                R&D KPIs
                            </span>
                            <span className="text-sm font-bold tabular-nums">{counts.rnd}</span>
                        </div>
                    </div>

                    {/* Filter & Search Toolbar */}
                    <div className="mt-3 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex flex-wrap items-center gap-1.5">
                            {(
                                [
                                    { key: "all", label: `All KPIs (${counts.total})` },
                                    { key: "MANUFACTURING", label: `Manufacturing (${counts.mfg})` },
                                    { key: "RND", label: `R&D (${counts.rnd})` },
                                ] as const
                            ).map((opt) => (
                                <Button
                                    key={opt.key}
                                    type="button"
                                    size="sm"
                                    variant={dashboardFilter === opt.key ? "default" : "outline"}
                                    onClick={() => setDashboardFilter(opt.key)}
                                    className="h-8 text-xs"
                                >
                                    {opt.label}
                                </Button>
                            ))}
                        </div>

                        <div className="relative w-full sm:w-72">
                            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                            <Input
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Filter KPI code, name, or department..."
                                className="h-8 pl-8 text-xs"
                            />
                        </div>
                    </div>
                </CardHeader>

                {snapshotExpanded && (
                    <CardContent className="space-y-4 pt-1">
                        {visibleGroups.length === 0 ? (
                            <p className="py-6 text-center text-xs text-muted-foreground">
                                No KPIs match your current filter.
                            </p>
                        ) : (
                            visibleGroups.map((group) => (
                                <div key={group.department} className="space-y-2">
                                    <div className="flex items-center gap-2">
                                        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                                            {group.department}
                                        </span>
                                        <div className="h-px flex-1 bg-border/60" />
                                    </div>
                                    <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                                        {group.rows.map((row) => {
                                            const code = row.definition?.kpiCode || row.registry.defaultCode;
                                            const v = row.activeApprovedVersion;
                                            return (
                                                <div
                                                    key={row.registry.calculationKey}
                                                    className="flex items-center justify-between gap-2 rounded-lg border bg-muted/20 px-3 py-2 text-xs"
                                                >
                                                    <div className="min-w-0 flex-1">
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="font-mono text-[11px] font-bold text-foreground">
                                                                {code}
                                                            </span>
                                                            {v ? (
                                                                <Badge
                                                                    variant="outline"
                                                                    className="h-4 px-1 text-[9px] font-mono"
                                                                >
                                                                    v{v.versionNo}
                                                                </Badge>
                                                            ) : (
                                                                <Badge
                                                                    variant="outline"
                                                                    className="h-4 px-1 text-[9px] text-amber-700 border-amber-300 bg-amber-50"
                                                                >
                                                                    Not Set
                                                                </Badge>
                                                            )}
                                                        </div>
                                                        <p className="truncate text-[11px] text-muted-foreground mt-0.5">
                                                            {row.displayName}
                                                        </p>
                                                    </div>

                                                    <div className="flex items-center gap-2 shrink-0">
                                                        <div className="text-right">
                                                            <span className="block font-semibold tabular-nums text-foreground">
                                                                {formatActiveTargetSummary(row)}
                                                            </span>
                                                            <span className="block text-[10px] text-muted-foreground">
                                                                {v?.warningThreshold !== null && v?.warningThreshold !== undefined
                                                                    ? `Warn: ${v.warningThreshold}`
                                                                    : row.definition?.ownerName || "Unassigned"}
                                                            </span>
                                                        </div>
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="icon"
                                                            title="Edit KPI Ownership & Display Name"
                                                            disabled={Boolean(configError)}
                                                            onClick={() => onEditDefinition(row)}
                                                            className="h-7 w-7 text-muted-foreground hover:text-foreground"
                                                        >
                                                            <Settings2 className="h-3.5 w-3.5" />
                                                        </Button>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            ))
                        )}
                    </CardContent>
                )}
            </Card>

            {/* Card 2: Effective Timeline */}
            <Card className="shadow-xs">
                <CardHeader className="pb-3">
                    <div className="flex items-center gap-2">
                        <CalendarClock className="h-4 w-4 text-primary" />
                        <CardTitle className="text-base font-bold">Effective timeline</CardTitle>
                    </div>
                    <CardDescription className="text-xs">
                        Targets are resolved using the reporting period&apos;s end date. A report spanning multiple versions evaluates each period against the version active on that period&apos;s end date.
                    </CardDescription>
                </CardHeader>
                <CardContent className="pt-0">
                    {timelineCheckpoints.length === 0 ? (
                        <p className="py-4 text-xs text-muted-foreground">
                            No effective-dated target versions saved yet. Use the form below to create your first settings version.
                        </p>
                    ) : (
                        <div className="space-y-2.5">
                            {timelineCheckpoints.slice(0, 6).map((cp) => (
                                <div
                                    key={cp.effectiveFrom}
                                    className={cn(
                                        "flex flex-col gap-1.5 rounded-lg border px-3.5 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between",
                                        cp.isCurrent
                                            ? "border-emerald-200 bg-emerald-50/50 dark:border-emerald-900/50 dark:bg-emerald-950/20"
                                            : "bg-muted/20"
                                    )}
                                >
                                    <div className="flex items-start gap-2.5 min-w-0">
                                        <CheckCircle2
                                            className={cn(
                                                "h-4 w-4 shrink-0 mt-0.5",
                                                cp.isCurrent
                                                    ? "text-emerald-600"
                                                    : "text-muted-foreground"
                                            )}
                                        />
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <span className="font-semibold tabular-nums">
                                                    Effective {cp.effectiveFrom}
                                                </span>
                                                {cp.isCurrent && (
                                                    <Badge className="h-4 px-1.5 text-[10px] bg-emerald-600 hover:bg-emerald-600">
                                                        Current
                                                    </Badge>
                                                )}
                                                {cp.isScheduled && (
                                                    <Badge
                                                        variant="outline"
                                                        className="h-4 px-1.5 text-[10px] text-sky-700 border-sky-300 bg-sky-50"
                                                    >
                                                        Scheduled
                                                    </Badge>
                                                )}
                                                <span className="text-[11px] text-muted-foreground">
                                                    {cp.codes.length} KPI{cp.codes.length === 1 ? "" : "s"} updated
                                                </span>
                                            </div>
                                            <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                                                {cp.reasonSummary}
                                            </p>
                                        </div>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-1 pl-6 sm:pl-0 shrink-0">
                                        {cp.codes.slice(0, 4).map((code) => (
                                            <Badge
                                                key={code}
                                                variant="outline"
                                                className="h-5 px-1.5 text-[10px] font-mono bg-background"
                                            >
                                                {code}
                                            </Badge>
                                        ))}
                                        {cp.codes.length > 4 && (
                                            <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
                                                +{cp.codes.length - 4} more
                                            </Badge>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </CardContent>
            </Card>

            {/* Card 3: Create a Settings Version */}
            <BatchVersionForm
                key={formSyncKey}
                allKpis={mergedKpis}
                visibleGroups={visibleGroups}
                todayYmd={todayYmd}
                timeZone={timeZone}
                configError={configError}
                isSubmitting={isSubmitting}
                onResetAll={() => setResetTick((t) => t + 1)}
                onSaveVersion={onSaveVersion}
            />
        </div>
    );
}

interface BatchVersionFormProps {
    allKpis: SgaMergedKpiRow[];
    visibleGroups: Array<{ department: string; rows: SgaMergedKpiRow[] }>;
    todayYmd: string;
    timeZone: string | null;
    configError: string | null;
    isSubmitting: boolean;
    onResetAll: () => void;
    onSaveVersion: (payload: BatchSubmitPayload) => Promise<boolean>;
}

function BatchVersionForm({
    allKpis,
    visibleGroups,
    todayYmd,
    timeZone,
    configError,
    isSubmitting,
    onResetAll,
    onSaveVersion,
}: BatchVersionFormProps) {
    const baselineMap = useMemo(() => {
        const map: Record<string, KpiFieldDraft> = {};
        for (const row of allKpis) {
            map[row.registry.calculationKey] = extractInitialDraft(row);
        }
        return map;
    }, [allKpis]);

    const [drafts, setDrafts] = useState<Record<string, KpiFieldDraft>>(() => {
        const initial: Record<string, KpiFieldDraft> = {};
        for (const row of allKpis) {
            initial[row.registry.calculationKey] = extractInitialDraft(row);
        }
        return initial;
    });

    const [effectiveFrom, setEffectiveFrom] = useState<string>(todayYmd);
    const [changeReason, setChangeReason] = useState<string>("");
    const [backdateJustification, setBackdateJustification] = useState<string>("");

    const isBackdated = effectiveFrom.trim() !== "" && effectiveFrom < todayYmd;

    const { modifiedKeys, invalidByKey, modifiedItems } = useMemo(() => {
        const modSet = new Set<string>();
        const invMap = new Map<string, string>();
        const items: BatchSubmitItemPayload[] = [];

        for (const row of allKpis) {
            const key = row.registry.calculationKey;
            const draft = drafts[key];
            const base = baselineMap[key];
            if (!draft || !base) continue;
            if (!isDraftModified(draft, base)) continue;

            modSet.add(key);
            const err = validateKpiDraft(row, draft);
            if (err) {
                invMap.set(key, err);
            } else {
                items.push({
                    calculationKey: key,
                    targetValue: draft.targetValue,
                    warningThreshold: draft.warningThreshold,
                    criticalThreshold: null,
                    baselineValue: draft.baselineValue,
                    slaHours: draft.slaHours,
                    parametersJson: buildParametersJson(row, draft),
                });
            }
        }

        return { modifiedKeys: modSet, invalidByKey: invMap, modifiedItems: items };
    }, [allKpis, drafts, baselineMap]);

    const updateField = <K extends keyof KpiFieldDraft>(
        calcKey: string,
        field: K,
        value: KpiFieldDraft[K]
    ) => {
        setDrafts((prev) => ({
            ...prev,
            [calcKey]: {
                ...prev[calcKey],
                [field]: value,
            },
        }));
    };

    const revertSingleKpi = (calcKey: string) => {
        const base = baselineMap[calcKey];
        if (!base) return;
        setDrafts((prev) => ({
            ...prev,
            [calcKey]: { ...base },
        }));
    };

    const canSubmit =
        !configError &&
        !isSubmitting &&
        modifiedKeys.size > 0 &&
        invalidByKey.size === 0 &&
        Boolean(effectiveFrom.trim()) &&
        changeReason.trim().length >= 3;

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!canSubmit) return;
        const ok = await onSaveVersion({
            effectiveFrom: effectiveFrom.trim(),
            changeReason: changeReason.trim(),
            backdateJustification: isBackdated ? backdateJustification.trim() || null : null,
            items: modifiedItems,
        });
        if (ok) {
            setChangeReason("");
            setBackdateJustification("");
        }
    };

    const tzLabel = timeZone || "Asia/Manila";

    return (
        <form onSubmit={handleSubmit}>
            <Card className="shadow-xs">
                <CardHeader className="border-b pb-4">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                        <div>
                            <div className="flex items-center gap-2 flex-wrap">
                                <SlidersHorizontal className="h-4 w-4 text-primary" />
                                <CardTitle className="text-base font-bold">
                                    Create a settings version
                                </CardTitle>
                                {modifiedKeys.size > 0 && (
                                    <Badge className="text-[11px] font-semibold">
                                        {modifiedKeys.size} modified
                                    </Badge>
                                )}
                                {invalidByKey.size > 0 && (
                                    <Badge variant="destructive" className="text-[11px] font-semibold">
                                        {invalidByKey.size} invalid
                                    </Badge>
                                )}
                            </div>
                            <CardDescription className="text-xs mt-1">
                                Prefilled from the current version. Saving creates and activates a new version only for KPIs you edit — it never overwrites history.
                            </CardDescription>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={modifiedKeys.size === 0 || isSubmitting}
                                onClick={onResetAll}
                                className="h-9 gap-1.5 text-xs"
                            >
                                <RotateCcw className="h-3.5 w-3.5" />
                                Reset Changes
                            </Button>
                            <Button
                                type="submit"
                                size="sm"
                                disabled={!canSubmit}
                                className="h-9 gap-1.5 text-xs"
                            >
                                <Save className="h-3.5 w-3.5" />
                                {isSubmitting
                                    ? "Saving..."
                                    : `Save new version${modifiedKeys.size > 0 ? ` (${modifiedKeys.size})` : ""}`}
                            </Button>
                        </div>
                    </div>

                    {/* Shared Version Metadata Row */}
                    <div className="mt-4 grid gap-3 md:grid-cols-12">
                        <div className="space-y-1 md:col-span-3">
                            <Label htmlFor="batch-effective-from" className="text-xs">
                                Effective from ({tzLabel}) *
                            </Label>
                            <Input
                                id="batch-effective-from"
                                type="date"
                                value={effectiveFrom}
                                disabled={Boolean(configError) || isSubmitting}
                                onChange={(e) => setEffectiveFrom(e.target.value)}
                                className="h-9 text-xs tabular-nums"
                            />
                        </div>

                        <div className="space-y-1 md:col-span-9">
                            <Label htmlFor="batch-change-reason" className="text-xs">
                                Change Reason (applies to all modified KPIs) *
                            </Label>
                            <Input
                                id="batch-change-reason"
                                value={changeReason}
                                disabled={Boolean(configError) || isSubmitting}
                                onChange={(e) => setChangeReason(e.target.value)}
                                placeholder="e.g. Q4 2026 production, maintenance, and QC target update"
                                className="h-9 text-xs"
                            />
                        </div>
                    </div>

                    {/* Non-blocking Backdated Effective Date Warning */}
                    {isBackdated && (
                        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50/70 p-3 space-y-2 dark:border-amber-900/50 dark:bg-amber-950/30">
                            <div className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300">
                                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                                <span>
                                    <strong>Backdated Effective Date ({effectiveFrom}):</strong>{" "}
                                    This date is earlier than today ({todayYmd}) and will affect how past periods evaluate. You may add an optional audit note below.
                                </span>
                            </div>
                            <Textarea
                                value={backdateJustification}
                                disabled={isSubmitting}
                                onChange={(e) => setBackdateJustification(e.target.value)}
                                placeholder="Optional note for backdated target version (audit reference)..."
                                className="min-h-[56px] text-xs bg-background"
                            />
                        </div>
                    )}
                </CardHeader>

                <CardContent className="space-y-6 pt-5">
                    {visibleGroups.length === 0 ? (
                        <div className="py-10 text-center text-xs text-muted-foreground">
                            No KPIs match your current filter.
                        </div>
                    ) : (
                        visibleGroups.map((group) => (
                            <div key={group.department} className="space-y-3">
                                <div className="flex items-center justify-between gap-2">
                                    <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">
                                        {group.department}
                                    </h3>
                                    <span className="text-[11px] text-muted-foreground">
                                        {group.rows.length} KPI{group.rows.length === 1 ? "" : "s"}
                                    </span>
                                </div>

                                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                                    {group.rows.map((row) => {
                                        const calcKey = row.registry.calculationKey;
                                        const draft = drafts[calcKey] ?? extractInitialDraft(row);
                                        const modified = modifiedKeys.has(calcKey);
                                        const validationErr = invalidByKey.get(calcKey) ?? null;
                                        const code = row.definition?.kpiCode || row.registry.defaultCode;
                                        const showBaseline =
                                            row.registry.targetType === "BASELINE" ||
                                            row.registry.targetType === "IMPROVE" ||
                                            row.registry.targetType === "DECREASE";

                                        return (
                                            <div
                                                key={calcKey}
                                                className={cn(
                                                    "rounded-xl border p-3.5 space-y-3 transition-colors",
                                                    validationErr
                                                        ? "border-destructive/60 bg-destructive/[0.03]"
                                                        : modified
                                                          ? "border-primary/50 bg-primary/[0.03] ring-1 ring-primary/15"
                                                          : "border-border bg-card"
                                                )}
                                            >
                                                {/* KPI Header */}
                                                <div className="flex items-start justify-between gap-2">
                                                    <div className="min-w-0">
                                                        <div className="flex items-center gap-1.5 flex-wrap">
                                                            <span className="font-mono text-xs font-bold text-foreground">
                                                                {code}
                                                            </span>
                                                            <Badge
                                                                variant="outline"
                                                                className="h-4 px-1.5 text-[9px] font-medium"
                                                            >
                                                                {formatDirectionSymbol(row.registry.direction)}{" "}
                                                                {row.registry.unit}
                                                            </Badge>
                                                            {modified && (
                                                                <Badge className="h-4 px-1.5 text-[9px]">
                                                                    Modified
                                                                </Badge>
                                                            )}
                                                        </div>
                                                        <p
                                                            className="text-xs font-medium text-muted-foreground mt-0.5 truncate"
                                                            title={row.displayName}
                                                        >
                                                            {row.displayName}
                                                        </p>
                                                    </div>

                                                    {modified && (
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="sm"
                                                            title="Revert this KPI to active version"
                                                            onClick={() => revertSingleKpi(calcKey)}
                                                            className="h-6 px-1.5 text-[10px] text-muted-foreground hover:text-foreground shrink-0"
                                                        >
                                                            Undo
                                                        </Button>
                                                    )}
                                                </div>

                                                {/* Core Target & Warning Inputs */}
                                                <div
                                                    className={cn(
                                                        "grid gap-2.5",
                                                        showBaseline ? "grid-cols-3" : "grid-cols-2"
                                                    )}
                                                >
                                                    <div className="space-y-1">
                                                        <Label className="text-[11px] text-muted-foreground">
                                                            Target ({row.registry.unit})
                                                        </Label>
                                                        <KpiNumericInput
                                                            value={draft.targetValue}
                                                            disabled={Boolean(configError) || isSubmitting}
                                                            onChange={(val) =>
                                                                updateField(calcKey, "targetValue", val)
                                                            }
                                                            placeholder={
                                                                row.registry.targetType === "COMPLIANCE_100"
                                                                    ? "100"
                                                                    : "Target"
                                                            }
                                                            className="h-8 text-xs"
                                                        />
                                                    </div>

                                                    <div className="space-y-1">
                                                        <Label className="text-[11px] text-muted-foreground">
                                                            Warning ({row.registry.unit})
                                                        </Label>
                                                        <KpiNumericInput
                                                            value={draft.warningThreshold}
                                                            disabled={Boolean(configError) || isSubmitting}
                                                            onChange={(val) =>
                                                                updateField(calcKey, "warningThreshold", val)
                                                            }
                                                            placeholder="Optional"
                                                            className="h-8 text-xs"
                                                        />
                                                    </div>

                                                    {showBaseline && (
                                                        <div className="space-y-1">
                                                            <Label className="text-[11px] text-muted-foreground">
                                                                Baseline
                                                            </Label>
                                                            <KpiNumericInput
                                                                value={draft.baselineValue}
                                                                disabled={Boolean(configError) || isSubmitting}
                                                                onChange={(val) =>
                                                                    updateField(calcKey, "baselineValue", val)
                                                                }
                                                                placeholder="Baseline"
                                                                className="h-8 text-xs"
                                                            />
                                                        </div>
                                                    )}
                                                </div>

                                                {/* Special Native Parameters per KPI */}
                                                {row.registry.requiresSlaHours && (
                                                    <div className="space-y-1 pt-1 border-t border-dashed">
                                                        <Label className="text-[11px] text-muted-foreground">
                                                            {row.registry.calculationKey === "mfg_loading_readiness"
                                                                ? "Loading Readiness SLA (hours) *"
                                                                : "Batch Release SLA (hours) *"}
                                                        </Label>
                                                        <KpiNumericInput
                                                            value={draft.slaHours}
                                                            min={0.1}
                                                            disabled={Boolean(configError) || isSubmitting}
                                                            onChange={(val) =>
                                                                updateField(calcKey, "slaHours", val)
                                                            }
                                                            placeholder={
                                                                row.registry.calculationKey === "mfg_loading_readiness"
                                                                    ? "e.g. 4"
                                                                    : "e.g. 24"
                                                            }
                                                            className="h-8 text-xs"
                                                        />
                                                    </div>
                                                )}

                                                {row.registry.requiresPerDocSla && (
                                                    <div className="space-y-1.5 pt-1 border-t border-dashed">
                                                        <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground block">
                                                            Per-Document Posting SLAs (hrs)
                                                        </span>
                                                        <div className="grid grid-cols-3 gap-2">
                                                            <div className="space-y-1">
                                                                <Label className="text-[10px] text-muted-foreground">
                                                                    Stock Adj
                                                                </Label>
                                                                <KpiNumericInput
                                                                    value={draft.stockAdjSla}
                                                                    min={0.1}
                                                                    disabled={Boolean(configError) || isSubmitting}
                                                                    onChange={(val) =>
                                                                        updateField(calcKey, "stockAdjSla", val)
                                                                    }
                                                                    placeholder="hrs"
                                                                    className="h-8 text-xs"
                                                                />
                                                            </div>
                                                            <div className="space-y-1">
                                                                <Label className="text-[10px] text-muted-foreground">
                                                                    Lot Transfer
                                                                </Label>
                                                                <KpiNumericInput
                                                                    value={draft.lotTransferSla}
                                                                    min={0.1}
                                                                    disabled={Boolean(configError) || isSubmitting}
                                                                    onChange={(val) =>
                                                                        updateField(calcKey, "lotTransferSla", val)
                                                                    }
                                                                    placeholder="hrs"
                                                                    className="h-8 text-xs"
                                                                />
                                                            </div>
                                                            <div className="space-y-1">
                                                                <Label className="text-[10px] text-muted-foreground">
                                                                    Phys. Inv.
                                                                </Label>
                                                                <KpiNumericInput
                                                                    value={draft.piSla}
                                                                    min={0.1}
                                                                    disabled={Boolean(configError) || isSubmitting}
                                                                    onChange={(val) =>
                                                                        updateField(calcKey, "piSla", val)
                                                                    }
                                                                    placeholder="hrs"
                                                                    className="h-8 text-xs"
                                                                />
                                                            </div>
                                                        </div>
                                                    </div>
                                                )}

                                                {row.registry.requiresRecurrenceRule && (
                                                    <div className="space-y-1 pt-1 border-t border-dashed">
                                                        <Label className="text-[11px] text-muted-foreground">
                                                            Min Recurrence Count (integer &gt;= 2) *
                                                        </Label>
                                                        <KpiNumericInput
                                                            value={draft.minRecurrence}
                                                            min={2}
                                                            step="1"
                                                            disabled={Boolean(configError) || isSubmitting}
                                                            onChange={(val) =>
                                                                updateField(calcKey, "minRecurrence", val)
                                                            }
                                                            placeholder="e.g. 2"
                                                            className="h-8 text-xs"
                                                        />
                                                    </div>
                                                )}

                                                {validationErr && (
                                                    <div className="flex items-start gap-1.5 text-[11px] text-destructive">
                                                        <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                                                        <span>{validationErr}</span>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        ))
                    )}

                    {/* Bottom Action Footer */}
                    <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="text-xs text-muted-foreground">
                            {modifiedKeys.size === 0 ? (
                                <span>Edit any KPI target or threshold above to create a new version.</span>
                            ) : invalidByKey.size > 0 ? (
                                <span className="text-destructive font-medium">
                                    Fix {invalidByKey.size} highlighted validation issue
                                    {invalidByKey.size === 1 ? "" : "s"} before saving.
                                </span>
                            ) : changeReason.trim().length < 3 ? (
                                <span className="text-amber-700 dark:text-amber-400 font-medium">
                                    {modifiedKeys.size} KPI{modifiedKeys.size === 1 ? "" : "s"} modified — enter a Change Reason above to save.
                                </span>
                            ) : (
                                <span className="text-foreground font-medium">
                                    Ready to save and activate {modifiedKeys.size} KPI target version
                                    {modifiedKeys.size === 1 ? "" : "s"} effective {effectiveFrom}.
                                </span>
                            )}
                        </div>

                        <div className="flex items-center gap-2">
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={modifiedKeys.size === 0 || isSubmitting}
                                onClick={onResetAll}
                                className="h-9 gap-1.5 text-xs"
                            >
                                <RotateCcw className="h-3.5 w-3.5" />
                                Reset Changes
                            </Button>
                            <Button
                                type="submit"
                                size="sm"
                                disabled={!canSubmit}
                                className="h-9 gap-1.5 text-xs"
                            >
                                <Save className="h-3.5 w-3.5" />
                                {isSubmitting
                                    ? "Saving..."
                                    : `Save new version${modifiedKeys.size > 0 ? ` (${modifiedKeys.size})` : ""}`}
                            </Button>
                        </div>
                    </div>
                </CardContent>
            </Card>
        </form>
    );
}
