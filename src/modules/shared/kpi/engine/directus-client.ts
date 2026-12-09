import { DIRECTUS_URL, getGeneralSetting, headers } from "@/app/api/manufacturing/directus-api";
import { isValidTimeZone } from "@/lib/datetime";
import type {
    KpiDefinitionRecord,
    KpiDefinitionStatus,
    KpiParametersJson,
    KpiTargetVersionRecord,
    KpiTargetVersionStatus,
} from "../types";
import { attachDerivedEffectiveEndDates } from "./target-evaluator";

export type DirectusRecord = Record<string, unknown>;

export class KpiDataSourceError extends Error {
    constructor(
        message: string,
        readonly collection: string,
        readonly status: number | null = null
    ) {
        super(message);
        this.name = "KpiDataSourceError";
    }
}

export function isRecord(value: unknown): value is DirectusRecord {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function relationId(value: unknown, keys: readonly string[] = ["id"]): number | null {
    if (value === null || value === undefined || value === "") return null;
    if (isRecord(value)) {
        for (const key of keys) {
            const parsed = Number(value[key]);
            if (Number.isSafeInteger(parsed) && parsed > 0) return parsed;
        }
        return null;
    }
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function numberOrNull(value: unknown): number | null {
    if (value === null || value === undefined || value === "") return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
}

export function safeNumber(value: unknown, fallback: number = 0): number {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
}

export function textOrNull(value: unknown): string | null {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
}

export function parseBitBoolean(val: unknown): boolean {
    if (val === true || val === 1 || val === "1" || val === "true") return true;
    if (val === false || val === 0 || val === "0" || val === "false" || val === null || val === undefined) {
        return false;
    }
    if (typeof Buffer !== "undefined" && Buffer.isBuffer(val)) {
        return val.length > 0 && val[0] === 1;
    }
    if (typeof val === "object" && val !== null) {
        const obj = val as { data?: unknown };
        if (Array.isArray(obj.data) && obj.data.length > 0) return Number(obj.data[0]) === 1;
        if (typeof obj.data === "number") return obj.data === 1;
    }
    return Boolean(val);
}

export function getDirectusBaseUrl(): string {
    const base = (process.env.DIRECTUS_URL || DIRECTUS_URL || "").replace(/\/+$/, "");
    if (!base) {
        throw new KpiDataSourceError("Directus base URL is not configured.", "directus", 503);
    }
    return base;
}

export async function fetchConfiguredTimeZone(): Promise<string | null> {
    try {
        const raw =
            (await getGeneralSetting("time_zone")) || (await getGeneralSetting("timezone"));
        const tz = typeof raw === "string" ? raw.trim() : "";
        return isValidTimeZone(tz) ? tz : null;
    } catch {
        return null;
    }
}

const MAX_DIRECTUS_CONCURRENCY = 6;
const TRANSIENT_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
const RETRY_DELAYS_MS = [250, 700];

let activeDirectusRequests = 0;
const directusWaitQueue: Array<() => void> = [];

async function acquireDirectusSlot(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) {
        throw new Error("Request aborted.");
    }
    if (activeDirectusRequests < MAX_DIRECTUS_CONCURRENCY) {
        activeDirectusRequests += 1;
        return;
    }
    await new Promise<void>((resolve, reject) => {
        const onAbort = () => {
            const idx = directusWaitQueue.indexOf(grant);
            if (idx !== -1) directusWaitQueue.splice(idx, 1);
            reject(new Error("Request aborted."));
        };
        const grant = () => {
            signal?.removeEventListener("abort", onAbort);
            activeDirectusRequests += 1;
            resolve();
        };
        signal?.addEventListener("abort", onAbort, { once: true });
        directusWaitQueue.push(grant);
    });
}

function releaseDirectusSlot(): void {
    activeDirectusRequests = Math.max(0, activeDirectusRequests - 1);
    const next = directusWaitQueue.shift();
    if (next) next();
}

async function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) throw new Error("Request aborted.");
    await new Promise<void>((resolve, reject) => {
        const onAbort = () => {
            clearTimeout(timer);
            reject(new Error("Request aborted."));
        };
        const timer = setTimeout(() => {
            signal?.removeEventListener("abort", onAbort);
            resolve();
        }, ms);
        signal?.addEventListener("abort", onAbort, { once: true });
    });
}

export async function fetchDirectusCollection(
    collection: string,
    fields: string,
    params: Record<string, string> = {},
    signal?: AbortSignal
): Promise<DirectusRecord[]> {
    const base = getDirectusBaseUrl();
    const qs = new URLSearchParams({ fields, limit: "-1", ...params });
    const url = `${base}/items/${collection}?${qs.toString()}`;

    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
        if (attempt > 0) {
            await sleepWithAbort(RETRY_DELAYS_MS[attempt - 1], signal);
        }

        await acquireDirectusSlot(signal);
        let res: Response;
        let bodyText = "";
        try {
            try {
                res = await fetch(url, { headers, cache: "no-store", signal });
                bodyText = await res.text();
            } catch (err) {
                if (signal?.aborted) throw err;
                lastError = new KpiDataSourceError(
                    `Unable to reach data source (${collection}).`,
                    collection,
                    503
                );
                continue;
            }
        } finally {
            releaseDirectusSlot();
        }

        let payload: unknown = null;
        try {
            payload = bodyText ? JSON.parse(bodyText) : null;
        } catch {
            payload = null;
        }

        if (!res.ok) {
            lastError = new KpiDataSourceError(
                `Failed to load ${collection} (HTTP ${res.status}).`,
                collection,
                res.status
            );
            if (TRANSIENT_HTTP_STATUSES.has(res.status) && attempt < RETRY_DELAYS_MS.length) {
                continue;
            }
            throw lastError;
        }

        const rows = isRecord(payload) && Array.isArray(payload.data) ? payload.data : null;
        if (!rows) {
            throw new KpiDataSourceError(
                `Unexpected response format from ${collection}.`,
                collection,
                502
            );
        }

        return rows.filter(isRecord);
    }

    throw (
        lastError ??
        new KpiDataSourceError(`Unable to reach data source (${collection}).`, collection, 503)
    );
}

export async function fetchDirectusByIds(
    collection: string,
    idField: string,
    ids: readonly number[],
    fields: string,
    signal?: AbortSignal
): Promise<DirectusRecord[]> {
    const unique = [...new Set(ids.filter((id) => Number.isSafeInteger(id) && id > 0))];
    if (unique.length === 0) return [];

    const chunkSize = 100;
    const chunks: number[][] = [];
    for (let i = 0; i < unique.length; i += chunkSize) {
        chunks.push(unique.slice(i, i + chunkSize));
    }

    const results: DirectusRecord[] = [];
    for (let i = 0; i < chunks.length; i += 4) {
        const batch = chunks.slice(i, i + 4);
        const batchRows = await Promise.all(
            batch.map((chunk) =>
                fetchDirectusCollection(
                    collection,
                    fields,
                    { [`filter[${idField}][_in]`]: chunk.join(",") },
                    signal
                )
            )
        );
        for (const rows of batchRows) results.push(...rows);
    }
    return results;
}

export async function mutateDirectusItem(
    collection: string,
    method: "POST" | "PATCH",
    body: DirectusRecord,
    id?: number | string,
    signal?: AbortSignal
): Promise<DirectusRecord> {
    const base = getDirectusBaseUrl();
    const path = id !== undefined ? `/items/${collection}/${encodeURIComponent(String(id))}` : `/items/${collection}`;
    let res: Response;
    try {
        res = await fetch(`${base}${path}`, {
            method,
            headers,
            body: JSON.stringify(body),
            cache: "no-store",
            signal,
        });
    } catch (err) {
        if (signal?.aborted) throw err;
        throw new KpiDataSourceError(`Unable to save to ${collection}.`, collection, 503);
    }

    const text = await res.text();
    let json: unknown = null;
    try {
        json = text ? JSON.parse(text) : null;
    } catch {
        json = null;
    }

    if (!res.ok) {
        const directusMsg =
            isRecord(json) && Array.isArray(json.errors) && isRecord(json.errors[0])
                ? String(json.errors[0].message ?? "")
                : "";
        throw new KpiDataSourceError(
            directusMsg || `Failed to save ${collection} (HTTP ${res.status}).`,
            collection,
            res.status
        );
    }

    return isRecord(json) && isRecord(json.data) ? json.data : {};
}

export function formatUserName(row: DirectusRecord | undefined): string | null {
    if (!row) return null;
    const first = textOrNull(row.user_fname) || "";
    const last = textOrNull(row.user_lname) || "";
    const full = [first, last].filter(Boolean).join(" ").trim();
    return full || textOrNull(row.user_email);
}

function parseParametersJson(raw: unknown): KpiParametersJson | null {
    if (!raw) return null;
    if (isRecord(raw)) return raw as KpiParametersJson;
    if (typeof raw === "string") {
        try {
            const parsed = JSON.parse(raw);
            return isRecord(parsed) ? (parsed as KpiParametersJson) : null;
        } catch {
            return null;
        }
    }
    return null;
}

export interface LoadedKpiConfigBundle {
    definitionsByKey: Map<string, KpiDefinitionRecord>;
    definitionsById: Map<number, KpiDefinitionRecord>;
    definitions: KpiDefinitionRecord[];
    versionsByKpiId: Map<number, KpiTargetVersionRecord[]>;
    versionsByKey: Map<string, KpiTargetVersionRecord[]>;
    allVersions: KpiTargetVersionRecord[];
    configError: string | null;
}

/**
 * Loads mm_kpi_definitions and mm_kpi_target_versions (plus owner/approver names).
 * If the mm_kpi_* tables have not been migrated yet, returns an explicit configError
 * so dashboards still render live operational actuals with "-" targets + Sonner toast.
 */
export async function loadKpiConfigBundle(signal?: AbortSignal): Promise<LoadedKpiConfigBundle> {
    const empty: LoadedKpiConfigBundle = {
        definitionsByKey: new Map(),
        definitionsById: new Map(),
        definitions: [],
        versionsByKpiId: new Map(),
        versionsByKey: new Map(),
        allVersions: [],
        configError: null,
    };

    const [defsRes, versRes] = await Promise.allSettled([
        fetchDirectusCollection(
            "mm_kpi_definitions",
            "kpi_id,kpi_code,full_name,calculation_key,frequency,owner_user_id,steward_user_id,display_order,status,created_at,created_by,updated_at,updated_by,deleted_at,deleted_by",
            { sort: "display_order,kpi_id" },
            signal
        ),
        fetchDirectusCollection(
            "mm_kpi_target_versions",
            "version_id,kpi_id,version_no,status,target_value,warning_threshold,critical_threshold,baseline_value,sla_hours,parameters_json,effective_from,supersedes_version_id,is_backdated_override,backdate_justification,change_reason,requested_by,approved_by,approved_at,rejected_by,rejected_at,rejection_reason,created_at,created_by,updated_at,updated_by",
            { sort: "-effective_from,-version_no" },
            signal
        ),
    ]);

    if (defsRes.status === "rejected" || versRes.status === "rejected") {
        const msg =
            defsRes.status === "rejected"
                ? defsRes.reason instanceof Error
                    ? defsRes.reason.message
                    : "KPI definitions collection is unavailable."
                : versRes.status === "rejected" && versRes.reason instanceof Error
                  ? versRes.reason.message
                  : "KPI target versions collection is unavailable.";
        return {
            ...empty,
            configError: `KPI Configuration tables not available (${msg}). Displaying live actuals with unconfigured targets.`,
        };
    }

    const rawDefs = defsRes.value;
    const rawVers = versRes.value;

    const userIds: number[] = [];
    for (const d of rawDefs) {
        const o = relationId(d.owner_user_id, ["user_id", "id"]);
        const s = relationId(d.steward_user_id, ["user_id", "id"]);
        if (o) userIds.push(o);
        if (s) userIds.push(s);
    }
    for (const v of rawVers) {
        const r = relationId(v.requested_by, ["user_id", "id"]);
        const a = relationId(v.approved_by, ["user_id", "id"]);
        const j = relationId(v.rejected_by, ["user_id", "id"]);
        if (r) userIds.push(r);
        if (a) userIds.push(a);
        if (j) userIds.push(j);
    }

    const userMap = new Map<number, DirectusRecord>();
    if (userIds.length > 0) {
        try {
            const users = await fetchDirectusByIds(
                "user",
                "user_id",
                userIds,
                "user_id,user_fname,user_lname,user_email",
                signal
            );
            for (const u of users) {
                const uid = relationId(u.user_id, ["user_id", "id"]);
                if (uid) userMap.set(uid, u);
            }
        } catch {
            // Non-fatal: user names degrade to null without hiding KPI config
        }
    }

    const definitions: KpiDefinitionRecord[] = [];
    const definitionsByKey = new Map<string, KpiDefinitionRecord>();
    const definitionsById = new Map<number, KpiDefinitionRecord>();

    for (const row of rawDefs) {
        const kpiId = relationId(row.kpi_id, ["kpi_id", "id"]);
        const calcKey = textOrNull(row.calculation_key);
        const kpiCode = textOrNull(row.kpi_code);
        if (!kpiId || !calcKey || !kpiCode) continue;

        const ownerUserId = relationId(row.owner_user_id, ["user_id", "id"]);
        const stewardUserId = relationId(row.steward_user_id, ["user_id", "id"]);
        const rawStatus = String(row.status ?? "DRAFT").toUpperCase();
        const status: KpiDefinitionStatus =
            rawStatus === "ACTIVE" || rawStatus === "ARCHIVED" ? rawStatus : "DRAFT";

        const def: KpiDefinitionRecord = {
            kpiId,
            kpiCode,
            fullName: textOrNull(row.full_name),
            calculationKey: calcKey,
            frequency: textOrNull(row.frequency),
            ownerUserId,
            ownerName: ownerUserId ? formatUserName(userMap.get(ownerUserId)) : null,
            stewardUserId,
            stewardName: stewardUserId ? formatUserName(userMap.get(stewardUserId)) : null,
            displayOrder: safeNumber(row.display_order, 0),
            status,
            createdAt: String(row.created_at ?? ""),
            createdBy: relationId(row.created_by, ["user_id", "id"]),
            updatedAt: textOrNull(row.updated_at),
            updatedBy: relationId(row.updated_by, ["user_id", "id"]),
            deletedAt: textOrNull(row.deleted_at),
            deletedBy: relationId(row.deleted_by, ["user_id", "id"]),
        };
        definitions.push(def);
        definitionsByKey.set(calcKey, def);
        definitionsById.set(kpiId, def);
    }

    const mappedVersions: KpiTargetVersionRecord[] = [];
    for (const row of rawVers) {
        const versionId = relationId(row.version_id, ["version_id", "id"]);
        const kpiId = relationId(row.kpi_id, ["kpi_id", "id"]);
        const effectiveFrom = textOrNull(row.effective_from)?.slice(0, 10) ?? null;
        if (!versionId || !kpiId || !effectiveFrom) continue;

        const requestedBy = relationId(row.requested_by, ["user_id", "id"]);
        const approvedBy = relationId(row.approved_by, ["user_id", "id"]);
        const rejectedBy = relationId(row.rejected_by, ["user_id", "id"]);
        const rawStatus = String(row.status ?? "DRAFT").toUpperCase();
        const status: KpiTargetVersionStatus =
            rawStatus === "FOR_APPROVAL" ||
            rawStatus === "APPROVED" ||
            rawStatus === "REJECTED" ||
            rawStatus === "SUPERSEDED"
                ? rawStatus
                : "DRAFT";

        mappedVersions.push({
            versionId,
            kpiId,
            versionNo: safeNumber(row.version_no, 1),
            status,
            targetValue: numberOrNull(row.target_value),
            warningThreshold: numberOrNull(row.warning_threshold),
            criticalThreshold: numberOrNull(row.critical_threshold),
            baselineValue: numberOrNull(row.baseline_value),
            slaHours: numberOrNull(row.sla_hours),
            parametersJson: parseParametersJson(row.parameters_json),
            effectiveFrom,
            derivedEffectiveTo: null,
            supersedesVersionId: relationId(row.supersedes_version_id, ["version_id", "id"]),
            isBackdatedOverride: parseBitBoolean(row.is_backdated_override),
            backdateJustification: textOrNull(row.backdate_justification),
            changeReason: String(row.change_reason ?? ""),
            requestedBy,
            requestedByName: requestedBy ? formatUserName(userMap.get(requestedBy)) : null,
            approvedBy,
            approvedByName: approvedBy ? formatUserName(userMap.get(approvedBy)) : null,
            approvedAt: textOrNull(row.approved_at),
            rejectedBy,
            rejectedByName: rejectedBy ? formatUserName(userMap.get(rejectedBy)) : null,
            rejectedAt: textOrNull(row.rejected_at),
            rejectionReason: textOrNull(row.rejection_reason),
            createdAt: String(row.created_at ?? ""),
            createdBy: relationId(row.created_by, ["user_id", "id"]),
            updatedAt: textOrNull(row.updated_at),
            updatedBy: relationId(row.updated_by, ["user_id", "id"]),
        });
    }

    const allVersions = attachDerivedEffectiveEndDates(mappedVersions);
    const versionsByKpiId = new Map<number, KpiTargetVersionRecord[]>();
    const versionsByKey = new Map<string, KpiTargetVersionRecord[]>();

    for (const v of allVersions) {
        const byId = versionsByKpiId.get(v.kpiId) ?? [];
        byId.push(v);
        versionsByKpiId.set(v.kpiId, byId);

        const def = definitionsById.get(v.kpiId);
        if (def) {
            const byKey = versionsByKey.get(def.calculationKey) ?? [];
            byKey.push(v);
            versionsByKey.set(def.calculationKey, byKey);
        }
    }

    return {
        definitionsByKey,
        definitionsById,
        definitions,
        versionsByKpiId,
        versionsByKey,
        allVersions,
        configError: null,
    };
}
