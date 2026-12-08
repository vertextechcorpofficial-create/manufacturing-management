import { QATemplateAggregate, QATemplateListResponse } from "../../shared/types";

const API_BASE = "/api/manufacturing/shop-floor-and-quality/qa-template/qa-template-list";

async function parseError(res: Response, fallback: string): Promise<Error> {
    try {
        const body = (await res.json()) as { error?: string };
        if (body?.error) return new Error(String(body.error));
    } catch {
        // ignore JSON parse errors
    }
    return new Error(fallback);
}

export async function fetchQATemplateList(): Promise<QATemplateListResponse> {
    const res = await fetch(API_BASE, { cache: "no-store" });
    if (!res.ok) throw await parseError(res, "Failed to load QA template list.");
    return res.json();
}

export async function duplicateQATemplate(sourceTemplateId: number): Promise<QATemplateAggregate> {
    const res = await fetch(API_BASE, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source_template_id: sourceTemplateId }),
    });
    if (!res.ok) throw await parseError(res, "Failed to duplicate QA template.");
    const data = (await res.json()) as { template: QATemplateAggregate };
    return data.template;
}

export async function toggleQATemplateActive(
    templateId: number,
    isActive: boolean
): Promise<{ template_id: number; is_active: boolean; updated_at: string }> {
    const res = await fetch(`${API_BASE}/${templateId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_active: isActive }),
    });
    if (!res.ok) {
        throw await parseError(res, isActive ? "Failed to restore QA template." : "Failed to archive QA template.");
    }
    return res.json();
}
