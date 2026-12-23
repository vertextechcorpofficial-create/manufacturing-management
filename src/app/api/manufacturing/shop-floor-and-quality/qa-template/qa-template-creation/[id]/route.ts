import { NextResponse } from "next/server";
import {
    assembleTemplateAggregate,
    assertEffectiveDateValid,
    assertUniqueActiveScope,
    buildProductDescriptionMap,
    buildRevisionSnapshot,
    canonicalSignatureFromAggregate,
    canonicalSignatureFromPayload,
    computeAggregateComplianceScore,
    directusRequest,
    duplicateTemplateRecord,
    fetchConfiguredTimeZone,
    fetchUserNameMap,
    nextRevisionCode,
    normalizeInspectionTypes,
    normalizeProductTypes,
    parseSnapshotJson,
    QAApiError,
    relationId,
    requireUtcNow,
    resolveAuthenticatedActorId,
    runWithConcurrency,
    toBool,
    validateProductBelongsToType,
    validateSavePayload,
} from "../../_shared/server-helpers";
import { QARevisionRecord } from "@/modules/manufacturing-management/shop-floor-and-quality/qa-template/shared/types";

export async function PATCH(
    request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params;
        const templateId = Number(id);
        if (!Number.isSafeInteger(templateId) || templateId <= 0) {
            throw new QAApiError("Invalid template ID.", 400, "VALIDATION_ERROR");
        }

        const rawBody = (await request.json().catch(() => null)) as Record<string, unknown> | null;

        // Fast path: Restore or Archive template from the editor
        if (rawBody && (rawBody.action === "restore" || rawBody.action === "archive")) {
            const nextActive = rawBody.action === "restore";
            const actorId = await resolveAuthenticatedActorId();
            const nowUtc = requireUtcNow();

            if (nextActive) {
                const targetTpl = await directusRequest<Record<string, unknown>>(
                    `/items/quality_inspection_templates/${templateId}?fields=template_id,inspection_type,product_type_id,product_id`,
                    {},
                    "Fetch template scope before restore"
                );
                const inspType =
                    typeof targetTpl.inspection_type === "object" && targetTpl.inspection_type !== null
                        ? String((targetTpl.inspection_type as Record<string, unknown>).type_code || "")
                        : String(targetTpl.inspection_type || "");
                await assertUniqueActiveScope({
                    inspectionType: inspType,
                    productTypeId: relationId(targetTpl.product_type_id, ["id"]),
                    productId: relationId(targetTpl.product_id, ["product_id", "id"]),
                    excludeTemplateId: templateId,
                });
            }

            const updated = await directusRequest<Record<string, unknown>>(
                `/items/quality_inspection_templates/${templateId}`,
                {
                    method: "PATCH",
                    body: JSON.stringify({
                        is_active: nextActive ? 1 : 0,
                        updated_at: nowUtc,
                        updated_by: actorId,
                    }),
                },
                nextActive ? "Restore QA template" : "Archive QA template"
            );
            return NextResponse.json({
                restored: nextActive,
                archived: !nextActive,
                template_id: Number(updated.template_id),
                is_active: toBool(updated.is_active, nextActive),
                updated_at: updated.updated_at ? String(updated.updated_at) : nowUtc,
            });
        }

        const payload = validateSavePayload(rawBody);
        const actorId = await resolveAuthenticatedActorId();
        const nowUtc = requireUtcNow();

        const [
            liveTpl,
            liveStandardsRaw,
            liveSectionsRaw,
            liveParamsRaw,
            liveRevsRaw,
            typesRaw,
            productTypesRaw,
            productsRaw,
            timeZone,
        ] = await Promise.all([
            directusRequest<Record<string, unknown>>(`/items/quality_inspection_templates/${templateId}`, {}, "Fetch live QA template"),
            directusRequest<Record<string, unknown>[]>(
                `/items/quality_inspection_template_standards?filter[template_id][_eq]=${templateId}&limit=-1`,
                {},
                "Fetch live template standards"
            ),
            directusRequest<Record<string, unknown>[]>(
                `/items/quality_inspection_sections?filter[template_id][_eq]=${templateId}&limit=-1`,
                {},
                "Fetch live template sections"
            ),
            directusRequest<Record<string, unknown>[]>(
                `/items/quality_inspection_parameters?filter[template_id][_eq]=${templateId}&limit=-1`,
                {},
                "Fetch live template parameters"
            ),
            directusRequest<Record<string, unknown>[]>(
                `/items/quality_inspection_template_revisions?filter[template_id][_eq]=${templateId}&sort=-revision_id&limit=-1`,
                {},
                "Fetch live revision history"
            ),
            directusRequest<Record<string, unknown>[]>("/items/quality_inspection_types?limit=-1", {}, "Fetch inspection types"),
            directusRequest<Record<string, unknown>[]>("/items/product_type?limit=-1", {}, "Fetch product types"),
            directusRequest<Record<string, unknown>[]>("/items/products?fields=product_id,description,product_type,parent_id&limit=-1", {}, "Fetch products"),
            fetchConfiguredTimeZone(),
        ]);

        const productsList = Array.isArray(productsRaw) ? productsRaw : [];
        validateProductBelongsToType(payload.product_id, payload.product_type_id, productsList);

        const types = normalizeInspectionTypes(Array.isArray(typesRaw) ? typesRaw : []);
        const matchedType = types.find((t) => t.type_code === payload.inspection_type);
        if (!matchedType) {
            throw new QAApiError(`Unknown inspection type "${payload.inspection_type}".`, 400, "VALIDATION_ERROR");
        }

        const productTypes = normalizeProductTypes(Array.isArray(productTypesRaw) ? productTypesRaw : []);
        const productTypeMap = new Map(productTypes.map((pt) => [pt.id, pt.name]));
        const productMap = buildProductDescriptionMap(productsList);

        const liveStandards = Array.isArray(liveStandardsRaw) ? liveStandardsRaw : [];
        const liveSections = Array.isArray(liveSectionsRaw) ? liveSectionsRaw : [];
        const liveParams = Array.isArray(liveParamsRaw) ? liveParamsRaw : [];
        const liveRevs = Array.isArray(liveRevsRaw) ? liveRevsRaw : [];

        if (!toBool(liveTpl.is_active, true)) {
            throw new QAApiError(
                "Archived templates cannot be edited. Restore this template first before saving a new revision.",
                400,
                "TEMPLATE_ARCHIVED"
            );
        }

        const liveRevision = String(liveTpl.revision || "1");
        const liveRevisionId = relationId(liveTpl.current_revision_id, ["revision_id", "id"]);

        // 1. Optimistic Concurrency Check (HTTP 409 Conflict)
        const revisionMismatch =
            (payload.expectedRevision !== undefined && payload.expectedRevision !== liveRevision) ||
            (payload.expectedRevisionId !== undefined && payload.expectedRevisionId !== liveRevisionId);

        if (revisionMismatch) {
            return NextResponse.json(
                {
                    error: `This template was updated by another user (current revision is Rev ${liveRevision}). Reload the latest revision before saving.`,
                    code: "REVISION_CONFLICT",
                    current_revision: liveRevision,
                    current_revision_id: liveRevisionId,
                },
                { status: 409 }
            );
        }

        let userNameMap = new Map<number, string>();
        try {
            userNameMap = await fetchUserNameMap([
                actorId,
                ...liveRevs.map((r) => relationId(r.saved_by, ["user_id", "id"])),
            ]);
        } catch {
            // Keep empty map so UI degrades cleanly if user lookup fails
        }

        const formattedLiveRevs: QARevisionRecord[] = liveRevs.map((r) => {
            const uid = relationId(r.saved_by, ["user_id", "id"]);
            return {
                revision_id: Number(r.revision_id),
                template_id: Number(r.template_id),
                document_no: String(r.document_no || ""),
                revision_code: String(r.revision_code || "1"),
                effective_date: r.effective_date ? String(r.effective_date).slice(0, 10) : null,
                change_summary: r.change_summary ? String(r.change_summary) : null,
                compliance_score: Number(r.compliance_score ?? 0),
                saved_by: uid,
                saved_by_name: uid ? userNameMap.get(uid) || null : null,
                saved_at: String(r.saved_at || ""),
                snapshot_json: parseSnapshotJson(r.snapshot_json),
            };
        });

        const liveAggregate = assembleTemplateAggregate(
            liveTpl,
            liveStandards,
            liveSections,
            liveParams,
            productTypeMap,
            productMap,
            formattedLiveRevs
        );

        // 2. Field-Level Locking & Revision Validation
        if (
            matchedType.type_code !== liveAggregate.inspection_type ||
            matchedType.category_code !== liveAggregate.inspection_category
        ) {
            throw new QAApiError(
                "Inspection type is locked after first save. Use Duplicate to create a new template for a different inspection stage.",
                400,
                "LOCKED_FIELD_MODIFIED"
            );
        }

        if (liveAggregate.product_type_id !== null) {
            if (payload.product_type_id !== liveAggregate.product_type_id) {
                throw new QAApiError(
                    "Product type is locked after first save. Use Duplicate to create a new template for a different product type.",
                    400,
                    "LOCKED_FIELD_MODIFIED"
                );
            }
            if (payload.product_id !== liveAggregate.product_id) {
                throw new QAApiError(
                    "Product is locked after first save. Use Duplicate to create a new template for a different product.",
                    400,
                    "LOCKED_FIELD_MODIFIED"
                );
            }
        }

        // 3. No-Op Revision Guard — do not bump revision if nothing changed
        const normalizedPayload = {
            ...payload,
            inspection_category: matchedType.category_code,
            inspection_type: matchedType.type_code,
        };
        if (canonicalSignatureFromAggregate(liveAggregate) === canonicalSignatureFromPayload(normalizedPayload)) {
            return NextResponse.json({
                unchanged: true,
                template: liveAggregate,
            });
        }

        if (!normalizedPayload.change_summary) {
            throw new QAApiError("Reason for change is required when saving a new revision.", 400, "VALIDATION_ERROR");
        }

        assertEffectiveDateValid(normalizedPayload.effective_date, liveAggregate.effective_date, timeZone);

        await assertUniqueActiveScope({
            inspectionType: matchedType.type_code,
            productTypeId: normalizedPayload.product_type_id,
            productId: normalizedPayload.product_id,
            excludeTemplateId: templateId,
        });

        // 3. Upsert / Soft-Deactivate Standards (never DELETE, bounded parallel)
        const existingStdByCode = new Map<string, Record<string, unknown>>();
        for (const row of liveStandards) {
            const code =
                typeof row.standard_code === "object" && row.standard_code !== null
                    ? String((row.standard_code as Record<string, unknown>).standard_code || "")
                    : String(row.standard_code || "");
            if (code) existingStdByCode.set(code, row);
        }

        const incomingStdSet = new Set(normalizedPayload.standards);
        const existingStdEntries = [...existingStdByCode.entries()];
        const patchedStandardRows = await runWithConcurrency(existingStdEntries, 5, async ([code, row]) => {
            const rowId = Number(row.id);
            const shouldBeActive = incomingStdSet.has(code);
            if (toBool(row.is_active, true) !== shouldBeActive) {
                return directusRequest<Record<string, unknown>>(
                    `/items/quality_inspection_template_standards/${rowId}`,
                    {
                        method: "PATCH",
                        body: JSON.stringify({
                            is_active: shouldBeActive ? 1 : 0,
                            updated_at: nowUtc,
                        }),
                    },
                    "Update template standard active flag"
                );
            }
            return row;
        });

        const newStdCodes = normalizedPayload.standards.filter((code) => !existingStdByCode.has(code));
        const addedStandardRows = await runWithConcurrency(newStdCodes, 5, (code) =>
            directusRequest<Record<string, unknown>>(
                "/items/quality_inspection_template_standards",
                {
                    method: "POST",
                    body: JSON.stringify({
                        template_id: templateId,
                        standard_code: code,
                        is_active: 1,
                        created_at: nowUtc,
                        updated_at: nowUtc,
                    }),
                },
                "Add template standard"
            )
        );
        const updatedStandardRows = [...patchedStandardRows, ...addedStandardRows];

        // 4. Upsert / Soft-Deactivate Sections & Parameters (never DELETE, bounded parallel)
        const existingSecIds = new Set(liveSections.map((s) => Number(s.section_id)));
        const existingParamIds = new Set(liveParams.map((p) => Number(p.parameter_id)));

        const activeSectionRows = await runWithConcurrency(normalizedPayload.sections, 5, (sec) => {
            if (sec.section_id && existingSecIds.has(sec.section_id)) {
                return directusRequest<Record<string, unknown>>(
                    `/items/quality_inspection_sections/${sec.section_id}`,
                    {
                        method: "PATCH",
                        body: JSON.stringify({
                            section_title: sec.section_title,
                            sequence_order: sec.sequence_order,
                            is_active: 1,
                            updated_at: nowUtc,
                        }),
                    },
                    "Update template section"
                );
            }
            return directusRequest<Record<string, unknown>>(
                "/items/quality_inspection_sections",
                {
                    method: "POST",
                    body: JSON.stringify({
                        template_id: templateId,
                        section_title: sec.section_title,
                        sequence_order: sec.sequence_order,
                        is_active: 1,
                        created_at: nowUtc,
                        updated_at: nowUtc,
                    }),
                },
                "Create template section"
            );
        });

        const keptSecIds = new Set(activeSectionRows.map((s) => Number(s.section_id)));

        const paramUpsertTasks = normalizedPayload.sections.flatMap((sec, sIdx) => {
            const resolvedSectionId = Number(activeSectionRows[sIdx].section_id);
            return sec.parameters.map((p) => ({ resolvedSectionId, p }));
        });

        const activeParamRows = await runWithConcurrency(paramUpsertTasks, 5, ({ resolvedSectionId, p }) => {
            const paramData = {
                template_id: templateId,
                section_id: resolvedSectionId,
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
                updated_at: nowUtc,
                updated_by: actorId,
            };

            if (p.parameter_id && existingParamIds.has(p.parameter_id)) {
                return directusRequest<Record<string, unknown>>(
                    `/items/quality_inspection_parameters/${p.parameter_id}`,
                    {
                        method: "PATCH",
                        body: JSON.stringify(paramData),
                    },
                    "Update template parameter"
                );
            }
            return directusRequest<Record<string, unknown>>(
                "/items/quality_inspection_parameters",
                {
                    method: "POST",
                    body: JSON.stringify({
                        ...paramData,
                        created_at: nowUtc,
                    }),
                },
                "Create template parameter"
            );
        });

        const keptParamIds = new Set(activeParamRows.map((p) => Number(p.parameter_id)));

        // Soft-deactivate removed sections (is_active = 0)
        const sectionsToDeactivate = liveSections.filter(
            (sec) => !keptSecIds.has(Number(sec.section_id)) && toBool(sec.is_active, true)
        );
        await runWithConcurrency(sectionsToDeactivate, 5, (sec) =>
            directusRequest(
                `/items/quality_inspection_sections/${Number(sec.section_id)}`,
                {
                    method: "PATCH",
                    body: JSON.stringify({
                        is_active: 0,
                        updated_at: nowUtc,
                    }),
                },
                "Soft-deactivate removed section"
            )
        );

        // Soft-deactivate removed parameters (is_active = 0)
        const paramsToDeactivate = liveParams.filter(
            (param) => !keptParamIds.has(Number(param.parameter_id)) && toBool(param.is_active, true)
        );
        await runWithConcurrency(paramsToDeactivate, 5, (param) =>
            directusRequest(
                `/items/quality_inspection_parameters/${Number(param.parameter_id)}`,
                {
                    method: "PATCH",
                    body: JSON.stringify({
                        is_active: 0,
                        updated_at: nowUtc,
                        updated_by: actorId,
                    }),
                },
                "Soft-deactivate removed parameter"
            )
        );

        // 5. Compute next revision & insert immutable revision snapshot BEFORE updating template pointer
        const nextRev = nextRevisionCode(liveRevision);
        const docNo = liveTpl.document_no
            ? String(liveTpl.document_no)
            : `${matchedType.doc_prefix}-${String(templateId).padStart(3, "0")}`;

        const candidateHeader: Record<string, unknown> = {
            ...liveTpl,
            document_no: docNo,
            revision: nextRev,
            template_name: normalizedPayload.template_name,
            description: normalizedPayload.description,
            inspection_category: matchedType.category_code,
            inspection_type: matchedType.type_code,
            effective_date: normalizedPayload.effective_date,
            product_type_id: normalizedPayload.product_type_id,
            product_id: normalizedPayload.product_id,
            drawing_ref: normalizedPayload.drawing_ref,
            control_plan_ref: normalizedPayload.control_plan_ref,
            retention_period: normalizedPayload.retention_period,
            sampling_mode: normalizedPayload.sampling.sampling_mode,
            sampling_level: normalizedPayload.sampling.sampling_level,
            fixed_sample_size: normalizedPayload.sampling.fixed_sample_size,
            aql_critical: normalizedPayload.sampling.aql_critical,
            aql_major: normalizedPayload.sampling.aql_major,
            aql_minor: normalizedPayload.sampling.aql_minor,
            ...normalizedPayload.record_fields,
            updated_at: nowUtc,
            updated_by: actorId,
        };

        const snapshotAggregate = assembleTemplateAggregate(
            candidateHeader,
            updatedStandardRows,
            activeSectionRows,
            activeParamRows,
            productTypeMap,
            productMap
        );

        const computedComplianceScore = computeAggregateComplianceScore(snapshotAggregate);
        const nextSnapshot = buildRevisionSnapshot(snapshotAggregate);

        const createdRev = await directusRequest<Record<string, unknown>>(
            "/items/quality_inspection_template_revisions",
            {
                method: "POST",
                body: JSON.stringify({
                    template_id: templateId,
                    document_no: docNo,
                    revision_code: nextRev,
                    effective_date: normalizedPayload.effective_date,
                    change_summary: normalizedPayload.change_summary || null,
                    compliance_score: computedComplianceScore,
                    snapshot_json: nextSnapshot,
                    saved_by: actorId,
                    saved_at: nowUtc,
                }),
            },
            "Create revision snapshot"
        );
        const newRevisionId = relationId(createdRev.revision_id, ["revision_id", "id"]);

        // 6. Final step: commit template header + revision + current_revision_id
        const finalizedTpl = await directusRequest<Record<string, unknown>>(
            `/items/quality_inspection_templates/${templateId}`,
            {
                method: "PATCH",
                body: JSON.stringify({
                    document_no: docNo,
                    revision: nextRev,
                    current_revision_id: newRevisionId,
                    template_name: normalizedPayload.template_name,
                    description: normalizedPayload.description,
                    inspection_category: matchedType.category_code,
                    inspection_type: matchedType.type_code,
                    effective_date: normalizedPayload.effective_date,
                    product_type_id: normalizedPayload.product_type_id,
                    product_id: normalizedPayload.product_id,
                    drawing_ref: normalizedPayload.drawing_ref,
                    control_plan_ref: normalizedPayload.control_plan_ref,
                    retention_period: normalizedPayload.retention_period,
                    sampling_mode: normalizedPayload.sampling.sampling_mode,
                    sampling_level: normalizedPayload.sampling.sampling_level,
                    fixed_sample_size: normalizedPayload.sampling.fixed_sample_size,
                    aql_critical: normalizedPayload.sampling.aql_critical,
                    aql_major: normalizedPayload.sampling.aql_major,
                    aql_minor: normalizedPayload.sampling.aql_minor,
                    ...normalizedPayload.record_fields,
                    updated_at: nowUtc,
                    updated_by: actorId,
                }),
            },
            "Commit QA template update"
        );

        const newRevRecord: QARevisionRecord = {
            revision_id: Number(createdRev.revision_id),
            template_id: templateId,
            document_no: docNo,
            revision_code: nextRev,
            effective_date: normalizedPayload.effective_date,
            change_summary: normalizedPayload.change_summary || null,
            compliance_score: computedComplianceScore,
            saved_by: actorId,
            saved_by_name: actorId ? userNameMap.get(actorId) || null : null,
            saved_at: nowUtc,
            snapshot_json: nextSnapshot,
        };

        const finalAggregate = assembleTemplateAggregate(
            finalizedTpl,
            updatedStandardRows,
            activeSectionRows,
            activeParamRows,
            productTypeMap,
            productMap,
            [newRevRecord, ...formattedLiveRevs]
        );

        return NextResponse.json({
            unchanged: false,
            template: finalAggregate,
        });
    } catch (error) {
        if (error instanceof QAApiError) {
            return NextResponse.json({ error: error.message, code: error.code, meta: error.meta }, { status: error.status });
        }
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to update QA template." },
            { status: 500 }
        );
    }
}

export async function POST(
    _request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params;
        const templateId = Number(id);
        if (!Number.isSafeInteger(templateId) || templateId <= 0) {
            throw new QAApiError("Invalid template ID.", 400, "VALIDATION_ERROR");
        }
        const result = await duplicateTemplateRecord(templateId);
        return NextResponse.json(result);
    } catch (error) {
        if (error instanceof QAApiError) {
            return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
        }
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to duplicate QA template." },
            { status: 500 }
        );
    }
}
