import { NextResponse } from "next/server";
import {
    assertUniqueActiveScope,
    directusRequest,
    QAApiError,
    relationId,
    requireUtcNow,
    resolveAuthenticatedActorId,
    toBool,
} from "../../_shared/server-helpers";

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

        const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        if (!body || typeof body.is_active !== "boolean") {
            throw new QAApiError("Boolean is_active flag is required.", 400, "VALIDATION_ERROR");
        }

        const actorId = await resolveAuthenticatedActorId();
        const nowUtc = requireUtcNow();

        if (body.is_active) {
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
                    is_active: body.is_active ? 1 : 0,
                    updated_at: nowUtc,
                    updated_by: actorId,
                }),
            },
            body.is_active ? "Restore QA template" : "Archive QA template"
        );

        return NextResponse.json({
            template_id: Number(updated.template_id),
            is_active: toBool(updated.is_active, body.is_active),
            updated_at: updated.updated_at ? String(updated.updated_at) : nowUtc,
            updated_by: actorId,
        });
    } catch (error) {
        if (error instanceof QAApiError) {
            return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
        }
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to update QA template status." },
            { status: 500 }
        );
    }
}
