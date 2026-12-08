import type {
    ComboboxOption,
    KpiAuditLogRecord,
    KpiCardResult,
    KpiDefinitionRecord,
    KpiHealthSummary,
    KpiRegistryEntry,
    KpiTargetVersionRecord,
} from "@/modules/shared/kpi/types";

export type SgaDashboardTabKey =
    | "overview"
    | "config"
    | "approvals"
    | "audit";

export interface SgaPermissions {
    userId: number | null;
    isAdmin: boolean;
    canConfigure: boolean;
    canSubmit: boolean;
    canApprove: boolean;
}

export interface SgaMergedKpiRow {
    registry: KpiRegistryEntry;
    definition: KpiDefinitionRecord | null;
    activeApprovedVersion: KpiTargetVersionRecord | null;
    pendingApprovalCount: number;
    totalVersionsCount: number;
    displayName: string;
}

export interface SgaOverviewPayload {
    timeZone: string | null;
    dateFrom: string;
    dateTo: string;
    dataFreshnessUtc: string;
    configError: string | null;
    permissions: SgaPermissions;
    mfgMotherKpi: KpiCardResult | null;
    rndMotherKpi: KpiCardResult | null;
    mfgHealth: KpiHealthSummary | null;
    rndHealth: KpiHealthSummary | null;
    combinedHealth: KpiHealthSummary;
    configuredKpiCount: number;
    totalRegistryKpis: number;
    pendingTargetApprovals: number;
    departmentBreakdown: Array<{
        department: string;
        achieved: number;
        warning: number;
        missed: number;
        notConfigured: number;
        noData: number;
    }>;
    kpis: KpiCardResult[];
    mergedKpis: SgaMergedKpiRow[];
    allVersions: KpiTargetVersionRecord[];
    pendingVersions: Array<{
        version: KpiTargetVersionRecord;
        kpiCode: string;
        displayName: string;
        calculationKey: string;
        unit: string;
        previousApprovedTarget: number | null;
        previousEffectiveFrom: string | null;
        isBackdated: boolean;
        canCurrentUserApprove: boolean;
    }>;
    auditLogs: KpiAuditLogRecord[];
    users: ComboboxOption[];
}
