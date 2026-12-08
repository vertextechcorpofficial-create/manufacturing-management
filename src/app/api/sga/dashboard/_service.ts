import { nowUtcSql } from "@/lib/datetime";
import { buildManufacturingKpiReport } from "@/app/api/bia/manufacturing-kpi-dashboard/_service";
import { buildRndKpiReport } from "@/app/api/bia/rnd-kpi-dashboard/_service";
import type { KpiAuthResult } from "@/modules/shared/kpi/engine/auth-guard";
import {
    fetchConfiguredTimeZone,
    fetchDirectusByIds,
    fetchDirectusCollection,
    formatUserName,
    loadKpiConfigBundle,
    mutateDirectusItem,
    numberOrNull,
    parseBitBoolean,
    relationId,
    textOrNull,
    type DirectusRecord,
} from "@/modules/shared/kpi/engine/directus-client";
import {
    isValidYmd,
    resolvePresetDates,
    todayInZoneYmd,
} from "@/modules/shared/kpi/engine/datetime-window";
import { KPI_REGISTRY, getRegistryEntry } from "@/modules/shared/kpi/engine/kpi-registry";
import { invalidateKpiCaches } from "@/modules/shared/kpi/engine/server-cache";
import { resolveApprovedTargetAsOf } from "@/modules/shared/kpi/engine/target-evaluator";
import type {
    ComboboxOption,
    KpiAuditLogRecord,
    KpiDefinitionStatus,
    KpiHealthSummary,
    KpiParametersJson,
    KpiTargetVersionRecord,
} from "@/modules/shared/kpi/types";
import type {
    SgaMergedKpiRow,
    SgaOverviewPayload,
} from "@/modules/system-governance-approvals/dashboard/types";

export class GovernanceValidationError extends Error {
    constructor(
        message: string,
        readonly status: number = 400
    ) {
        super(message);
        this.name = "GovernanceValidationError";
    }
}

async function writeAuditLog(params: {
    kpiId: number | null;
    versionId: number | null;
    action: string;
    oldPayload: Record<string, unknown> | null;
    newPayload: Record<string, unknown> | null;
    remarks: string | null;
    performedBy: number | null;
}): Promise<void> {
    const performedAt = nowUtcSql();
    if (!performedAt) {
        throw new GovernanceValidationError("Unable to generate UTC timestamp for audit log.", 500);
    }
    await mutateDirectusItem("mm_kpi_audit_logs", "POST", {
        kpi_id: params.kpiId,
        version_id: params.versionId,
        action: params.action,
        old_payload_json: params.oldPayload,
        new_payload_json: params.newPayload,
        remarks: params.remarks,
        performed_by: params.performedBy,
        performed_at: performedAt,
    });
}

export async function loadAuditLogs(
    limit: number = 200,
    signal?: AbortSignal
): Promise<KpiAuditLogRecord[]> {
    try {
        const rows = await fetchDirectusCollection(
            "mm_kpi_audit_logs",
            "audit_id,kpi_id,version_id,action,old_payload_json,new_payload_json,remarks,performed_by,performed_at",
            { sort: "-performed_at,-audit_id", limit: String(limit) },
            signal
        );
        const userIds = rows
            .map((r) => relationId(r.performed_by, ["user_id", "id"]))
            .filter((id): id is number => id !== null);
        const kpiIds = rows
            .map((r) => relationId(r.kpi_id, ["kpi_id", "id"]))
            .filter((id): id is number => id !== null);

        const [usersRes, defsRes] = await Promise.allSettled([
            userIds.length > 0
                ? fetchDirectusByIds(
                      "user",
                      "user_id",
                      userIds,
                      "user_id,user_fname,user_lname,user_email",
                      signal
                  )
                : Promise.resolve([]),
            kpiIds.length > 0
                ? fetchDirectusByIds("mm_kpi_definitions", "kpi_id", kpiIds, "kpi_id,kpi_code", signal)
                : Promise.resolve([]),
        ]);

        const userMap = new Map<number, string>();
        if (usersRes.status === "fulfilled") {
            for (const u of usersRes.value) {
                const id = relationId(u.user_id, ["user_id", "id"]);
                const name = formatUserName(u);
                if (id && name) userMap.set(id, name);
            }
        }
        const kpiCodeMap = new Map<number, string>();
        if (defsRes.status === "fulfilled") {
            for (const d of defsRes.value) {
                const id = relationId(d.kpi_id, ["kpi_id", "id"]);
                const code = textOrNull(d.kpi_code);
                if (id && code) kpiCodeMap.set(id, code);
            }
        }

        return rows.map((r) => {
            const performedBy = relationId(r.performed_by, ["user_id", "id"]);
            const kpiId = relationId(r.kpi_id, ["kpi_id", "id"]);
            return {
                auditId: Number(r.audit_id ?? 0),
                kpiId,
                kpiCode: kpiId ? (kpiCodeMap.get(kpiId) ?? null) : null,
                versionId: relationId(r.version_id, ["version_id", "id"]),
                action: String(r.action ?? "-"),
                oldPayloadJson:
                    r.old_payload_json && typeof r.old_payload_json === "object"
                        ? (r.old_payload_json as Record<string, unknown>)
                        : null,
                newPayloadJson:
                    r.new_payload_json && typeof r.new_payload_json === "object"
                        ? (r.new_payload_json as Record<string, unknown>)
                        : null,
                remarks: textOrNull(r.remarks),
                performedBy,
                performedByName: performedBy ? (userMap.get(performedBy) ?? null) : null,
                performedAt: String(r.performed_at ?? ""),
            };
        });
    } catch {
        return [];
    }
}

export async function buildSgaOverview(
    auth: Extract<KpiAuthResult, { ok: true }>,
    searchParams: URLSearchParams,
    signal?: AbortSignal
): Promise<SgaOverviewPayload> {
    const timeZone = await fetchConfiguredTimeZone();
    const todayYmd = todayInZoneYmd(timeZone);
    const dataFreshnessUtc = nowUtcSql();

    // Reuse Manufacturing & R&D dashboard summary services directly (zero duplicate calculation math)
    // Default to Year to Date (ytd) when no explicit period/date filter is supplied
    const summaryParams = new URLSearchParams(searchParams);
    summaryParams.set("section", "summary");
    if (
        !summaryParams.get("periodPreset") &&
        !summaryParams.get("dateFrom") &&
        !summaryParams.get("dateTo")
    ) {
        summaryParams.set("periodPreset", "ytd");
    }

    const [mfgRes, rndRes, configBundle, auditLogs, usersRes] = await Promise.all([
        buildManufacturingKpiReport(summaryParams, signal).catch(() => null),
        buildRndKpiReport(summaryParams, signal).catch(() => null),
        loadKpiConfigBundle(signal),
        loadAuditLogs(200, signal),
        fetchDirectusCollection("user", "user_id,user_fname,user_lname,user_email", { sort: "user_fname" }, signal).catch(
            () => []
        ),
    ]);

    const users: ComboboxOption[] = usersRes
        .map((u) => {
            const id = relationId(u.user_id, ["user_id", "id"]);
            const name = formatUserName(u);
            if (!id || !name) return null;
            return {
                value: String(id),
                label: name,
                subtitle: textOrNull(u.user_email) || undefined,
            };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

    const mergedKpis: SgaMergedKpiRow[] = KPI_REGISTRY.map((reg) => {
        const def = configBundle.definitionsByKey.get(reg.calculationKey) ?? null;
        const versions = def ? (configBundle.versionsByKpiId.get(def.kpiId) ?? []) : [];
        const activeApprovedVersion = resolveApprovedTargetAsOf(versions, todayYmd);
        const pendingApprovalCount = versions.filter((v) => v.status === "FOR_APPROVAL").length;
        return {
            registry: reg,
            definition: def,
            activeApprovedVersion,
            pendingApprovalCount,
            totalVersionsCount: versions.length,
            displayName: def?.fullName?.trim() || reg.defaultName,
        };
    });

    const pendingVersions = configBundle.allVersions
        .filter((v) => v.status === "FOR_APPROVAL")
        .map((v) => {
            const def = configBundle.definitionsById.get(v.kpiId);
            const reg = def ? getRegistryEntry(def.calculationKey) : null;
            const kpiVersions = configBundle.versionsByKpiId.get(v.kpiId) ?? [];
            const prevApproved = resolveApprovedTargetAsOf(kpiVersions, v.effectiveFrom);
            return {
                version: v,
                kpiCode: def?.kpiCode || reg?.defaultCode || `KPI-${v.kpiId}`,
                displayName: def?.fullName?.trim() || reg?.defaultName || `KPI #${v.kpiId}`,
                calculationKey: def?.calculationKey || "",
                unit: reg?.unit || "%",
                previousApprovedTarget: prevApproved?.targetValue ?? prevApproved?.baselineValue ?? null,
                previousEffectiveFrom: prevApproved?.effectiveFrom ?? null,
                isBackdated: v.effectiveFrom < todayYmd,
                canCurrentUserApprove: true,
            };
        });

    const mfgHealth = mfgRes?.healthSummary ?? null;
    const rndHealth = rndRes?.healthSummary ?? null;
    const combinedHealth: KpiHealthSummary = {
        totalKpis: (mfgHealth?.totalKpis ?? 0) + (rndHealth?.totalKpis ?? 0),
        achieved: (mfgHealth?.achieved ?? 0) + (rndHealth?.achieved ?? 0),
        warning: (mfgHealth?.warning ?? 0) + (rndHealth?.warning ?? 0),
        missed: (mfgHealth?.missed ?? 0) + (rndHealth?.missed ?? 0),
        notConfigured: (mfgHealth?.notConfigured ?? 0) + (rndHealth?.notConfigured ?? 0),
        noData: (mfgHealth?.noData ?? 0) + (rndHealth?.noData ?? 0),
    };

    const departmentBreakdown = [
        ...(mfgRes?.departmentScores.map((d) => ({
            department: d.department,
            achieved: d.achieved,
            warning: d.warning,
            missed: d.missed,
            notConfigured: d.notConfigured,
            noData: d.noData,
        })) ?? []),
        ...(rndRes?.groupScores.map((g) => ({
            department: g.group,
            achieved: g.achieved,
            warning: g.warning,
            missed: g.missed,
            notConfigured: g.notConfigured,
            noData: g.noData,
        })) ?? []),
    ];

    const configuredKpiCount = mergedKpis.filter((m) => m.activeApprovedVersion !== null).length;
    const fallbackYtd = resolvePresetDates("ytd", timeZone);
    const dateFrom = mfgRes?.filters.dateFrom ?? rndRes?.filters.dateFrom ?? fallbackYtd.dateFrom;
    const dateTo = mfgRes?.filters.dateTo ?? rndRes?.filters.dateTo ?? fallbackYtd.dateTo;
    const kpis = [...(mfgRes?.cards ?? []), ...(rndRes?.cards ?? [])];

    return {
        timeZone,
        dateFrom,
        dateTo,
        dataFreshnessUtc,
        configError: configBundle.configError,
        permissions: {
            userId: auth.userId,
            isAdmin: auth.isAdmin,
            canConfigure: auth.canConfigure,
            canSubmit: auth.canSubmit,
            canApprove: auth.canApprove,
        },
        mfgMotherKpi: mfgRes?.motherKpi ?? null,
        rndMotherKpi: rndRes?.motherKpi ?? null,
        mfgHealth,
        rndHealth,
        combinedHealth,
        configuredKpiCount,
        totalRegistryKpis: KPI_REGISTRY.length,
        pendingTargetApprovals: pendingVersions.length,
        departmentBreakdown,
        kpis,
        mergedKpis,
        allVersions: configBundle.allVersions,
        pendingVersions,
        auditLogs,
        users,
    };
}

/**
 * Creates a KPI definition in mm_kpi_definitions.
 * Strictly validates `calculation_key` against KPI_REGISTRY.
 */
export async function createKpiDefinition(
    input: Record<string, unknown>,
    userId: number | null
): Promise<DirectusRecord> {
    const calcKey = textOrNull(input.calculationKey ?? input.calculation_key);
    if (!calcKey) {
        throw new GovernanceValidationError("calculationKey is required.");
    }
    const registry = getRegistryEntry(calcKey);
    if (!registry) {
        throw new GovernanceValidationError(
            `Unknown calculationKey "${calcKey}". Only supported registry calculators are allowed.`
        );
    }

    const kpiCode = textOrNull(input.kpiCode ?? input.kpi_code) || registry.defaultCode;
    const fullName = textOrNull(input.fullName ?? input.full_name);
    const frequency = textOrNull(input.frequency) || registry.defaultFrequency;
    const ownerUserId = relationId(input.ownerUserId ?? input.owner_user_id, ["user_id", "id"]);
    const stewardUserId = relationId(input.stewardUserId ?? input.steward_user_id, ["user_id", "id"]);
    const displayOrder = numberOrNull(input.displayOrder ?? input.display_order) ?? registry.displayOrder;
    const rawStatus = String(input.status ?? "DRAFT").trim().toUpperCase();
    const status: KpiDefinitionStatus =
        rawStatus === "ACTIVE" || rawStatus === "ARCHIVED" ? rawStatus : "DRAFT";

    const timestamp = nowUtcSql();
    if (!timestamp) {
        throw new GovernanceValidationError("Failed to generate UTC timestamp.", 500);
    }

    const payload: DirectusRecord = {
        kpi_code: kpiCode,
        full_name: fullName,
        calculation_key: calcKey,
        frequency,
        owner_user_id: ownerUserId,
        steward_user_id: stewardUserId,
        display_order: displayOrder,
        status,
        created_at: timestamp,
        created_by: userId,
        deleted_at: status === "ARCHIVED" ? timestamp : null,
        deleted_by: status === "ARCHIVED" ? userId : null,
    };

    const created = await mutateDirectusItem("mm_kpi_definitions", "POST", payload);
    const kpiId = relationId(created.kpi_id, ["kpi_id", "id"]);

    await writeAuditLog({
        kpiId,
        versionId: null,
        action: "CREATE_KPI_DEFINITION",
        oldPayload: null,
        newPayload: payload,
        remarks: `Registered KPI definition ${kpiCode} (${calcKey}).`,
        performedBy: userId,
    });

    invalidateKpiCaches();
    return created;
}

/**
 * Updates safe governance metadata on mm_kpi_definitions.
 * Explicitly rejects mutations to calculation_key or registry-owned structural fields.
 */
export async function updateKpiDefinition(
    kpiId: number,
    input: Record<string, unknown>,
    userId: number | null
): Promise<DirectusRecord> {
    const forbiddenFields = [
        "calculationKey",
        "calculation_key",
        "unit",
        "direction",
        "targetType",
        "target_type",
        "formulaDisplay",
        "formula_display",
        "isMotherKpi",
        "is_mother_kpi",
    ];
    for (const f of forbiddenFields) {
        if (input[f] !== undefined) {
            throw new GovernanceValidationError(
                `Field "${f}" is locked by the calculation registry and cannot be modified.`
            );
        }
    }

    const bundle = await loadKpiConfigBundle();
    const existing = bundle.definitionsById.get(kpiId);
    if (!existing) {
        throw new GovernanceValidationError(`KPI definition #${kpiId} not found.`, 404);
    }

    const timestamp = nowUtcSql();
    if (!timestamp) {
        throw new GovernanceValidationError("Failed to generate UTC timestamp.", 500);
    }

    const patch: DirectusRecord = {
        updated_at: timestamp,
        updated_by: userId,
    };

    if ("fullName" in input || "full_name" in input) {
        patch.full_name = textOrNull(input.fullName ?? input.full_name);
    }
    if ("frequency" in input) {
        patch.frequency = textOrNull(input.frequency);
    }
    if ("ownerUserId" in input || "owner_user_id" in input) {
        patch.owner_user_id = relationId(input.ownerUserId ?? input.owner_user_id, ["user_id", "id"]);
    }
    if ("stewardUserId" in input || "steward_user_id" in input) {
        patch.steward_user_id = relationId(input.stewardUserId ?? input.steward_user_id, ["user_id", "id"]);
    }
    if ("displayOrder" in input || "display_order" in input) {
        const order = numberOrNull(input.displayOrder ?? input.display_order);
        if (order !== null) patch.display_order = order;
    }
    if ("status" in input) {
        const nextStatus = String(input.status ?? "").trim().toUpperCase();
        if (nextStatus !== "DRAFT" && nextStatus !== "ACTIVE" && nextStatus !== "ARCHIVED") {
            throw new GovernanceValidationError("Invalid status. Must be DRAFT, ACTIVE, or ARCHIVED.");
        }
        patch.status = nextStatus;
        if (nextStatus === "ARCHIVED") {
            patch.deleted_at = timestamp;
            patch.deleted_by = userId;
        } else {
            patch.deleted_at = null;
            patch.deleted_by = null;
        }
    }

    const updated = await mutateDirectusItem("mm_kpi_definitions", "PATCH", patch, kpiId);

    await writeAuditLog({
        kpiId,
        versionId: null,
        action: patch.status === "ARCHIVED" ? "ARCHIVE_KPI_DEFINITION" : "UPDATE_KPI_DEFINITION",
        oldPayload: {
            full_name: existing.fullName,
            frequency: existing.frequency,
            owner_user_id: existing.ownerUserId,
            steward_user_id: existing.stewardUserId,
            display_order: existing.displayOrder,
            status: existing.status,
        },
        newPayload: patch,
        remarks: textOrNull(input.remarks) || `Updated KPI definition ${existing.kpiCode}.`,
        performedBy: userId,
    });

    invalidateKpiCaches();
    return updated;
}

/**
 * Validates target & threshold consistency against the registry direction & required parameters.
 */
export function validateTargetVersionPayload(params: {
    calculationKey: string;
    targetValue: number | null;
    warningThreshold: number | null;
    criticalThreshold: number | null;
    baselineValue: number | null;
    slaHours: number | null;
    parametersJson: KpiParametersJson | null;
    effectiveFrom: string | null;
    changeReason: string | null;
}): { ok: true } | { ok: false; error: string } {
    const reg = getRegistryEntry(params.calculationKey);
    if (!reg) return { ok: false, error: `Invalid calculation key: ${params.calculationKey}` };
    if (!isValidYmd(params.effectiveFrom)) {
        return { ok: false, error: "Effective From must be a valid date (YYYY-MM-DD)." };
    }
    if (!params.changeReason || params.changeReason.trim().length < 3) {
        return { ok: false, error: "Change reason is required (at least 3 characters)." };
    }

    if (reg.requiresSlaHours && (params.slaHours === null || params.slaHours <= 0)) {
        return { ok: false, error: `${reg.defaultName} requires a positive SLA Hours value.` };
    }

    if (reg.requiresRecurrenceRule) {
        const minRec = numberOrNull(params.parametersJson?.min_recurrence_count);
        if (minRec === null || !Number.isInteger(minRec) || minRec < 2) {
            return {
                ok: false,
                error: "Recurring Nonconformity requires an integer min_recurrence_count >= 2.",
            };
        }
    }

    if (reg.requiresPerDocSla) {
        const p = params.parametersJson;
        const sa = numberOrNull(p?.stock_adjustment_sla_hours);
        const lt = numberOrNull(p?.lot_transfer_sla_hours);
        const pi = numberOrNull(p?.physical_inventory_sla_hours);
        const anyPositive =
            (sa !== null && sa > 0) || (lt !== null && lt > 0) || (pi !== null && pi > 0);
        if (!anyPositive) {
            return {
                ok: false,
                error: "Posting Timeliness requires at least one positive per-document SLA Hours value.",
            };
        }
    }

    const refTarget =
        reg.targetType === "COMPLIANCE_100"
            ? (params.targetValue ?? 100)
            : (params.targetValue ?? params.baselineValue);

    if (refTarget === null) {
        return {
            ok: false,
            error: "Enter a Target Value (or Baseline Value for baseline/trend KPIs).",
        };
    }

    if (params.warningThreshold !== null) {
        if (reg.direction === "HIGHER_IS_BETTER" && params.warningThreshold > refTarget) {
            return {
                ok: false,
                error: "For higher-is-better KPIs, Warning Threshold cannot exceed Target Value.",
            };
        }
        if (reg.direction === "LOWER_IS_BETTER" && params.warningThreshold < refTarget) {
            return {
                ok: false,
                error: "For lower-is-better KPIs, Warning Threshold cannot be below Target Value.",
            };
        }
    }

    return { ok: true };
}

/**
 * Creates a new DRAFT target version in mm_kpi_target_versions.
 * Never mutates existing APPROVED versions or sends generated columns.
 */
export async function createTargetVersion(
    input: Record<string, unknown>,
    userId: number | null
): Promise<DirectusRecord> {
    const kpiId = relationId(input.kpiId ?? input.kpi_id, ["kpi_id", "id"]);
    if (!kpiId) {
        throw new GovernanceValidationError("kpiId is required.");
    }

    const bundle = await loadKpiConfigBundle();
    const def = bundle.definitionsById.get(kpiId);
    if (!def) {
        throw new GovernanceValidationError(`KPI definition #${kpiId} not found.`, 404);
    }

    const targetValue = numberOrNull(input.targetValue ?? input.target_value);
    const warningThreshold = numberOrNull(input.warningThreshold ?? input.warning_threshold);
    const criticalThreshold = numberOrNull(input.criticalThreshold ?? input.critical_threshold);
    const baselineValue = numberOrNull(input.baselineValue ?? input.baseline_value);
    const slaHours = numberOrNull(input.slaHours ?? input.sla_hours);
    const effectiveFrom = textOrNull(input.effectiveFrom ?? input.effective_from)?.slice(0, 10) ?? null;
    const changeReason = textOrNull(input.changeReason ?? input.change_reason);
    const parametersJson =
        input.parametersJson && typeof input.parametersJson === "object"
            ? (input.parametersJson as KpiParametersJson)
            : null;
    const isBackdatedOverride = parseBitBoolean(input.isBackdatedOverride ?? input.is_backdated_override);
    const backdateJustification = textOrNull(input.backdateJustification ?? input.backdate_justification);

    const validation = validateTargetVersionPayload({
        calculationKey: def.calculationKey,
        targetValue,
        warningThreshold,
        criticalThreshold,
        baselineValue,
        slaHours,
        parametersJson,
        effectiveFrom,
        changeReason,
    });
    if (!validation.ok) {
        throw new GovernanceValidationError(validation.error);
    }

    const existingVersions = bundle.versionsByKpiId.get(kpiId) ?? [];
    const nextVersionNo =
        existingVersions.reduce((max, v) => Math.max(max, v.versionNo), 0) + 1;

    const timestamp = nowUtcSql();
    if (!timestamp) {
        throw new GovernanceValidationError("Failed to generate UTC timestamp.", 500);
    }

    // Explicitly omit generated column `approved_effective_key`
    const payload: DirectusRecord = {
        kpi_id: kpiId,
        version_no: nextVersionNo,
        status: "DRAFT",
        target_value: targetValue,
        warning_threshold: warningThreshold,
        critical_threshold: criticalThreshold,
        baseline_value: baselineValue,
        sla_hours: slaHours,
        parameters_json: parametersJson,
        effective_from: effectiveFrom,
        is_backdated_override: isBackdatedOverride ? 1 : 0,
        backdate_justification: isBackdatedOverride ? backdateJustification : null,
        change_reason: changeReason,
        created_at: timestamp,
        created_by: userId,
    };

    const created = await mutateDirectusItem("mm_kpi_target_versions", "POST", payload);
    const versionId = relationId(created.version_id, ["version_id", "id"]);

    await writeAuditLog({
        kpiId,
        versionId,
        action: "CREATE_TARGET_DRAFT",
        oldPayload: null,
        newPayload: payload,
        remarks: `Created draft target v${nextVersionNo} for ${def.kpiCode} (effective ${effectiveFrom}).`,
        performedBy: userId,
    });

    invalidateKpiCaches();
    return created;
}

/**
 * Handles submit / approve / reject transitions on mm_kpi_target_versions.
 *
 * Governance Guarantees:
 * - Access control is delegated to the app's global RBAC (src/middleware.ts).
 * - APPROVED versions are strictly immutable (no effective_to edits).
 * - Approving a later effective_from is a single-row PATCH guarded by uq_mm_kpi_approved_eff.
 * - Backdated effective_from < today is flagged for audit visibility (warn-only, non-blocking).
 * - Same-date replacement explicitly marks the prior same-date APPROVED version SUPERSEDED and links supersedes_version_id.
 */
export async function transitionTargetVersion(params: {
    versionId: number;
    action: "submit" | "approve" | "reject";
    userId: number | null;
    rejectionReason?: string | null;
    isBackdatedOverride?: boolean;
    backdateJustification?: string | null;
}): Promise<DirectusRecord> {
    const bundle = await loadKpiConfigBundle();
    const version = bundle.allVersions.find((v) => v.versionId === params.versionId);
    if (!version) {
        throw new GovernanceValidationError(`Target version #${params.versionId} not found.`, 404);
    }

    const timestamp = nowUtcSql();
    if (!timestamp) {
        throw new GovernanceValidationError("Failed to generate UTC timestamp.", 500);
    }

    if (params.action === "submit") {
        if (version.status !== "DRAFT") {
            throw new GovernanceValidationError("Only DRAFT target versions can be submitted for approval.");
        }
        const patch: DirectusRecord = {
            status: "FOR_APPROVAL",
            requested_by: params.userId,
            updated_at: timestamp,
            updated_by: params.userId,
        };
        const updated = await mutateDirectusItem(
            "mm_kpi_target_versions",
            "PATCH",
            patch,
            version.versionId
        );
        await writeAuditLog({
            kpiId: version.kpiId,
            versionId: version.versionId,
            action: "SUBMIT_TARGET_VERSION",
            oldPayload: { status: version.status },
            newPayload: patch,
            remarks: `Submitted target v${version.versionNo} for approval.`,
            performedBy: params.userId,
        });
        invalidateKpiCaches();
        return updated;
    }

    if (params.action === "reject") {
        if (version.status !== "FOR_APPROVAL") {
            throw new GovernanceValidationError("Only FOR_APPROVAL target versions can be rejected.");
        }
        const reason = textOrNull(params.rejectionReason);
        if (!reason || reason.length < 3) {
            throw new GovernanceValidationError("Rejection reason is required.");
        }
        const patch: DirectusRecord = {
            status: "REJECTED",
            rejected_by: params.userId,
            rejected_at: timestamp,
            rejection_reason: reason,
            updated_at: timestamp,
            updated_by: params.userId,
        };
        const updated = await mutateDirectusItem(
            "mm_kpi_target_versions",
            "PATCH",
            patch,
            version.versionId
        );
        await writeAuditLog({
            kpiId: version.kpiId,
            versionId: version.versionId,
            action: "REJECT_TARGET_VERSION",
            oldPayload: { status: version.status },
            newPayload: patch,
            remarks: reason,
            performedBy: params.userId,
        });
        invalidateKpiCaches();
        return updated;
    }

    // APPROVE
    if (version.status !== "FOR_APPROVAL") {
        throw new GovernanceValidationError("Only FOR_APPROVAL target versions can be approved.");
    }

    const timeZone = await fetchConfiguredTimeZone();
    const todayYmd = todayInZoneYmd(timeZone);
    const isBackdated = version.effectiveFrom < todayYmd;
    const backdateReason = textOrNull(params.backdateJustification) || version.backdateJustification;

    // Check if an APPROVED version already exists for the EXACT SAME effective_from
    const kpiVersions: KpiTargetVersionRecord[] = bundle.versionsByKpiId.get(version.kpiId) ?? [];
    const sameDateApproved = kpiVersions.find(
        (v) =>
            v.versionId !== version.versionId &&
            v.status === "APPROVED" &&
            v.effectiveFrom === version.effectiveFrom
    );

    if (sameDateApproved) {
        // Explicit same-date replacement: mark the prior same-date version SUPERSEDED first so uq_mm_kpi_approved_eff clears
        await mutateDirectusItem(
            "mm_kpi_target_versions",
            "PATCH",
            {
                status: "SUPERSEDED",
                updated_at: timestamp,
                updated_by: params.userId,
            },
            sameDateApproved.versionId
        );
        await writeAuditLog({
            kpiId: version.kpiId,
            versionId: sameDateApproved.versionId,
            action: "SUPERSEDE_SAME_DATE_TARGET",
            oldPayload: { status: "APPROVED", effective_from: sameDateApproved.effectiveFrom },
            newPayload: { status: "SUPERSEDED", replaced_by_version_id: version.versionId },
            remarks: `Superseded v${sameDateApproved.versionNo} for identical effective date ${version.effectiveFrom}.`,
            performedBy: params.userId,
        });
    }

    // Single-row approval PATCH (prior earlier-date APPROVED versions remain APPROVED untouched!)
    const approvePatch: DirectusRecord = {
        status: "APPROVED",
        approved_by: params.userId,
        approved_at: timestamp,
        supersedes_version_id: sameDateApproved ? sameDateApproved.versionId : null,
        is_backdated_override: isBackdated ? 1 : 0,
        backdate_justification: isBackdated ? backdateReason : null,
        updated_at: timestamp,
        updated_by: params.userId,
    };

    const approved = await mutateDirectusItem(
        "mm_kpi_target_versions",
        "PATCH",
        approvePatch,
        version.versionId
    );

    // Promote DRAFT KPI definition to ACTIVE automatically upon first approved target
    const def = bundle.definitionsById.get(version.kpiId);
    if (def && def.status === "DRAFT") {
        await mutateDirectusItem(
            "mm_kpi_definitions",
            "PATCH",
            { status: "ACTIVE", updated_at: timestamp, updated_by: params.userId },
            def.kpiId
        ).catch(() => undefined);
    }

    await writeAuditLog({
        kpiId: version.kpiId,
        versionId: version.versionId,
        action: isBackdated ? "APPROVE_TARGET_VERSION_BACKDATED" : "APPROVE_TARGET_VERSION",
        oldPayload: { status: version.status, effective_from: version.effectiveFrom },
        newPayload: approvePatch,
        remarks: isBackdated
            ? backdateReason
                ? `Approved backdated v${version.versionNo} (effective ${version.effectiveFrom}): ${backdateReason}`
                : `Approved backdated target v${version.versionNo} effective ${version.effectiveFrom}.`
            : `Approved target v${version.versionNo} effective ${version.effectiveFrom}.`,
        performedBy: params.userId,
    });

    invalidateKpiCaches();
    return approved;
}

export interface BatchTargetVersionItemInput {
    calculationKey: string;
    targetValue: number | null;
    warningThreshold: number | null;
    criticalThreshold?: number | null;
    baselineValue: number | null;
    slaHours: number | null;
    parametersJson: KpiParametersJson | null;
}

/**
 * Validates, saves, and immediately activates (auto-approves) a batch of modified KPI
 * target versions under one shared Effective From date and Change Reason.
 * Never overwrites earlier historical APPROVED versions; replaces only an exact same-date
 * APPROVED version by marking it SUPERSEDED first.
 */
export async function submitBatchTargetVersions(
    input: {
        effectiveFrom: string;
        changeReason: string;
        backdateJustification?: string | null;
        items: BatchTargetVersionItemInput[];
    },
    userId: number | null
): Promise<{ createdCount: number; versionIds: number[] }> {
    const effectiveFrom = textOrNull(input.effectiveFrom)?.slice(0, 10) ?? null;
    const changeReason = textOrNull(input.changeReason);
    const backdateNote = textOrNull(input.backdateJustification);

    if (!isValidYmd(effectiveFrom)) {
        throw new GovernanceValidationError("Effective From must be a valid date (YYYY-MM-DD).");
    }
    if (!changeReason || changeReason.length < 3) {
        throw new GovernanceValidationError("Change reason is required (at least 3 characters).");
    }
    if (!Array.isArray(input.items) || input.items.length === 0) {
        throw new GovernanceValidationError("No modified KPIs to save.");
    }

    const bundle = await loadKpiConfigBundle();
    if (bundle.configError) {
        throw new GovernanceValidationError(bundle.configError, 503);
    }

    // 1. Validate EVERY modified KPI before writing a single row
    const validatedItems: Array<{
        calculationKey: string;
        kpiCode: string;
        existingKpiId: number | null;
        existingStatus: string | null;
        targetValue: number | null;
        warningThreshold: number | null;
        criticalThreshold: number | null;
        baselineValue: number | null;
        slaHours: number | null;
        parametersJson: KpiParametersJson | null;
    }> = [];

    for (const raw of input.items) {
        const calcKey = String(raw.calculationKey ?? "").trim();
        const reg = getRegistryEntry(calcKey);
        if (!reg) {
            throw new GovernanceValidationError(`Unknown calculation key: ${calcKey}`);
        }
        const targetValue = numberOrNull(raw.targetValue);
        const warningThreshold = numberOrNull(raw.warningThreshold);
        const criticalThreshold = numberOrNull(raw.criticalThreshold);
        const baselineValue = numberOrNull(raw.baselineValue);
        const slaHours = numberOrNull(raw.slaHours);
        const parametersJson =
            raw.parametersJson && typeof raw.parametersJson === "object"
                ? raw.parametersJson
                : null;

        const check = validateTargetVersionPayload({
            calculationKey: calcKey,
            targetValue,
            warningThreshold,
            criticalThreshold,
            baselineValue,
            slaHours,
            parametersJson,
            effectiveFrom,
            changeReason,
        });
        if (!check.ok) {
            throw new GovernanceValidationError(`${reg.defaultCode} (${reg.defaultName}): ${check.error}`);
        }

        const existingDef = bundle.definitionsByKey.get(calcKey) ?? null;
        validatedItems.push({
            calculationKey: calcKey,
            kpiCode: existingDef?.kpiCode || reg.defaultCode,
            existingKpiId: existingDef?.kpiId ?? null,
            existingStatus: existingDef?.status ?? null,
            targetValue,
            warningThreshold,
            criticalThreshold,
            baselineValue,
            slaHours,
            parametersJson,
        });
    }

    const timestamp = nowUtcSql();
    if (!timestamp) {
        throw new GovernanceValidationError("Failed to generate UTC timestamp.", 500);
    }
    const timeZone = await fetchConfiguredTimeZone();
    const todayYmd = todayInZoneYmd(timeZone);
    const isBackdated = effectiveFrom < todayYmd;

    const createdVersionIds: number[] = [];

    // 2. Save & immediately activate each modified KPI target version
    for (const item of validatedItems) {
        let kpiId = item.existingKpiId;

        if (!kpiId) {
            const reg = getRegistryEntry(item.calculationKey)!;
            const createdDef = await mutateDirectusItem("mm_kpi_definitions", "POST", {
                kpi_code: reg.defaultCode,
                full_name: null,
                calculation_key: reg.calculationKey,
                frequency: reg.defaultFrequency,
                display_order: reg.displayOrder,
                status: "ACTIVE",
                created_at: timestamp,
                created_by: userId,
            });
            kpiId = relationId(createdDef.kpi_id, ["kpi_id", "id"]);
            if (!kpiId) {
                throw new GovernanceValidationError(
                    `Failed to auto-register KPI definition for ${reg.defaultCode}.`,
                    500
                );
            }
        } else if (item.existingStatus === "DRAFT") {
            await mutateDirectusItem(
                "mm_kpi_definitions",
                "PATCH",
                { status: "ACTIVE", updated_at: timestamp, updated_by: userId },
                kpiId
            ).catch(() => undefined);
        }

        const existingVersions = bundle.versionsByKpiId.get(kpiId) ?? [];
        const nextVersionNo =
            existingVersions.reduce((max, v) => Math.max(max, v.versionNo), 0) + 1;

        // If an APPROVED version already exists for the EXACT SAME effective_from, supersede it first
        const sameDateApproved = existingVersions.find(
            (v) => v.status === "APPROVED" && v.effectiveFrom === effectiveFrom
        );
        if (sameDateApproved) {
            await mutateDirectusItem(
                "mm_kpi_target_versions",
                "PATCH",
                {
                    status: "SUPERSEDED",
                    updated_at: timestamp,
                    updated_by: userId,
                },
                sameDateApproved.versionId
            );
            await writeAuditLog({
                kpiId,
                versionId: sameDateApproved.versionId,
                action: "SUPERSEDE_SAME_DATE_TARGET",
                oldPayload: { status: "APPROVED", effective_from: sameDateApproved.effectiveFrom },
                newPayload: { status: "SUPERSEDED", replaced_by_version_no: nextVersionNo },
                remarks: `Superseded v${sameDateApproved.versionNo} for ${item.kpiCode} on identical effective date ${effectiveFrom}.`,
                performedBy: userId,
            });
        }

        const payload: DirectusRecord = {
            kpi_id: kpiId,
            version_no: nextVersionNo,
            status: "APPROVED",
            target_value: item.targetValue,
            warning_threshold: item.warningThreshold,
            critical_threshold: item.criticalThreshold,
            baseline_value: item.baselineValue,
            sla_hours: item.slaHours,
            parameters_json: item.parametersJson,
            effective_from: effectiveFrom,
            supersedes_version_id: sameDateApproved ? sameDateApproved.versionId : null,
            is_backdated_override: isBackdated ? 1 : 0,
            backdate_justification: isBackdated ? backdateNote : null,
            change_reason: changeReason,
            requested_by: userId,
            approved_by: userId,
            approved_at: timestamp,
            created_at: timestamp,
            created_by: userId,
            updated_at: timestamp,
            updated_by: userId,
        };

        const created = await mutateDirectusItem("mm_kpi_target_versions", "POST", payload);
        const versionId = relationId(created.version_id, ["version_id", "id"]);
        if (versionId) createdVersionIds.push(versionId);

        await writeAuditLog({
            kpiId,
            versionId,
            action: isBackdated ? "APPROVE_TARGET_VERSION_BACKDATED" : "APPROVE_TARGET_VERSION",
            oldPayload: null,
            newPayload: payload,
            remarks: isBackdated && backdateNote
                ? `Saved & activated backdated v${nextVersionNo} for ${item.kpiCode} (effective ${effectiveFrom}): ${changeReason} — ${backdateNote}`
                : `Saved & activated target v${nextVersionNo} for ${item.kpiCode} (effective ${effectiveFrom}): ${changeReason}`,
            performedBy: userId,
        });
    }

    invalidateKpiCaches();
    return { createdCount: createdVersionIds.length, versionIds: createdVersionIds };
}

/**
 * Approves or rejects a batch of pending FOR_APPROVAL target versions in one action.
 */
export async function bulkTransitionTargetVersions(params: {
    versionIds: number[];
    action: "approve" | "reject";
    userId: number | null;
    rejectionReason?: string | null;
    backdateJustification?: string | null;
}): Promise<{ processedCount: number; failed: Array<{ versionId: number; error: string }> }> {
    const ids = Array.from(
        new Set(
            params.versionIds
                .map((n) => Number(n))
                .filter((n) => Number.isSafeInteger(n) && n > 0)
        )
    );
    if (ids.length === 0) {
        throw new GovernanceValidationError("Select at least one pending target version.");
    }

    if (params.action === "reject") {
        const reason = textOrNull(params.rejectionReason);
        if (!reason || reason.length < 3) {
            throw new GovernanceValidationError("Rejection reason is required (at least 3 characters).");
        }
    }

    let processedCount = 0;
    const failed: Array<{ versionId: number; error: string }> = [];

    for (const versionId of ids) {
        try {
            await transitionTargetVersion({
                versionId,
                action: params.action,
                userId: params.userId,
                rejectionReason: params.rejectionReason,
                isBackdatedOverride: true,
                backdateJustification: params.backdateJustification,
            });
            processedCount += 1;
        } catch (err) {
            failed.push({
                versionId,
                error: err instanceof Error ? err.message : "Action failed",
            });
        }
    }

    invalidateKpiCaches();
    return { processedCount, failed };
}
