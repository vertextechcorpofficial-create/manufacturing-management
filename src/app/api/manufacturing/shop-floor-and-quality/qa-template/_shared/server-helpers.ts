import { cookies } from "next/headers";
import { isValidTimeZone, nowUtcSql } from "@/lib/datetime";
import { evaluateCompliance } from "@/modules/manufacturing-management/shop-floor-and-quality/qa-template/shared/compliance";
import {
    computeRevisionStatuses,
    getTodayYmdInZone,
} from "@/modules/manufacturing-management/shop-floor-and-quality/qa-template/shared/template-helpers";
import {
    CheckKind,
    ControlTag,
    DefectClass,
    ProductOption,
    ProductTypeOption,
    QAActiveScopeSummary,
    QAInspectionTypeOption,
    QAParameterRecord,
    QARecordFields,
    QARevisionRecord,
    QARevisionScheduleSummary,
    QARevisionSnapshot,
    QASamplingConfig,
    QASectionRecord,
    QAStandardOption,
    QATemplateAggregate,
    QATemplateSavePayload,
    SamplingLevel,
    SamplingMode,
    SpecialCharacteristic,
    StandardCode,
    UnitOption,
} from "@/modules/manufacturing-management/shop-floor-and-quality/qa-template/shared/types";

export const DIRECTUS_URL = (process.env.DIRECTUS_URL || process.env.NEXT_PUBLIC_API_BASE_URL || "").replace(/\/$/, "");
const DIRECTUS_TOKEN = process.env.DIRECTUS_STATIC_TOKEN || "";

export class QAApiError extends Error {
    constructor(
        message: string,
        readonly status: number = 500,
        readonly code?: string,
        readonly meta?: Record<string, unknown>
    ) {
        super(message);
        this.name = "QAApiError";
    }
}

export function directusHeaders(): Record<string, string> {
    const h: Record<string, string> = {
        "Content-Type": "application/json",
    };
    if (DIRECTUS_TOKEN) {
        h["Authorization"] = `Bearer ${DIRECTUS_TOKEN}`;
    }
    return h;
}

function extractDirectusError(payload: unknown, fallback: string): string {
    if (payload && typeof payload === "object") {
        const rec = payload as Record<string, unknown>;
        if (Array.isArray(rec.errors) && rec.errors.length > 0) {
            const first = rec.errors[0];
            if (first && typeof first === "object" && typeof (first as Record<string, unknown>).message === "string") {
                return String((first as Record<string, unknown>).message);
            }
        }
        if (typeof rec.error === "string" && rec.error.trim()) return rec.error.trim();
        if (typeof rec.message === "string" && rec.message.trim()) return rec.message.trim();
    }
    return fallback;
}

export async function directusRequest<T>(
    pathname: string,
    init: RequestInit = {},
    operation = "Directus request"
): Promise<T> {
    if (!DIRECTUS_URL) {
        throw new QAApiError("DIRECTUS_URL is not configured.", 500, "CONFIG_MISSING");
    }

    let response: Response;
    try {
        response = await fetch(`${DIRECTUS_URL}${pathname}`, {
            ...init,
            headers: {
                ...directusHeaders(),
                ...(init.headers || {}),
            },
            cache: "no-store",
        });
    } catch (error) {
        throw new QAApiError(
            `${operation} failed: could not reach Directus (${error instanceof Error ? error.message : String(error)})`,
            502,
            "DIRECTUS_UNREACHABLE"
        );
    }

    const rawText = await response.text();
    let parsed: unknown = null;
    try {
        parsed = rawText ? JSON.parse(rawText) : null;
    } catch {
        parsed = null;
    }

    if (!response.ok) {
        const message = extractDirectusError(parsed, `Directus returned HTTP ${response.status}`);
        throw new QAApiError(`${operation} failed: ${message}`, response.status >= 400 && response.status < 500 ? response.status : 502, "DIRECTUS_ERROR");
    }

    if (parsed && typeof parsed === "object" && "data" in parsed) {
        return (parsed as { data: T }).data;
    }
    return parsed as T;
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
    try {
        const parts = token.split(".");
        if (parts.length < 2) return null;
        const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
        const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
        return JSON.parse(Buffer.from(padded, "base64").toString("utf8")) as Record<string, unknown>;
    } catch {
        return null;
    }
}

export async function resolveAuthenticatedActorId(): Promise<number | null> {
    const cookieStore = await cookies();
    const token = cookieStore.get("vos_mm_access_token")?.value;
    if (!token) return null;

    const springBase = process.env.SPRING_API_BASE_URL?.replace(/\/$/, "");
    if (springBase) {
        try {
            const res = await fetch(`${springBase}/auth/me`, {
                headers: {
                    Authorization: `Bearer ${token}`,
                    Accept: "application/json",
                },
                cache: "no-store",
            });
            if (res.ok) {
                const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
                const userObj = (body && typeof body.data === "object" && body.data ? body.data : body) as Record<string, unknown> | null;
                const id = Number(userObj?.id ?? userObj?.user_id);
                if (Number.isSafeInteger(id) && id > 0) return id;
            }
        } catch {
            // Fall through to JWT claim decoding if Spring auth probe is unreachable
        }
    }

    const payload = decodeJwtPayload(token);
    if (!payload) return null;
    for (const key of ["user_id", "userId", "id", "sub"]) {
        const candidate = Number(payload[key]);
        if (Number.isSafeInteger(candidate) && candidate > 0) return candidate;
    }
    return null;
}

export async function fetchUserNameMap(
    userIds: Array<number | null | undefined>
): Promise<Map<number, string>> {
    const uniqueIds = [...new Set(userIds.filter((id): id is number => typeof id === "number" && Number.isSafeInteger(id) && id > 0))];
    const map = new Map<number, string>();
    if (uniqueIds.length === 0) return map;

    const users = await directusRequest<Record<string, unknown>[]>(
        `/items/user?filter[user_id][_in]=${uniqueIds.join(",")}&fields=user_id,user_fname,user_lname&limit=-1`,
        {},
        "Fetch revision authors"
    );
    for (const u of Array.isArray(users) ? users : []) {
        const uid = Number(u.user_id);
        const fullName = [u.user_fname, u.user_lname].filter(Boolean).join(" ").trim();
        if (Number.isSafeInteger(uid) && fullName) {
            map.set(uid, fullName);
        }
    }
    return map;
}

export async function fetchConfiguredTimeZone(): Promise<string | null> {
    try {
        const rows = await directusRequest<Array<{ setting_key?: string; setting_value?: string }>>(
            `/items/general_setting?filter[setting_key][_in]=time_zone,timezone&limit=5`,
            {},
            "Fetch timezone setting"
        );
        const list = Array.isArray(rows) ? rows : [];
        const preferred = list.find((r) => r.setting_key === "time_zone") || list.find((r) => r.setting_key === "timezone");
        const val = typeof preferred?.setting_value === "string" ? preferred.setting_value.trim() : "";
        return isValidTimeZone(val) ? val : null;
    } catch {
        return null;
    }
}

export function toBool(value: unknown, defaultValue = false): boolean {
    if (value === null || value === undefined) return defaultValue;
    if (typeof value === "boolean") return value;
    if (typeof value === "number") return value !== 0;
    if (typeof value === "string") {
        const v = value.trim().toLowerCase();
        if (v === "1" || v === "true" || v === "yes") return true;
        if (v === "0" || v === "false" || v === "no") return false;
    }
    return defaultValue;
}

export function relationId(value: unknown, keys: string[] = ["id"]): number | null {
    if (value === null || value === undefined || value === "") return null;
    if (typeof value === "object") {
        const obj = value as Record<string, unknown>;
        for (const k of keys) {
            const n = Number(obj[k]);
            if (Number.isSafeInteger(n) && n > 0) return n;
        }
        return null;
    }
    const n = Number(value);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export function nullableNumber(value: unknown): number | null {
    if (value === null || value === undefined || value === "") return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
}

function letterRevisionToNumber(letters: string): number {
    let total = 0;
    for (const ch of letters.toUpperCase()) {
        total = total * 26 + (ch.charCodeAt(0) - 64);
    }
    return total;
}

export function nextRevisionCode(current: string | null | undefined): string {
    const raw = (current || "").trim();
    if (!raw) return "1";
    if (/^\d+$/.test(raw)) {
        return String(Number(raw) + 1);
    }
    if (/^[A-Z]+$/i.test(raw)) {
        return String(letterRevisionToNumber(raw) + 1);
    }
    const trailingNum = /(\d+)$/.exec(raw);
    if (trailingNum) {
        return String(Number(trailingNum[1]) + 1);
    }
    return "2";
}

export function nextDocumentNumber(prefix: string, existingDocNos: Array<string | null | undefined>): string {
    const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`^${escaped}-(\\d+)$`, "i");
    let maxNum = 0;
    for (const docNo of existingDocNos) {
        if (!docNo) continue;
        const match = regex.exec(docNo.trim());
        if (match) {
            const num = Number(match[1]);
            if (Number.isSafeInteger(num) && num > maxNum) {
                maxNum = num;
            }
        }
    }
    return `${prefix}-${String(maxNum + 1).padStart(3, "0")}`;
}

function isDuplicateDocumentNoError(err: unknown): boolean {
    const msg = err instanceof Error ? err.message : String(err ?? "");
    return /duplicate|unique|uq_qit_document_no|already exists/i.test(msg);
}

export async function createTemplateHeaderWithRetry(
    docPrefix: string,
    initialTemplates: Record<string, unknown>[],
    buildBody: (docNo: string) => Record<string, unknown>,
    operation = "Create QA template",
    maxAttempts = 3
): Promise<{ createdTpl: Record<string, unknown>; docNo: string }> {
    let existingList = initialTemplates;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
        if (attempt > 0) {
            const fresh = await directusRequest<Record<string, unknown>[]>(
                "/items/quality_inspection_templates?fields=template_id,document_no&limit=-1",
                {},
                "Re-fetch document numbers"
            );
            existingList = Array.isArray(fresh) ? fresh : [];
        }
        const docNo = nextDocumentNumber(
            docPrefix,
            existingList.map((r) => (r.document_no ? String(r.document_no) : null))
        );
        try {
            const createdTpl = await directusRequest<Record<string, unknown>>(
                "/items/quality_inspection_templates",
                {
                    method: "POST",
                    body: JSON.stringify(buildBody(docNo)),
                },
                operation
            );
            return { createdTpl, docNo };
        } catch (err) {
            if (attempt < maxAttempts - 1 && isDuplicateDocumentNoError(err)) {
                continue;
            }
            throw err;
        }
    }
    throw new QAApiError("Could not assign a unique document number after multiple retries.", 409, "DOCUMENT_NO_CONFLICT");
}

export async function duplicateTemplateRecord(sourceId: number): Promise<{
    template: QATemplateAggregate;
    active: boolean;
}> {
    let createdTemplateId: number | null = null;
    try {
        const actorId = await resolveAuthenticatedActorId();
        const nowUtc = requireUtcNow();

        const [
            sourceTpl,
            allTemplates,
            typesRaw,
            sourceStandards,
            sourceSections,
            sourceParams,
            productTypesRaw,
            productsRaw,
        ] = await Promise.all([
            directusRequest<Record<string, unknown>>(`/items/quality_inspection_templates/${sourceId}`, {}, "Fetch source template"),
            directusRequest<Record<string, unknown>[]>("/items/quality_inspection_templates?fields=template_id,document_no&limit=-1", {}, "Fetch document numbers"),
            directusRequest<Record<string, unknown>[]>("/items/quality_inspection_types?limit=-1", {}, "Fetch inspection types"),
            directusRequest<Record<string, unknown>[]>(
                `/items/quality_inspection_template_standards?filter[template_id][_eq]=${sourceId}&limit=-1`,
                {},
                "Fetch source standards"
            ),
            directusRequest<Record<string, unknown>[]>(
                `/items/quality_inspection_sections?filter[template_id][_eq]=${sourceId}&limit=-1`,
                {},
                "Fetch source sections"
            ),
            directusRequest<Record<string, unknown>[]>(
                `/items/quality_inspection_parameters?filter[template_id][_eq]=${sourceId}&limit=-1`,
                {},
                "Fetch source parameters"
            ),
            directusRequest<Record<string, unknown>[]>("/items/product_type?limit=-1", {}, "Fetch product types"),
            directusRequest<Record<string, unknown>[]>("/items/products?fields=product_id,description&limit=-1", {}, "Fetch products"),
        ]);

        const types = normalizeInspectionTypes(Array.isArray(typesRaw) ? typesRaw : []);
        const productTypes = normalizeProductTypes(Array.isArray(productTypesRaw) ? productTypesRaw : []);
        const productTypeMap = new Map(productTypes.map((pt) => [pt.id, pt.name]));
        const productMap = buildProductDescriptionMap(Array.isArray(productsRaw) ? productsRaw : []);

        const sourceAgg = assembleTemplateAggregate(
            sourceTpl,
            Array.isArray(sourceStandards) ? sourceStandards : [],
            Array.isArray(sourceSections) ? sourceSections : [],
            Array.isArray(sourceParams) ? sourceParams : [],
            productTypeMap,
            productMap
        );

        await assertUniqueActiveScope({
            inspectionType: sourceAgg.inspection_type,
            productTypeId: sourceAgg.product_type_id,
            productId: sourceAgg.product_id,
        });

        const matchedType = types.find((t) => t.type_code === sourceAgg.inspection_type);
        const docPrefix = matchedType?.doc_prefix || "QF";

        // Step 1: Create cloned header with concurrent document_no retry
        const { createdTpl, docNo: newDocNo } = await createTemplateHeaderWithRetry(
            docPrefix,
            Array.isArray(allTemplates) ? allTemplates : [],
            (candidateDocNo) => ({
                document_no: candidateDocNo,
                revision: "1",
                current_revision_id: null,
                template_name: `${sourceAgg.template_name || "Untitled template"} (copy)`,
                description: sourceAgg.description,
                inspection_category: sourceAgg.inspection_category,
                inspection_type: sourceAgg.inspection_type,
                effective_date: sourceAgg.effective_date,
                product_type_id: sourceAgg.product_type_id,
                product_id: sourceAgg.product_id,
                drawing_ref: sourceAgg.drawing_ref,
                control_plan_ref: sourceAgg.control_plan_ref,
                retention_period: sourceAgg.retention_period,
                sampling_mode: sourceAgg.sampling.sampling_mode,
                sampling_level: sourceAgg.sampling.sampling_level,
                fixed_sample_size: sourceAgg.sampling.fixed_sample_size,
                aql_critical: sourceAgg.sampling.aql_critical,
                aql_major: sourceAgg.sampling.aql_major,
                aql_minor: sourceAgg.sampling.aql_minor,
                ...sourceAgg.record_fields,
                is_active: 1,
                created_at: nowUtc,
                created_by: actorId,
                updated_at: nowUtc,
                updated_by: actorId,
            }),
            "Create duplicated QA template"
        );

        createdTemplateId = Number(createdTpl.template_id);
        const dupTemplateId = createdTemplateId;

        // Step 2: Standards (bounded parallel; default legacy empty standards to ISO 9001)
        const standardsToClone = sourceAgg.standards.length > 0 ? sourceAgg.standards : ["9001"];
        const createdStdRows = await runWithConcurrency(standardsToClone, 5, (stdCode) =>
            directusRequest<Record<string, unknown>>(
                "/items/quality_inspection_template_standards",
                {
                    method: "POST",
                    body: JSON.stringify({
                        template_id: dupTemplateId,
                        standard_code: stdCode,
                        is_active: 1,
                        created_at: nowUtc,
                        updated_at: nowUtc,
                    }),
                },
                "Clone template standard"
            )
        );

        // Step 3: Sections (bounded parallel)
        const createdSecRows = await runWithConcurrency(sourceAgg.sections, 5, (sec, sIdx) =>
            directusRequest<Record<string, unknown>>(
                "/items/quality_inspection_sections",
                {
                    method: "POST",
                    body: JSON.stringify({
                        template_id: dupTemplateId,
                        section_title: sec.section_title,
                        sequence_order: sIdx + 1,
                        is_active: 1,
                        created_at: nowUtc,
                        updated_at: nowUtc,
                    }),
                },
                "Clone template section"
            )
        );

        // Step 4: Parameters (bounded parallel)
        const cloneParamTasks = sourceAgg.sections.flatMap((sec, sIdx) => {
            const newSectionId = Number(createdSecRows[sIdx].section_id);
            return sec.parameters.map((p, pIdx) => ({ newSectionId, p, pIdx }));
        });
        const createdParamRows = await runWithConcurrency(cloneParamTasks, 5, ({ newSectionId, p, pIdx }) =>
            directusRequest<Record<string, unknown>>(
                "/items/quality_inspection_parameters",
                {
                    method: "POST",
                    body: JSON.stringify({
                        template_id: dupTemplateId,
                        section_id: newSectionId,
                        sequence_order: pIdx + 1,
                        test_name: p.test_name,
                        specification: p.specification,
                        measurement_method: p.measurement_method || null,
                        defect_class: p.defect_class,
                        check_kind: p.check_kind,
                        special_characteristic: p.special_characteristic || null,
                        control_tag: p.control_tag || null,
                        reaction_plan: p.reaction_plan || null,
                        test_type: p.check_kind === "Measured" ? "Numeric" : "Pass/Fail",
                        min_value: p.check_kind === "Attribute" ? null : p.min_value,
                        max_value: p.check_kind === "Attribute" ? null : p.max_value,
                        target_value: p.check_kind === "Attribute" ? p.specification.slice(0, 255) : p.target_value,
                        uom_id: p.check_kind === "Attribute" ? null : p.uom_id,
                        is_critical: p.defect_class === "Critical" ? 1 : 0,
                        is_active: 1,
                        created_at: nowUtc,
                        updated_at: nowUtc,
                        updated_by: actorId,
                    }),
                },
                "Clone template parameter"
            )
        );

        const assembled = assembleTemplateAggregate(
            createdTpl,
            createdStdRows,
            createdSecRows,
            createdParamRows,
            productTypeMap,
            productMap
        );

        const duplicateCompliancePercent = computeAggregateComplianceScore(assembled);
        const dupSnapshot = buildRevisionSnapshot(assembled);

        // Step 5: Immutable Rev 1 snapshot
        const createdRev = await directusRequest<Record<string, unknown>>(
            "/items/quality_inspection_template_revisions",
            {
                method: "POST",
                body: JSON.stringify({
                    template_id: dupTemplateId,
                    document_no: newDocNo,
                    revision_code: "1",
                    effective_date: assembled.effective_date,
                    change_summary: `Duplicated from ${sourceAgg.document_no || `Template #${sourceId}`} Rev ${sourceAgg.revision}`,
                    compliance_score: duplicateCompliancePercent,
                    snapshot_json: dupSnapshot,
                    saved_by: actorId,
                    saved_at: nowUtc,
                }),
            },
            "Create initial revision for duplicate"
        );
        const newRevisionId = relationId(createdRev.revision_id, ["revision_id", "id"]);

        // Step 6: Commit pointer last
        const finalizedTpl = await directusRequest<Record<string, unknown>>(
            `/items/quality_inspection_templates/${dupTemplateId}`,
            {
                method: "PATCH",
                body: JSON.stringify({
                    current_revision_id: newRevisionId,
                }),
            },
            "Finalize duplicated template revision pointer"
        );

        let authorName: string | null = null;
        if (actorId) {
            try {
                const nameMap = await fetchUserNameMap([actorId]);
                authorName = nameMap.get(actorId) || null;
            } catch {
                authorName = null;
            }
        }

        const revRecord: QARevisionRecord = {
            revision_id: Number(createdRev.revision_id),
            template_id: dupTemplateId,
            document_no: newDocNo,
            revision_code: "1",
            effective_date: assembled.effective_date,
            change_summary: `Duplicated from ${sourceAgg.document_no || `Template #${sourceId}`} Rev ${sourceAgg.revision}`,
            compliance_score: duplicateCompliancePercent,
            saved_by: actorId,
            saved_by_name: authorName,
            saved_at: nowUtc,
            snapshot_json: dupSnapshot,
        };

        const result = assembleTemplateAggregate(
            finalizedTpl,
            createdStdRows,
            createdSecRows,
            createdParamRows,
            productTypeMap,
            productMap,
            [revRecord]
        );

        return {
            template: result,
            active: toBool(finalizedTpl.is_active, true),
        };
    } catch (error) {
        if (createdTemplateId !== null) {
            try {
                await directusRequest(
                    `/items/quality_inspection_templates/${createdTemplateId}`,
                    {
                        method: "PATCH",
                        body: JSON.stringify({
                            is_active: 0,
                            updated_at: requireUtcNow(),
                        }),
                    },
                    "Compensating archive for partial duplicate"
                );
            } catch {
                // Best-effort compensation
            }
        }
        throw error;
    }
}

export function normalizeInspectionTypes(rows: Record<string, unknown>[]): QAInspectionTypeOption[] {
    return rows
        .map((r) => ({
            type_code: String(r.type_code || ""),
            category_code: String(r.category_code || "production"),
            category_label: String(r.category_label || "Production"),
            type_name: String(r.type_name || r.type_code || ""),
            short_label: String(r.short_label || r.type_code || ""),
            doc_prefix: String(r.doc_prefix || "QF"),
            source_module: String(r.source_module || "job_order"),
            default_sampling_mode: (r.default_sampling_mode === "fixed" ? "fixed" : "iso_2859_1") as SamplingMode,
            sort_order: Number(r.sort_order ?? 1),
            is_active: toBool(r.is_active, true),
        }))
        .filter((r) => r.type_code && r.is_active)
        .sort((a, b) => a.sort_order - b.sort_order);
}

export function normalizeStandards(rows: Record<string, unknown>[]): QAStandardOption[] {
    return rows
        .map((r) => ({
            standard_code: String(r.standard_code || ""),
            standard_name: String(r.standard_name || r.standard_code || ""),
            description: r.description ? String(r.description) : null,
            sort_order: Number(r.sort_order ?? 1),
            is_active: toBool(r.is_active, true),
        }))
        .filter((r) => r.standard_code && r.standard_code !== "16949" && r.is_active)
        .sort((a, b) => a.sort_order - b.sort_order);
}

export function normalizeProductTypes(rows: Record<string, unknown>[]): ProductTypeOption[] {
    return rows
        .map((r) => ({
            id: Number(r.id),
            name: String(r.name || "").trim(),
        }))
        .filter((r) => Number.isSafeInteger(r.id) && r.id > 0 && r.name)
        .sort((a, b) => a.name.localeCompare(b.name));
}

export function resolveEffectiveProductTypeMap(rows: Record<string, unknown>[]): Map<number, number | null> {
    const rawTypeById = new Map<number, number | null>();
    const parentById = new Map<number, number | null>();

    for (const r of rows) {
        const id = Number(r.product_id);
        if (!Number.isSafeInteger(id) || id <= 0) continue;
        rawTypeById.set(id, relationId(r.product_type, ["id"]));
        parentById.set(id, relationId(r.parent_id, ["product_id", "id"]));
    }

    const effective = new Map<number, number | null>();
    for (const [id, ownType] of rawTypeById.entries()) {
        if (ownType !== null) {
            effective.set(id, ownType);
        } else {
            const parentId = parentById.get(id) ?? null;
            effective.set(id, parentId !== null ? rawTypeById.get(parentId) ?? null : null);
        }
    }
    return effective;
}

export function normalizeProducts(rows: Record<string, unknown>[]): ProductOption[] {
    const effectiveTypes = resolveEffectiveProductTypeMap(rows);
    return rows
        .filter((r) => toBool(r.isActive, true))
        .map((r) => {
            const productId = Number(r.product_id);
            return {
                product_id: productId,
                product_name: String(r.product_name || "").trim(),
                description: r.description ? String(r.description).trim() : null,
                product_code: r.product_code ? String(r.product_code) : null,
                product_type: effectiveTypes.get(productId) ?? relationId(r.product_type, ["id"]),
            };
        })
        .filter((r) => Number.isSafeInteger(r.product_id) && r.product_id > 0 && Boolean(r.description || r.product_name))
        .sort((a, b) => (a.description || "-").localeCompare(b.description || "-"));
}

export function validateProductBelongsToType(
    productId: number | null,
    productTypeId: number,
    productsRaw: Record<string, unknown>[]
): void {
    if (productId === null) return;
    const effectiveTypes = resolveEffectiveProductTypeMap(productsRaw);
    if (!effectiveTypes.has(productId)) {
        throw new QAApiError("Selected product was not found.", 400, "VALIDATION_ERROR");
    }
    const resolvedType = effectiveTypes.get(productId) ?? null;
    if (resolvedType !== null && resolvedType !== productTypeId) {
        throw new QAApiError(
            "Selected product does not belong to the chosen product type. Choose a matching product or product type.",
            400,
            "VALIDATION_ERROR"
        );
    }
}

export function normalizeActiveScopes(rows: Record<string, unknown>[]): QAActiveScopeSummary[] {
    return rows
        .filter((r) => toBool(r.is_active, true))
        .map((r) => {
            const inspectionType =
                typeof r.inspection_type === "object" && r.inspection_type !== null
                    ? String((r.inspection_type as Record<string, unknown>).type_code || "fqc")
                    : String(r.inspection_type || "fqc");
            return {
                template_id: Number(r.template_id),
                document_no: r.document_no ? String(r.document_no) : null,
                template_name: String(r.template_name || ""),
                revision: String(r.revision || "1"),
                inspection_type: inspectionType,
                product_type_id: relationId(r.product_type_id, ["id"]),
                product_id: relationId(r.product_id, ["product_id", "id"]),
                effective_date: r.effective_date ? String(r.effective_date).slice(0, 10) : null,
            };
        })
        .filter((r) => Number.isSafeInteger(r.template_id) && r.template_id > 0);
}

export async function assertUniqueActiveScope(params: {
    inspectionType: string;
    productTypeId: number | null;
    productId: number | null;
    excludeTemplateId?: number | null;
}): Promise<void> {
    if (params.productTypeId === null) return;
    const activeRows = await directusRequest<Record<string, unknown>[]>(
        "/items/quality_inspection_templates?filter[is_active][_eq]=1&fields=template_id,document_no,template_name,revision,inspection_type,product_type_id,product_id,effective_date,is_active&limit=-1",
        {},
        "Verify unique active template scope"
    );
    const scopes = normalizeActiveScopes(Array.isArray(activeRows) ? activeRows : []);
    const conflict = scopes.find(
        (s) =>
            s.template_id !== (params.excludeTemplateId ?? null) &&
            s.inspection_type === params.inspectionType &&
            s.product_type_id === params.productTypeId &&
            s.product_id === params.productId
    );
    if (conflict) {
        const docLabel = conflict.document_no || `Template #${conflict.template_id}`;
        const titleLabel = conflict.template_name ? ` (${conflict.template_name}, Rev ${conflict.revision})` : ` (Rev ${conflict.revision})`;
        throw new QAApiError(
            `An active template already covers this exact Inspection Type, Product Type, and Product scope: ${docLabel}${titleLabel}. Archive the existing template first or choose a different scope.`,
            409,
            "DUPLICATE_ACTIVE_SCOPE",
            {
                conflict_template_id: conflict.template_id,
                conflict_document_no: conflict.document_no,
                conflict_template_name: conflict.template_name,
                conflict_revision: conflict.revision,
            }
        );
    }
}

export function assertEffectiveDateValid(
    effectiveDate: string,
    previousEffectiveDate: string | null,
    timeZone: string | null
): void {
    const trimmed = effectiveDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        throw new QAApiError("Effective date is required (YYYY-MM-DD).", 400, "VALIDATION_ERROR");
    }
    const todayYmd = getTodayYmdInZone(timeZone);
    if (trimmed < todayYmd) {
        throw new QAApiError(
            `Effective date must be today (${todayYmd}) or later.`,
            400,
            "VALIDATION_ERROR"
        );
    }
    const prev = (previousEffectiveDate || "").trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(prev) && trimmed < prev) {
        throw new QAApiError(
            `Effective date cannot be earlier than the previous revision's effective date (${prev}).`,
            400,
            "VALIDATION_ERROR"
        );
    }
}

export interface ResolvedInspectionTemplateResult {
    matched: boolean;
    resolution_tier: "product_specific" | "product_type_default" | "none";
    evaluated_date: string;
    timeZone: string | null;
    template: {
        template_id: number;
        document_no: string | null;
        revision_id: number;
        revision_code: string;
        effective_date: string | null;
        template_name: string;
        inspection_category: string;
        inspection_type: string;
        product_type_id: number | null;
        product_id: number | null;
        snapshot_json: QARevisionSnapshot | null;
    } | null;
}

export async function resolveEffectiveInspectionTemplate(params: {
    inspectionType: string;
    productId: number | null;
    productTypeId: number | null;
}): Promise<ResolvedInspectionTemplateResult> {
    const [templatesRaw, revisionsRaw, productsRaw, timeZone] = await Promise.all([
        directusRequest<Record<string, unknown>[]>(
            `/items/quality_inspection_templates?filter[is_active][_eq]=1&filter[inspection_type][_eq]=${encodeURIComponent(params.inspectionType)}&limit=-1`,
            {},
            "Fetch active templates for lookup"
        ),
        directusRequest<Record<string, unknown>[]>(
            "/items/quality_inspection_template_revisions?fields=revision_id,template_id,document_no,revision_code,effective_date,snapshot_json&sort=-revision_id&limit=-1",
            {},
            "Fetch template revisions for lookup"
        ),
        params.productId !== null && params.productTypeId === null
            ? directusRequest<Record<string, unknown>[]>(
                  "/items/products?fields=product_id,product_type,parent_id&limit=-1",
                  {},
                  "Resolve product type for lookup"
              )
            : Promise.resolve([] as Record<string, unknown>[]),
        fetchConfiguredTimeZone(),
    ]);

    const todayYmd = getTodayYmdInZone(timeZone);
    let resolvedProductTypeId = params.productTypeId;
    if (resolvedProductTypeId === null && params.productId !== null) {
        const effectiveMap = resolveEffectiveProductTypeMap(Array.isArray(productsRaw) ? productsRaw : []);
        resolvedProductTypeId = effectiveMap.get(params.productId) ?? null;
    }

    const revsByTemplateId = new Map<
        number,
        Array<{
            revision_id: number;
            revision_code: string;
            effective_date: string | null;
            document_no: string | null;
            snapshot_json: QARevisionSnapshot | null;
        }>
    >();

    for (const r of Array.isArray(revisionsRaw) ? revisionsRaw : []) {
        const tid = relationId(r.template_id, ["template_id", "id"]);
        const rid = relationId(r.revision_id, ["revision_id", "id"]);
        if (!tid || !rid) continue;
        const list = revsByTemplateId.get(tid) || [];
        list.push({
            revision_id: rid,
            revision_code: String(r.revision_code || "1"),
            effective_date: r.effective_date ? String(r.effective_date).slice(0, 10) : null,
            document_no: r.document_no ? String(r.document_no) : null,
            snapshot_json: parseSnapshotJson(r.snapshot_json),
        });
        revsByTemplateId.set(tid, list);
    }

    const activeTemplates = (Array.isArray(templatesRaw) ? templatesRaw : []).filter((t) => toBool(t.is_active, true));

    const findEffectiveCandidate = (
        predicate: (tplProductTypeId: number | null, tplProductId: number | null) => boolean
    ): ResolvedInspectionTemplateResult["template"] => {
        const matches: Array<{
            tpl: Record<string, unknown>;
            activeRev: {
                revision_id: number;
                revision_code: string;
                effective_date: string | null;
                document_no: string | null;
                snapshot_json: QARevisionSnapshot | null;
            };
        }> = [];

        for (const tpl of activeTemplates) {
            const tplId = relationId(tpl.template_id, ["template_id", "id"]);
            if (!tplId) continue;
            const tplProductTypeId = relationId(tpl.product_type_id, ["id"]);
            const tplProductId = relationId(tpl.product_id, ["product_id", "id"]);
            if (!predicate(tplProductTypeId, tplProductId)) continue;

            const tplRevs = revsByTemplateId.get(tplId) || [];
            if (tplRevs.length === 0) continue;

            const lifecycle = computeRevisionStatuses(tplRevs, true, timeZone);
            // Strictly require an effective active revision (never Scheduled, never Obsolete)
            if (!lifecycle.activeRevision) continue;

            matches.push({ tpl, activeRev: lifecycle.activeRevision });
        }

        if (matches.length === 0) return null;

        // Deterministic tie-breaker if legacy duplicates exist: newest effective date, then lowest template_id
        matches.sort((a, b) => {
            const effCmp = (b.activeRev.effective_date || "").localeCompare(a.activeRev.effective_date || "");
            if (effCmp !== 0) return effCmp;
            return Number(a.tpl.template_id) - Number(b.tpl.template_id);
        });

        const winner = matches[0];
        const snap = winner.activeRev.snapshot_json;
        const tplId = Number(winner.tpl.template_id);
        return {
            template_id: tplId,
            document_no: winner.activeRev.document_no || (winner.tpl.document_no ? String(winner.tpl.document_no) : null),
            revision_id: winner.activeRev.revision_id,
            revision_code: winner.activeRev.revision_code,
            effective_date: winner.activeRev.effective_date,
            template_name: String(snap?.template_name || winner.tpl.template_name || ""),
            inspection_category: String(snap?.inspection_category || winner.tpl.inspection_category || "production"),
            inspection_type: String(snap?.inspection_type || params.inspectionType),
            product_type_id: relationId(winner.tpl.product_type_id, ["id"]),
            product_id: relationId(winner.tpl.product_id, ["product_id", "id"]),
            snapshot_json: snap,
        };
    };

    // Priority 1: Exact product-specific active template
    if (params.productId !== null) {
        const productMatch = findEffectiveCandidate((_, tplProdId) => tplProdId === params.productId);
        if (productMatch) {
            return {
                matched: true,
                resolution_tier: "product_specific",
                evaluated_date: todayYmd,
                timeZone,
                template: productMatch,
            };
        }
    }

    // Priority 2: Type-wide active template fallback (product_id IS NULL)
    if (resolvedProductTypeId !== null) {
        const typeMatch = findEffectiveCandidate(
            (tplPtId, tplProdId) => tplPtId === resolvedProductTypeId && tplProdId === null
        );
        if (typeMatch) {
            return {
                matched: true,
                resolution_tier: "product_type_default",
                evaluated_date: todayYmd,
                timeZone,
                template: typeMatch,
            };
        }
    }

    return {
        matched: false,
        resolution_tier: "none",
        evaluated_date: todayYmd,
        timeZone,
        template: null,
    };
}

export function computeAggregateComplianceScore(agg: QATemplateAggregate): number {
    const report = evaluateCompliance({
        template_name: agg.template_name,
        effective_date: agg.effective_date,
        retention_period: agg.retention_period,
        control_plan_ref: agg.control_plan_ref,
        standards: agg.standards.length > 0 ? agg.standards : ["9001"],
        record_fields: agg.record_fields,
        parameters: agg.sections.flatMap((s) =>
            s.parameters.map((p) => ({
                id: String(p.parameter_id),
                specification: p.specification,
                measurement_method: p.measurement_method,
                defect_class: p.defect_class,
                special_characteristic: p.special_characteristic,
                control_tag: p.control_tag,
                reaction_plan: p.reaction_plan,
            }))
        ),
    });
    return report.percent;
}

export async function runWithConcurrency<T, R>(
    items: T[],
    concurrency: number,
    worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
    if (items.length === 0) return [];
    const limit = Math.max(1, Math.min(concurrency, items.length));
    const results = new Array<R>(items.length);
    let nextIndex = 0;

    async function runWorker(): Promise<void> {
        while (true) {
            const idx = nextIndex++;
            if (idx >= items.length) return;
            results[idx] = await worker(items[idx], idx);
        }
    }

    await Promise.all(Array.from({ length: limit }, () => runWorker()));
    return results;
}

export function normalizeUnits(rows: Record<string, unknown>[]): UnitOption[] {
    return rows
        .map((r) => ({
            unit_id: Number(r.unit_id),
            unit_name: String(r.unit_name || "").trim(),
            unit_shortcut: String(r.unit_shortcut || r.unit_name || "").trim(),
        }))
        .filter((r) => Number.isSafeInteger(r.unit_id) && r.unit_id > 0 && r.unit_shortcut)
        .sort((a, b) => a.unit_shortcut.localeCompare(b.unit_shortcut));
}

export function assembleTemplateAggregate(
    tpl: Record<string, unknown>,
    templateStandards: Record<string, unknown>[],
    sections: Record<string, unknown>[],
    parameters: Record<string, unknown>[],
    productTypeMap: Map<number, string>,
    productMap: Map<number, string>,
    revisions?: QARevisionRecord[],
    revisionSummaries?: QARevisionScheduleSummary[]
): QATemplateAggregate {
    const templateId = Number(tpl.template_id);
    const productTypeId = relationId(tpl.product_type_id, ["id"]);
    const productId = relationId(tpl.product_id, ["product_id", "id"]);

    const activeStandards: StandardCode[] = templateStandards
        .filter((s) => relationId(s.template_id, ["template_id", "id"]) === templateId && toBool(s.is_active, true))
        .map((s) => {
            if (typeof s.standard_code === "object" && s.standard_code !== null) {
                return String((s.standard_code as Record<string, unknown>).standard_code || "");
            }
            return String(s.standard_code || "");
        })
        .filter((code) => Boolean(code) && code !== "16949");

    const activeParams: QAParameterRecord[] = parameters
        .filter((p) => relationId(p.template_id, ["template_id", "id"]) === templateId && toBool(p.is_active, true))
        .map((p) => {
            const defectClassRaw = String(p.defect_class || (toBool(p.is_critical, false) ? "Critical" : "Major"));
            const defectClass: DefectClass =
                defectClassRaw === "Critical" || defectClassRaw === "Minor" ? defectClassRaw : "Major";
            const checkKindRaw = String(p.check_kind || (p.test_type === "Numeric" ? "Measured" : "Attribute"));
            const checkKind: CheckKind = checkKindRaw === "Attribute" ? "Attribute" : "Measured";
            const scRaw = p.special_characteristic ? String(p.special_characteristic) : "";
            const specialCharacteristic: SpecialCharacteristic =
                scRaw === "SC" || scRaw === "CC" ? scRaw : "";
            const tagRaw = p.control_tag ? String(p.control_tag) : "";
            const controlTag: ControlTag =
                tagRaw === "CCP" || tagRaw === "OPRP" ? tagRaw : "";

            return {
                parameter_id: Number(p.parameter_id),
                template_id: templateId,
                section_id: relationId(p.section_id, ["section_id", "id"]),
                sequence_order: Number(p.sequence_order ?? 1),
                test_name: String(p.test_name || ""),
                specification: String(p.specification ?? p.target_value ?? ""),
                measurement_method: String(p.measurement_method || ""),
                defect_class: defectClass,
                check_kind: checkKind,
                special_characteristic: specialCharacteristic,
                control_tag: controlTag,
                reaction_plan: String(p.reaction_plan || ""),
                test_type: (p.test_type === "Pass/Fail" || p.test_type === "Text" ? p.test_type : "Numeric") as "Numeric" | "Pass/Fail" | "Text",
                min_value: nullableNumber(p.min_value),
                max_value: nullableNumber(p.max_value),
                target_value: p.target_value !== null && p.target_value !== undefined ? String(p.target_value) : null,
                uom_id: relationId(p.uom_id, ["unit_id", "id"]),
                is_critical: toBool(p.is_critical, defectClass === "Critical"),
                is_active: true,
            };
        })
        .sort((a, b) => a.sequence_order - b.sequence_order || a.parameter_id - b.parameter_id);

    const activeSections: QASectionRecord[] = sections
        .filter((s) => relationId(s.template_id, ["template_id", "id"]) === templateId && toBool(s.is_active, true))
        .map((s) => {
            const sectionId = Number(s.section_id);
            return {
                section_id: sectionId,
                template_id: templateId,
                section_title: String(s.section_title || "General"),
                sequence_order: Number(s.sequence_order ?? 1),
                is_active: true,
                parameters: activeParams.filter((p) => p.section_id === sectionId),
            };
        })
        .sort((a, b) => a.sequence_order - b.sequence_order || a.section_id - b.section_id);

    const linkedSectionIds = new Set(activeSections.map((s) => s.section_id));
    const orphanParams = activeParams.filter((p) => !p.section_id || !linkedSectionIds.has(p.section_id));
    if (orphanParams.length > 0) {
        activeSections.push({
            section_id: 0,
            template_id: templateId,
            section_title: "General",
            sequence_order: activeSections.length + 1,
            is_active: true,
            parameters: orphanParams,
        });
    }

    const inspectionType =
        typeof tpl.inspection_type === "object" && tpl.inspection_type !== null
            ? String((tpl.inspection_type as Record<string, unknown>).type_code || "fqc")
            : String(tpl.inspection_type || "fqc");

    const samplingLevelRaw = String(tpl.sampling_level || "II");
    const samplingLevel: SamplingLevel =
        samplingLevelRaw === "I" || samplingLevelRaw === "III" ? samplingLevelRaw : "II";

    const sampling: QASamplingConfig = {
        sampling_mode: (tpl.sampling_mode === "fixed" ? "fixed" : "iso_2859_1") as SamplingMode,
        sampling_level: samplingLevel,
        fixed_sample_size: Math.max(1, Number(tpl.fixed_sample_size ?? 5) || 5),
        aql_critical: String(tpl.aql_critical || "100"),
        aql_major: String(tpl.aql_major || "1.0"),
        aql_minor: String(tpl.aql_minor || "2.5"),
    };

    const record_fields: QARecordFields = {
        rec_lot: toBool(tpl.rec_lot, true),
        rec_qty: toBool(tpl.rec_qty, true),
        rec_source_ref: toBool(tpl.rec_source_ref, false),
        rec_gauge: toBool(tpl.rec_gauge, false),
        rec_inspector: toBool(tpl.rec_inspector, true),
        rec_approver: toBool(tpl.rec_approver, false),
        rec_disposition: toBool(tpl.rec_disposition, true),
        rec_ncr: toBool(tpl.rec_ncr, false),
        rec_car: toBool(tpl.rec_car, false),
        rec_special_char: toBool(tpl.rec_special_char, true),
    };

    return {
        template_id: templateId,
        document_no: tpl.document_no ? String(tpl.document_no) : null,
        revision: String(tpl.revision || "1"),
        current_revision_id: relationId(tpl.current_revision_id, ["revision_id", "id"]),
        template_name: String(tpl.template_name || ""),
        description: tpl.description ? String(tpl.description) : null,
        inspection_category: String(tpl.inspection_category || (inspectionType === "iqc" ? "receiving" : "production")),
        inspection_type: inspectionType,
        effective_date: tpl.effective_date ? String(tpl.effective_date).slice(0, 10) : null,
        product_type_id: productTypeId,
        product_type_name: productTypeId ? productTypeMap.get(productTypeId) || null : null,
        product_id: productId,
        product_name: productId ? productMap.get(productId) || null : null,
        drawing_ref: tpl.drawing_ref ? String(tpl.drawing_ref) : null,
        control_plan_ref: tpl.control_plan_ref ? String(tpl.control_plan_ref) : null,
        retention_period: tpl.retention_period ? String(tpl.retention_period) : null,
        is_active: toBool(tpl.is_active, true),
        created_at: tpl.created_at ? String(tpl.created_at) : null,
        created_by: relationId(tpl.created_by, ["user_id", "id"]),
        updated_at: tpl.updated_at ? String(tpl.updated_at) : null,
        updated_by: relationId(tpl.updated_by, ["user_id", "id"]),
        sampling,
        record_fields,
        standards: activeStandards,
        sections: activeSections,
        ...(revisions !== undefined ? { revisions } : {}),
        ...(revisionSummaries !== undefined ? { revision_summaries: revisionSummaries } : {}),
    };
}

function cleanStr(value: string | null | undefined): string {
    return (value || "").trim();
}

export function canonicalSignatureFromAggregate(agg: QATemplateAggregate): string {
    return JSON.stringify({
        inspection_category: agg.inspection_category,
        inspection_type: agg.inspection_type,
        template_name: cleanStr(agg.template_name),
        description: cleanStr(agg.description),
        effective_date: cleanStr(agg.effective_date),
        product_type_id: agg.product_type_id ?? null,
        product_id: agg.product_id ?? null,
        drawing_ref: cleanStr(agg.drawing_ref),
        control_plan_ref: cleanStr(agg.control_plan_ref),
        retention_period: cleanStr(agg.retention_period),
        standards: [...new Set(agg.standards)].sort(),
        sampling: {
            sampling_mode: agg.sampling.sampling_mode,
            sampling_level: agg.sampling.sampling_level,
            fixed_sample_size: Number(agg.sampling.fixed_sample_size),
            aql_critical: String(agg.sampling.aql_critical),
            aql_major: String(agg.sampling.aql_major),
            aql_minor: String(agg.sampling.aql_minor),
        },
        record_fields: agg.record_fields,
        sections: agg.sections.map((s) => ({
            section_title: cleanStr(s.section_title),
            parameters: s.parameters.map((p) => ({
                test_name: cleanStr(p.test_name),
                specification: cleanStr(p.specification),
                measurement_method: cleanStr(p.measurement_method),
                defect_class: p.defect_class,
                check_kind: p.check_kind,
                special_characteristic: cleanStr(p.special_characteristic),
                control_tag: cleanStr(p.control_tag),
                reaction_plan: cleanStr(p.reaction_plan),
                min_value: p.min_value ?? null,
                max_value: p.max_value ?? null,
                uom_id: p.uom_id ?? null,
            })),
        })),
    });
}

export function canonicalSignatureFromPayload(payload: QATemplateSavePayload): string {
    return JSON.stringify({
        inspection_category: payload.inspection_category,
        inspection_type: payload.inspection_type,
        template_name: cleanStr(payload.template_name),
        description: cleanStr(payload.description),
        effective_date: cleanStr(payload.effective_date),
        product_type_id: payload.product_type_id ?? null,
        product_id: payload.product_id ?? null,
        drawing_ref: cleanStr(payload.drawing_ref),
        control_plan_ref: cleanStr(payload.control_plan_ref),
        retention_period: cleanStr(payload.retention_period),
        standards: [...new Set(payload.standards)].sort(),
        sampling: {
            sampling_mode: payload.sampling.sampling_mode,
            sampling_level: payload.sampling.sampling_level,
            fixed_sample_size: Number(payload.sampling.fixed_sample_size),
            aql_critical: String(payload.sampling.aql_critical),
            aql_major: String(payload.sampling.aql_major),
            aql_minor: String(payload.sampling.aql_minor),
        },
        record_fields: payload.record_fields,
        sections: payload.sections.map((s) => ({
            section_title: cleanStr(s.section_title),
            parameters: s.parameters.map((p) => ({
                test_name: cleanStr(p.test_name),
                specification: cleanStr(p.specification),
                measurement_method: cleanStr(p.measurement_method),
                defect_class: p.defect_class,
                check_kind: p.check_kind,
                special_characteristic: cleanStr(p.special_characteristic),
                control_tag: cleanStr(p.control_tag),
                reaction_plan: cleanStr(p.reaction_plan),
                min_value: p.min_value ?? null,
                max_value: p.max_value ?? null,
                uom_id: p.uom_id ?? null,
            })),
        })),
    });
}

export function validateSavePayload(raw: unknown): QATemplateSavePayload {
    if (!raw || typeof raw !== "object") {
        throw new QAApiError("Invalid request body.", 400, "INVALID_BODY");
    }
    const body = raw as Record<string, unknown>;

    const templateName = typeof body.template_name === "string" ? body.template_name.trim() : "";
    if (!templateName) {
        throw new QAApiError("Template title is required.", 400, "VALIDATION_ERROR");
    }

    const inspectionCategory = typeof body.inspection_category === "string" ? body.inspection_category.trim() : "";
    const inspectionType = typeof body.inspection_type === "string" ? body.inspection_type.trim() : "";
    if (!inspectionCategory || !inspectionType) {
        throw new QAApiError("Inspection category and type are required.", 400, "VALIDATION_ERROR");
    }

    const effectiveDate = typeof body.effective_date === "string" ? body.effective_date.trim() : "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) {
        throw new QAApiError("Effective date is required (YYYY-MM-DD).", 400, "VALIDATION_ERROR");
    }

    const productTypeId = Number(body.product_type_id);
    if (!Number.isSafeInteger(productTypeId) || productTypeId <= 0) {
        throw new QAApiError("Product type is required.", 400, "VALIDATION_ERROR");
    }

    const productId = body.product_id !== null && body.product_id !== undefined && body.product_id !== ""
        ? Number(body.product_id)
        : null;
    if (productId !== null && (!Number.isSafeInteger(productId) || productId <= 0)) {
        throw new QAApiError("Invalid product selection.", 400, "VALIDATION_ERROR");
    }

    const rawStandards = Array.isArray(body.standards)
        ? body.standards.map((s) => String(s).trim()).filter((s) => Boolean(s) && s !== "16949")
        : [];
    const standards = [...new Set(rawStandards)];
    if (standards.length === 0) {
        throw new QAApiError("Select at least one quality standard.", 400, "VALIDATION_ERROR");
    }

    const rawSampling = (body.sampling && typeof body.sampling === "object" ? body.sampling : {}) as Record<string, unknown>;
    const samplingMode: SamplingMode = rawSampling.sampling_mode === "fixed" ? "fixed" : "iso_2859_1";
    const samplingLevelRaw = String(rawSampling.sampling_level || "II");
    const samplingLevel: SamplingLevel = samplingLevelRaw === "I" || samplingLevelRaw === "III" ? samplingLevelRaw : "II";
    const fixedSampleSize = Math.floor(Number(rawSampling.fixed_sample_size ?? 5));
    if (samplingMode === "fixed" && (!Number.isFinite(fixedSampleSize) || fixedSampleSize < 1)) {
        throw new QAApiError("Pieces per check must be at least 1.", 400, "VALIDATION_ERROR");
    }

    const sampling: QASamplingConfig = {
        sampling_mode: samplingMode,
        sampling_level: samplingLevel,
        fixed_sample_size: Number.isFinite(fixedSampleSize) && fixedSampleSize >= 1 ? fixedSampleSize : 5,
        aql_critical: String(rawSampling.aql_critical || "100"),
        aql_major: String(rawSampling.aql_major || "1.0"),
        aql_minor: String(rawSampling.aql_minor || "2.5"),
    };

    const rawRec = (body.record_fields && typeof body.record_fields === "object" ? body.record_fields : {}) as Record<string, unknown>;
    const record_fields: QARecordFields = {
        rec_lot: toBool(rawRec.rec_lot, true),
        rec_qty: toBool(rawRec.rec_qty, true),
        rec_source_ref: toBool(rawRec.rec_source_ref, false),
        rec_gauge: toBool(rawRec.rec_gauge, false),
        rec_inspector: toBool(rawRec.rec_inspector, true),
        rec_approver: toBool(rawRec.rec_approver, false),
        rec_disposition: toBool(rawRec.rec_disposition, true),
        rec_ncr: toBool(rawRec.rec_ncr, false),
        rec_car: toBool(rawRec.rec_car, false),
        rec_special_char: toBool(rawRec.rec_special_char, true),
    };

    const rawSections = Array.isArray(body.sections) ? body.sections : [];
    if (rawSections.length === 0) {
        throw new QAApiError("Add at least one inspection section with characteristics before saving.", 400, "VALIDATION_ERROR");
    }

    let totalParams = 0;
    const sections = rawSections.map((secObj, sIdx) => {
        const s = (secObj && typeof secObj === "object" ? secObj : {}) as Record<string, unknown>;
        const sectionTitle = typeof s.section_title === "string" ? s.section_title.trim() : "";
        if (!sectionTitle) {
            throw new QAApiError(`Section #${sIdx + 1} title is required.`, 400, "VALIDATION_ERROR");
        }
        const rawParams = Array.isArray(s.parameters) ? s.parameters : [];
        if (rawParams.length === 0) {
            throw new QAApiError(
                `Section "${sectionTitle}" must contain at least one inspection characteristic.`,
                400,
                "VALIDATION_ERROR"
            );
        }
        const params = rawParams.map((paramObj, pIdx) => {
            const p = (paramObj && typeof paramObj === "object" ? paramObj : {}) as Record<string, unknown>;
            const testName = typeof p.test_name === "string" ? p.test_name.trim() : "";
            const specification = typeof p.specification === "string" ? p.specification.trim() : "";
            if (!testName) {
                throw new QAApiError(`Characteristic name is required in "${sectionTitle}" (row ${pIdx + 1}).`, 400, "VALIDATION_ERROR");
            }
            if (!specification) {
                throw new QAApiError(`Specification / tolerance is required for "${testName}".`, 400, "VALIDATION_ERROR");
            }
            const defectClassRaw = String(p.defect_class || "Major");
            const defectClass: DefectClass =
                defectClassRaw === "Critical" || defectClassRaw === "Minor" ? defectClassRaw : "Major";
            const checkKind: CheckKind = p.check_kind === "Attribute" ? "Attribute" : "Measured";
            const scRaw = typeof p.special_characteristic === "string" ? p.special_characteristic.trim() : "";
            const tagRaw = typeof p.control_tag === "string" ? p.control_tag.trim() : "";
            const minVal = checkKind === "Attribute" ? null : nullableNumber(p.min_value);
            const maxVal = checkKind === "Attribute" ? null : nullableNumber(p.max_value);
            if (minVal !== null && maxVal !== null && minVal > maxVal) {
                throw new QAApiError(`Min value cannot exceed Max value for "${testName}".`, 400, "VALIDATION_ERROR");
            }

            totalParams++;
            return {
                parameter_id: relationId(p.parameter_id, ["parameter_id", "id"]) ?? undefined,
                test_name: testName,
                specification,
                measurement_method: typeof p.measurement_method === "string" && p.measurement_method.trim() ? p.measurement_method.trim() : null,
                defect_class: defectClass,
                check_kind: checkKind,
                special_characteristic: scRaw === "SC" || scRaw === "CC" ? (scRaw as "SC" | "CC") : null,
                control_tag: tagRaw === "CCP" || tagRaw === "OPRP" ? (tagRaw as "CCP" | "OPRP") : null,
                reaction_plan: typeof p.reaction_plan === "string" && p.reaction_plan.trim() ? p.reaction_plan.trim() : null,
                min_value: minVal,
                max_value: maxVal,
                uom_id: checkKind === "Attribute" ? null : relationId(p.uom_id, ["unit_id", "id"]),
                sequence_order: pIdx + 1,
            };
        });

        return {
            section_id: relationId(s.section_id, ["section_id", "id"]) ?? undefined,
            section_title: sectionTitle,
            sequence_order: sIdx + 1,
            parameters: params,
        };
    });

    if (totalParams === 0) {
        throw new QAApiError("Add at least one inspection characteristic before saving.", 400, "VALIDATION_ERROR");
    }

    const complianceScore = Math.max(0, Math.min(100, Math.round(Number(body.compliance_score ?? 0) || 0)));

    return {
        expectedRevision: typeof body.expectedRevision === "string" ? body.expectedRevision : undefined,
        expectedRevisionId:
            body.expectedRevisionId !== undefined ? relationId(body.expectedRevisionId, ["revision_id", "id"]) : undefined,
        inspection_category: inspectionCategory,
        inspection_type: inspectionType,
        template_name: templateName,
        description: typeof body.description === "string" && body.description.trim() ? body.description.trim() : null,
        effective_date: effectiveDate,
        product_type_id: productTypeId,
        product_id: productId,
        drawing_ref: typeof body.drawing_ref === "string" && body.drawing_ref.trim() ? body.drawing_ref.trim() : null,
        control_plan_ref: typeof body.control_plan_ref === "string" && body.control_plan_ref.trim() ? body.control_plan_ref.trim() : null,
        retention_period: typeof body.retention_period === "string" && body.retention_period.trim() ? body.retention_period.trim() : null,
        standards,
        sampling,
        record_fields,
        change_summary: typeof body.change_summary === "string" && body.change_summary.trim() ? body.change_summary.trim() : null,
        compliance_score: complianceScore,
        sections,
    };
}

export function requireUtcNow(): string {
    const utc = nowUtcSql();
    if (!utc) {
        throw new QAApiError("Failed to generate UTC timestamp.", 500, "TIMESTAMP_ERROR");
    }
    return utc;
}

export function parseSnapshotJson(value: unknown): QARevisionSnapshot | null {
    if (!value) return null;
    if (typeof value === "object" && !Array.isArray(value)) {
        return value as QARevisionSnapshot;
    }
    if (typeof value === "string") {
        try {
            const parsed = JSON.parse(value) as unknown;
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                return parsed as QARevisionSnapshot;
            }
        } catch {
            return null;
        }
    }
    return null;
}

export function buildProductDescriptionMap(rows: Record<string, unknown>[]): Map<number, string> {
    const map = new Map<number, string>();
    for (const p of rows) {
        const id = Number(p.product_id);
        if (!Number.isSafeInteger(id) || id <= 0) continue;
        const desc = typeof p.description === "string" ? p.description.trim() : "";
        map.set(id, desc || "-");
    }
    return map;
}

export function buildRevisionSnapshot(agg: QATemplateAggregate): QARevisionSnapshot {
    return {
        template_id: agg.template_id,
        document_no: agg.document_no,
        revision: agg.revision,
        template_name: agg.template_name,
        description: agg.description,
        inspection_category: agg.inspection_category,
        inspection_type: agg.inspection_type,
        effective_date: agg.effective_date,
        product_type_id: agg.product_type_id,
        product_type_name: agg.product_type_name,
        product_id: agg.product_id,
        product_name: agg.product_name,
        drawing_ref: agg.drawing_ref,
        control_plan_ref: agg.control_plan_ref,
        retention_period: agg.retention_period,
        standards: agg.standards,
        sampling: agg.sampling,
        record_fields: agg.record_fields,
        sections: agg.sections.map((s) => ({
            section_id: s.section_id,
            section_title: s.section_title,
            sequence_order: s.sequence_order,
            parameters: s.parameters.map((p) => ({
                parameter_id: p.parameter_id,
                test_name: p.test_name,
                specification: p.specification,
                measurement_method: p.measurement_method,
                defect_class: p.defect_class,
                check_kind: p.check_kind,
                special_characteristic: p.special_characteristic || null,
                control_tag: p.control_tag || null,
                reaction_plan: p.reaction_plan || null,
                min_value: p.min_value,
                max_value: p.max_value,
                uom_id: p.uom_id,
                is_critical: p.is_critical,
                sequence_order: p.sequence_order,
            })),
        })),
    };
}
