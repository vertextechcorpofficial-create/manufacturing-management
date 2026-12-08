import { NextResponse } from "next/server";
import { evaluateCompliance } from "@/modules/manufacturing-management/shop-floor-and-quality/qa-template/shared/compliance";
import {
    assembleTemplateAggregate,
    buildRevisionSnapshot,
    directusRequest,
    fetchConfiguredTimeZone,
    nextDocumentNumber,
    normalizeInspectionTypes,
    normalizeProductTypes,
    normalizeStandards,
    QAApiError,
    relationId,
    requireUtcNow,
    resolveAuthenticatedActorId,
    toBool,
} from "../_shared/server-helpers";

export async function GET() {
    try {
        const [
            templatesRaw,
            typesRaw,
            standardsRaw,
            templateStandardsRaw,
            sectionsRaw,
            parametersRaw,
            productTypesRaw,
            productsRaw,
            timeZone,
        ] = await Promise.all([
            directusRequest<Record<string, unknown>[]>("/items/quality_inspection_templates?limit=-1", {}, "Fetch QA templates"),
            directusRequest<Record<string, unknown>[]>("/items/quality_inspection_types?limit=-1", {}, "Fetch inspection types"),
            directusRequest<Record<string, unknown>[]>("/items/quality_standards?limit=-1", {}, "Fetch quality standards"),
            directusRequest<Record<string, unknown>[]>("/items/quality_inspection_template_standards?limit=-1", {}, "Fetch template standards"),
            directusRequest<Record<string, unknown>[]>("/items/quality_inspection_sections?limit=-1", {}, "Fetch template sections"),
            directusRequest<Record<string, unknown>[]>("/items/quality_inspection_parameters?limit=-1", {}, "Fetch template parameters"),
            directusRequest<Record<string, unknown>[]>("/items/product_type?limit=-1", {}, "Fetch product types"),
            directusRequest<Record<string, unknown>[]>("/items/products?fields=product_id,product_name,product_code,product_type,isActive&limit=-1", {}, "Fetch products"),
            fetchConfiguredTimeZone(),
        ]);

        const inspection_types = normalizeInspectionTypes(Array.isArray(typesRaw) ? typesRaw : []);
        const standards = normalizeStandards(Array.isArray(standardsRaw) ? standardsRaw : []);
        const product_types = normalizeProductTypes(Array.isArray(productTypesRaw) ? productTypesRaw : []);

        const productTypeMap = new Map<number, string>(product_types.map((pt) => [pt.id, pt.name]));
        const productMap = new Map<number, string>(
            (Array.isArray(productsRaw) ? productsRaw : [])
                .map((p) => [Number(p.product_id), String(p.product_name || "").trim()] as const)
                .filter(([id, name]) => Number.isSafeInteger(id) && id > 0 && Boolean(name))
        );

        const tplStdList = Array.isArray(templateStandardsRaw) ? templateStandardsRaw : [];
        const secList = Array.isArray(sectionsRaw) ? sectionsRaw : [];
        const paramList = Array.isArray(parametersRaw) ? parametersRaw : [];

        const templates = (Array.isArray(templatesRaw) ? templatesRaw : []).map((tpl) =>
            assembleTemplateAggregate(tpl, tplStdList, secList, paramList, productTypeMap, productMap)
        );

        return NextResponse.json({
            templates,
            inspection_types,
            standards,
            product_types,
            timeZone,
        });
    } catch (error) {
        if (error instanceof QAApiError) {
            return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
        }
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to load QA template list." },
            { status: 500 }
        );
    }
}

export async function POST(request: Request) {
    let createdTemplateId: number | null = null;
    try {
        const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        const sourceId = Number(body?.source_template_id);
        if (!Number.isSafeInteger(sourceId) || sourceId <= 0) {
            throw new QAApiError("A valid source_template_id is required to duplicate a template.", 400, "VALIDATION_ERROR");
        }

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
            directusRequest<Record<string, unknown>[]>("/items/products?fields=product_id,product_name&limit=-1", {}, "Fetch products"),
        ]);

        const types = normalizeInspectionTypes(Array.isArray(typesRaw) ? typesRaw : []);
        const productTypes = normalizeProductTypes(Array.isArray(productTypesRaw) ? productTypesRaw : []);
        const productTypeMap = new Map(productTypes.map((pt) => [pt.id, pt.name]));
        const productMap = new Map(
            (Array.isArray(productsRaw) ? productsRaw : [])
                .map((p) => [Number(p.product_id), String(p.product_name || "").trim()] as const)
                .filter(([id, name]) => Number.isSafeInteger(id) && id > 0 && Boolean(name))
        );

        const sourceAgg = assembleTemplateAggregate(
            sourceTpl,
            Array.isArray(sourceStandards) ? sourceStandards : [],
            Array.isArray(sourceSections) ? sourceSections : [],
            Array.isArray(sourceParams) ? sourceParams : [],
            productTypeMap,
            productMap
        );

        const matchedType = types.find((t) => t.type_code === sourceAgg.inspection_type);
        const docPrefix = matchedType?.doc_prefix || "QF";
        const newDocNo = nextDocumentNumber(
            docPrefix,
            (Array.isArray(allTemplates) ? allTemplates : []).map((r) => (r.document_no ? String(r.document_no) : null))
        );

        // Step 1: Create cloned header (current_revision_id set last)
        const createdTpl = await directusRequest<Record<string, unknown>>(
            "/items/quality_inspection_templates",
            {
                method: "POST",
                body: JSON.stringify({
                    document_no: newDocNo,
                    revision: "A",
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
            },
            "Create duplicated QA template"
        );

        createdTemplateId = Number(createdTpl.template_id);

        // Step 2: Standards
        const createdStdRows: Record<string, unknown>[] = [];
        for (const stdCode of sourceAgg.standards) {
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
                "Clone template standard"
            );
            createdStdRows.push(row);
        }

        // Step 3 & 4: Sections and Parameters
        const createdSecRows: Record<string, unknown>[] = [];
        const createdParamRows: Record<string, unknown>[] = [];

        for (let sIdx = 0; sIdx < sourceAgg.sections.length; sIdx++) {
            const sec = sourceAgg.sections[sIdx];
            const secRow = await directusRequest<Record<string, unknown>>(
                "/items/quality_inspection_sections",
                {
                    method: "POST",
                    body: JSON.stringify({
                        template_id: createdTemplateId,
                        section_title: sec.section_title,
                        sequence_order: sIdx + 1,
                        is_active: 1,
                        created_at: nowUtc,
                        updated_at: nowUtc,
                    }),
                },
                "Clone template section"
            );
            createdSecRows.push(secRow);
            const newSectionId = Number(secRow.section_id);

            for (let pIdx = 0; pIdx < sec.parameters.length; pIdx++) {
                const p = sec.parameters[pIdx];
                const paramRow = await directusRequest<Record<string, unknown>>(
                    "/items/quality_inspection_parameters",
                    {
                        method: "POST",
                        body: JSON.stringify({
                            template_id: createdTemplateId,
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
                            min_value: p.min_value,
                            max_value: p.max_value,
                            target_value: p.check_kind === "Attribute" ? p.specification.slice(0, 255) : p.target_value,
                            uom_id: p.uom_id,
                            is_critical: p.defect_class === "Critical" ? 1 : 0,
                            is_active: 1,
                            created_at: nowUtc,
                            updated_at: nowUtc,
                            updated_by: actorId,
                        }),
                    },
                    "Clone template parameter"
                );
                createdParamRows.push(paramRow);
            }
        }

        const assembled = assembleTemplateAggregate(
            createdTpl,
            createdStdRows,
            createdSecRows,
            createdParamRows,
            productTypeMap,
            productMap
        );

        const duplicateCompliance = evaluateCompliance({
            template_name: assembled.template_name,
            effective_date: assembled.effective_date,
            retention_period: assembled.retention_period,
            control_plan_ref: assembled.control_plan_ref,
            standards: assembled.standards,
            record_fields: assembled.record_fields,
            parameters: assembled.sections.flatMap((s) =>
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

        // Step 5: Immutable Rev A snapshot
        const createdRev = await directusRequest<Record<string, unknown>>(
            "/items/quality_inspection_template_revisions",
            {
                method: "POST",
                body: JSON.stringify({
                    template_id: createdTemplateId,
                    document_no: newDocNo,
                    revision_code: "A",
                    effective_date: assembled.effective_date,
                    change_summary: `Duplicated from ${sourceAgg.document_no || `Template #${sourceId}`} Rev ${sourceAgg.revision}`,
                    compliance_score: duplicateCompliance.percent,
                    snapshot_json: buildRevisionSnapshot(assembled),
                    saved_by: actorId,
                    saved_at: nowUtc,
                }),
            },
            "Create initial revision for duplicate"
        );
        const newRevisionId = relationId(createdRev.revision_id, ["revision_id", "id"]);

        // Step 6: Commit pointer last
        const finalizedTpl = await directusRequest<Record<string, unknown>>(
            `/items/quality_inspection_templates/${createdTemplateId}`,
            {
                method: "PATCH",
                body: JSON.stringify({
                    current_revision_id: newRevisionId,
                }),
            },
            "Finalize duplicated template revision pointer"
        );

        const result = assembleTemplateAggregate(
            finalizedTpl,
            createdStdRows,
            createdSecRows,
            createdParamRows,
            productTypeMap,
            productMap
        );

        return NextResponse.json({
            template: result,
            active: toBool(finalizedTpl.is_active, true),
        });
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

        if (error instanceof QAApiError) {
            return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
        }
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to duplicate QA template." },
            { status: 500 }
        );
    }
}
