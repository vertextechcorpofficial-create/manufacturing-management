import { NextResponse } from "next/server";
import {
    assembleTemplateAggregate,
    buildRevisionSnapshot,
    directusRequest,
    fetchConfiguredTimeZone,
    nextDocumentNumber,
    normalizeInspectionTypes,
    normalizeProducts,
    normalizeProductTypes,
    normalizeStandards,
    normalizeUnits,
    QAApiError,
    relationId,
    requireUtcNow,
    resolveAuthenticatedActorId,
    validateSavePayload,
} from "../_shared/server-helpers";
import { QARevisionRecord } from "@/modules/manufacturing-management/shop-floor-and-quality/qa-template/shared/types";

export async function GET(request: Request) {
    try {
        const { searchParams } = new URL(request.url);
        const templateIdParam = searchParams.get("templateId");
        const templateId = templateIdParam ? Number(templateIdParam) : null;

        if (templateIdParam && (!Number.isSafeInteger(templateId) || (templateId ?? 0) <= 0)) {
            throw new QAApiError("Invalid templateId query parameter.", 400, "VALIDATION_ERROR");
        }

        const [typesRaw, standardsRaw, productTypesRaw, productsRaw, unitsRaw, timeZone] = await Promise.all([
            directusRequest<Record<string, unknown>[]>("/items/quality_inspection_types?limit=-1", {}, "Fetch inspection types"),
            directusRequest<Record<string, unknown>[]>("/items/quality_standards?limit=-1", {}, "Fetch quality standards"),
            directusRequest<Record<string, unknown>[]>("/items/product_type?limit=-1", {}, "Fetch product types"),
            directusRequest<Record<string, unknown>[]>("/items/products?fields=product_id,product_name,description,product_code,product_type,isActive&limit=-1", {}, "Fetch products"),
            directusRequest<Record<string, unknown>[]>("/items/units?limit=-1", {}, "Fetch units"),
            fetchConfiguredTimeZone(),
        ]);

        const inspection_types = normalizeInspectionTypes(Array.isArray(typesRaw) ? typesRaw : []);
        const standards = normalizeStandards(Array.isArray(standardsRaw) ? standardsRaw : []);
        const product_types = normalizeProductTypes(Array.isArray(productTypesRaw) ? productTypesRaw : []);
        const products = normalizeProducts(Array.isArray(productsRaw) ? productsRaw : []);
        const units = normalizeUnits(Array.isArray(unitsRaw) ? unitsRaw : []);

        let template = null;
        if (templateId !== null) {
            const [tplRaw, tplStdRaw, secRaw, paramRaw, revRaw] = await Promise.all([
                directusRequest<Record<string, unknown>>(`/items/quality_inspection_templates/${templateId}`, {}, "Fetch QA template"),
                directusRequest<Record<string, unknown>[]>(
                    `/items/quality_inspection_template_standards?filter[template_id][_eq]=${templateId}&limit=-1`,
                    {},
                    "Fetch template standards"
                ),
                directusRequest<Record<string, unknown>[]>(
                    `/items/quality_inspection_sections?filter[template_id][_eq]=${templateId}&limit=-1`,
                    {},
                    "Fetch template sections"
                ),
                directusRequest<Record<string, unknown>[]>(
                    `/items/quality_inspection_parameters?filter[template_id][_eq]=${templateId}&limit=-1`,
                    {},
                    "Fetch template parameters"
                ),
                directusRequest<Record<string, unknown>[]>(
                    `/items/quality_inspection_template_revisions?filter[template_id][_eq]=${templateId}&sort=-revision_id&limit=-1`,
                    {},
                    "Fetch revision history"
                ),
            ]);

            const revList = Array.isArray(revRaw) ? revRaw : [];
            const savedByIds = [...new Set(revList.map((r) => relationId(r.saved_by, ["user_id", "id"])).filter((id): id is number => id !== null))];
            const userNameMap = new Map<number, string>();

            if (savedByIds.length > 0) {
                try {
                    const users = await directusRequest<Record<string, unknown>[]>(
                        `/items/user?filter[user_id][_in]=${savedByIds.join(",")}&fields=user_id,user_fname,user_lname&limit=-1`,
                        {},
                        "Fetch revision authors"
                    );
                    for (const u of Array.isArray(users) ? users : []) {
                        const uid = Number(u.user_id);
                        const fullName = [u.user_fname, u.user_lname].filter(Boolean).join(" ").trim();
                        if (Number.isSafeInteger(uid) && fullName) {
                            userNameMap.set(uid, fullName);
                        }
                    }
                } catch {
                    // Author display name degrades cleanly to User ID / "-" without failing bootstrap
                }
            }

            const revisions: QARevisionRecord[] = revList.map((r) => {
                const uid = relationId(r.saved_by, ["user_id", "id"]);
                return {
                    revision_id: Number(r.revision_id),
                    template_id: Number(r.template_id),
                    document_no: String(r.document_no || ""),
                    revision_code: String(r.revision_code || "A"),
                    effective_date: r.effective_date ? String(r.effective_date).slice(0, 10) : null,
                    change_summary: r.change_summary ? String(r.change_summary) : null,
                    compliance_score: Number(r.compliance_score ?? 0),
                    saved_by: uid,
                    saved_by_name: uid ? userNameMap.get(uid) || null : null,
                    saved_at: String(r.saved_at || ""),
                };
            });

            const productTypeMap = new Map(product_types.map((pt) => [pt.id, pt.name]));
            const productMap = new Map(products.map((p) => [p.product_id, p.product_name]));

            template = assembleTemplateAggregate(
                tplRaw,
                Array.isArray(tplStdRaw) ? tplStdRaw : [],
                Array.isArray(secRaw) ? secRaw : [],
                Array.isArray(paramRaw) ? paramRaw : [],
                productTypeMap,
                productMap,
                revisions
            );
        }

        return NextResponse.json({
            template,
            inspection_types,
            standards,
            product_types,
            products,
            units,
            timeZone,
        });
    } catch (error) {
        if (error instanceof QAApiError) {
            return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
        }
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to load QA template creation data." },
            { status: 500 }
        );
    }
}

export async function POST(request: Request) {
    let createdTemplateId: number | null = null;
    try {
        const rawBody = await request.json().catch(() => null);
        const payload = validateSavePayload(rawBody);
        const actorId = await resolveAuthenticatedActorId();
        const nowUtc = requireUtcNow();

        const [allTemplates, typesRaw, productTypesRaw, productsRaw] = await Promise.all([
            directusRequest<Record<string, unknown>[]>("/items/quality_inspection_templates?fields=template_id,document_no&limit=-1", {}, "Fetch document numbers"),
            directusRequest<Record<string, unknown>[]>("/items/quality_inspection_types?limit=-1", {}, "Fetch inspection types"),
            directusRequest<Record<string, unknown>[]>("/items/product_type?limit=-1", {}, "Fetch product types"),
            directusRequest<Record<string, unknown>[]>("/items/products?fields=product_id,product_name&limit=-1", {}, "Fetch products"),
        ]);

        const types = normalizeInspectionTypes(Array.isArray(typesRaw) ? typesRaw : []);
        const matchedType = types.find((t) => t.type_code === payload.inspection_type);
        if (!matchedType) {
            throw new QAApiError(`Unknown inspection type "${payload.inspection_type}".`, 400, "VALIDATION_ERROR");
        }

        const docNo = nextDocumentNumber(
            matchedType.doc_prefix,
            (Array.isArray(allTemplates) ? allTemplates : []).map((r) => (r.document_no ? String(r.document_no) : null))
        );

        // Step 1: Create header with current_revision_id = null (set last)
        const createdTpl = await directusRequest<Record<string, unknown>>(
            "/items/quality_inspection_templates",
            {
                method: "POST",
                body: JSON.stringify({
                    document_no: docNo,
                    revision: "A",
                    current_revision_id: null,
                    template_name: payload.template_name,
                    description: payload.description,
                    inspection_category: matchedType.category_code,
                    inspection_type: matchedType.type_code,
                    effective_date: payload.effective_date,
                    product_type_id: payload.product_type_id,
                    product_id: payload.product_id,
                    drawing_ref: payload.drawing_ref,
                    control_plan_ref: payload.control_plan_ref,
                    retention_period: payload.retention_period,
                    sampling_mode: payload.sampling.sampling_mode,
                    sampling_level: payload.sampling.sampling_level,
                    fixed_sample_size: payload.sampling.fixed_sample_size,
                    aql_critical: payload.sampling.aql_critical,
                    aql_major: payload.sampling.aql_major,
                    aql_minor: payload.sampling.aql_minor,
                    ...payload.record_fields,
                    is_active: 1,
                    created_at: nowUtc,
                    created_by: actorId,
                    updated_at: nowUtc,
                    updated_by: actorId,
                }),
            },
            "Create QA template"
        );

        createdTemplateId = Number(createdTpl.template_id);

        // Step 2: Standards
        const createdStandards: Record<string, unknown>[] = [];
        for (const stdCode of payload.standards) {
            const row = await directusRequest<Record<string, unknown>>(
                "/items/quality_inspection_template_standards",
                {
                    method: "POST",
                    body: JSON.stringify({
                        template_id: createdTemplateId,
                        standard_code: stdCode,
                        is_active: 1,
                        created_at: nowUtc,
                        updated_at: nowUtc,
                    }),
                },
                "Save template standard"
            );
            createdStandards.push(row);
        }

        // Step 3 & 4: Sections & Parameters
        const createdSections: Record<string, unknown>[] = [];
        const createdParams: Record<string, unknown>[] = [];
        for (const sec of payload.sections) {
            const secRow = await directusRequest<Record<string, unknown>>(
                "/items/quality_inspection_sections",
                {
                    method: "POST",
                    body: JSON.stringify({
                        template_id: createdTemplateId,
                        section_title: sec.section_title,
                        sequence_order: sec.sequence_order,
                        is_active: 1,
                        created_at: nowUtc,
                        updated_at: nowUtc,
                    }),
                },
                "Save template section"
            );
            createdSections.push(secRow);
            const sectionId = Number(secRow.section_id);

            for (const p of sec.parameters) {
                const paramRow = await directusRequest<Record<string, unknown>>(
                    "/items/quality_inspection_parameters",
                    {
                        method: "POST",
                        body: JSON.stringify({
                            template_id: createdTemplateId,
                            section_id: sectionId,
                            sequence_order: p.sequence_order,
                            test_name: p.test_name,
                            specification: p.specification,
                            measurement_method: p.measurement_method,
                            defect_class: p.defect_class,
                            check_kind: p.check_kind,
                            special_characteristic: p.special_characteristic,
                            control_tag: p.control_tag,
                            reaction_plan: p.reaction_plan,
                            test_type: p.check_kind === "Measured" ? "Numeric" : "Pass/Fail",
                            min_value: p.min_value,
                            max_value: p.max_value,
                            target_value: p.check_kind === "Attribute" ? p.specification.slice(0, 255) : null,
                            uom_id: p.uom_id,
                            is_critical: p.defect_class === "Critical" ? 1 : 0,
                            is_active: 1,
                            created_at: nowUtc,
                            updated_at: nowUtc,
                            updated_by: actorId,
                        }),
                    },
                    "Save template parameter"
                );
                createdParams.push(paramRow);
            }
        }

        const productTypes = normalizeProductTypes(Array.isArray(productTypesRaw) ? productTypesRaw : []);
        const productTypeMap = new Map(productTypes.map((pt) => [pt.id, pt.name]));
        const productMap = new Map(
            (Array.isArray(productsRaw) ? productsRaw : [])
                .map((p) => [Number(p.product_id), String(p.product_name || "").trim()] as const)
                .filter(([id, name]) => Number.isSafeInteger(id) && id > 0 && Boolean(name))
        );

        const preRevisionAggregate = assembleTemplateAggregate(
            createdTpl,
            createdStandards,
            createdSections,
            createdParams,
            productTypeMap,
            productMap
        );

        // Step 5: Immutable Rev A snapshot
        const createdRev = await directusRequest<Record<string, unknown>>(
            "/items/quality_inspection_template_revisions",
            {
                method: "POST",
                body: JSON.stringify({
                    template_id: createdTemplateId,
                    document_no: docNo,
                    revision_code: "A",
                    effective_date: payload.effective_date,
                    change_summary: payload.change_summary || "Initial release (Rev A)",
                    compliance_score: payload.compliance_score,
                    snapshot_json: buildRevisionSnapshot(preRevisionAggregate),
                    saved_by: actorId,
                    saved_at: nowUtc,
                }),
            },
            "Create Rev A snapshot"
        );
        const revisionId = relationId(createdRev.revision_id, ["revision_id", "id"]);

        // Step 6: Commit pointer last
        const finalizedTpl = await directusRequest<Record<string, unknown>>(
            `/items/quality_inspection_templates/${createdTemplateId}`,
            {
                method: "PATCH",
                body: JSON.stringify({
                    current_revision_id: revisionId,
                }),
            },
            "Commit template revision pointer"
        );

        const revRecord: QARevisionRecord = {
            revision_id: Number(createdRev.revision_id),
            template_id: createdTemplateId,
            document_no: docNo,
            revision_code: "A",
            effective_date: payload.effective_date,
            change_summary: payload.change_summary || "Initial release (Rev A)",
            compliance_score: payload.compliance_score,
            saved_by: actorId,
            saved_by_name: null,
            saved_at: nowUtc,
        };

        const finalAggregate = assembleTemplateAggregate(
            finalizedTpl,
            createdStandards,
            createdSections,
            createdParams,
            productTypeMap,
            productMap,
            [revRecord]
        );

        return NextResponse.json({
            unchanged: false,
            template: finalAggregate,
        });
    } catch (error) {
        // Compensating rollback: soft-archive partial template if failure occurred before revision commit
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
                    "Soft-archive failed partial template"
                );
            } catch {
                // Best-effort compensation
            }
        }

        if (error instanceof QAApiError) {
            return NextResponse.json({ error: error.message, code: error.code, meta: error.meta }, { status: error.status });
        }
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to create QA template." },
            { status: 500 }
        );
    }
}
