import { NextResponse } from "next/server";
import {
    assembleTemplateAggregate,
    buildProductDescriptionMap,
    directusRequest,
    duplicateTemplateRecord,
    fetchConfiguredTimeZone,
    normalizeInspectionTypes,
    normalizeProductTypes,
    normalizeStandards,
    QAApiError,
    relationId,
} from "../_shared/server-helpers";
import { QARevisionScheduleSummary } from "@/modules/manufacturing-management/shop-floor-and-quality/qa-template/shared/types";

export async function GET() {
    try {
        const [
            templatesRaw,
            typesRaw,
            standardsRaw,
            templateStandardsRaw,
            sectionsRaw,
            parametersRaw,
            revisionsRaw,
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
            directusRequest<Record<string, unknown>[]>(
                "/items/quality_inspection_template_revisions?fields=revision_id,template_id,revision_code,effective_date&sort=-revision_id&limit=-1",
                {},
                "Fetch template revision schedule"
            ),
            directusRequest<Record<string, unknown>[]>("/items/product_type?limit=-1", {}, "Fetch product types"),
            directusRequest<Record<string, unknown>[]>("/items/products?fields=product_id,description,product_code,product_type,isActive&limit=-1", {}, "Fetch products"),
            fetchConfiguredTimeZone(),
        ]);

        const inspection_types = normalizeInspectionTypes(Array.isArray(typesRaw) ? typesRaw : []);
        const standards = normalizeStandards(Array.isArray(standardsRaw) ? standardsRaw : []);
        const product_types = normalizeProductTypes(Array.isArray(productTypesRaw) ? productTypesRaw : []);

        const productTypeMap = new Map<number, string>(product_types.map((pt) => [pt.id, pt.name]));
        const productMap = buildProductDescriptionMap(Array.isArray(productsRaw) ? productsRaw : []);

        const tplStdList = Array.isArray(templateStandardsRaw) ? templateStandardsRaw : [];
        const secList = Array.isArray(sectionsRaw) ? sectionsRaw : [];
        const paramList = Array.isArray(parametersRaw) ? parametersRaw : [];

        const revSummariesByTpl = new Map<number, QARevisionScheduleSummary[]>();
        for (const r of Array.isArray(revisionsRaw) ? revisionsRaw : []) {
            const tid = relationId(r.template_id, ["template_id", "id"]);
            const rid = relationId(r.revision_id, ["revision_id", "id"]);
            if (!tid || !rid) continue;
            const list = revSummariesByTpl.get(tid) || [];
            list.push({
                revision_id: rid,
                revision_code: String(r.revision_code || "1"),
                effective_date: r.effective_date ? String(r.effective_date).slice(0, 10) : null,
            });
            revSummariesByTpl.set(tid, list);
        }

        const templates = (Array.isArray(templatesRaw) ? templatesRaw : []).map((tpl) => {
            const tid = Number(tpl.template_id);
            return assembleTemplateAggregate(
                tpl,
                tplStdList,
                secList,
                paramList,
                productTypeMap,
                productMap,
                undefined,
                revSummariesByTpl.get(tid) || []
            );
        });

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
    try {
        const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        const sourceId = Number(body?.source_template_id);
        if (!Number.isSafeInteger(sourceId) || sourceId <= 0) {
            throw new QAApiError("A valid source_template_id is required to duplicate a template.", 400, "VALIDATION_ERROR");
        }

        const result = await duplicateTemplateRecord(sourceId);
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
