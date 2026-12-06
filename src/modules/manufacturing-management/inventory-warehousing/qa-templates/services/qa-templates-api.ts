import { QATemplate, Unit } from "../types";

const API_BASE = "/api/manufacturing/inventory-warehousing/qa-templates";

async function parseError(res: Response, fallback: string): Promise<Error> {
    try {
        const err = await res.json();
        if (err?.error) return new Error(String(err.error));
    } catch { }
    return new Error(fallback);
}

export async function fetchQATemplates(): Promise<QATemplate[]> {
    const res = await fetch(`${API_BASE}/templates`, { cache: "no-store" });
    if (!res.ok) throw await parseError(res, "Failed to load QA templates.");
    return res.json();
}

export async function fetchUnits(): Promise<Unit[]> {
    const res = await fetch(`${API_BASE}/units`, { cache: "no-store" });
    if (!res.ok) throw await parseError(res, "Failed to load units of measurement.");
    return res.json();
}

export async function createQATemplate(template: Omit<QATemplate, "template_id">): Promise<QATemplate> {
    const res = await fetch(`${API_BASE}/templates`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(template)
    });
    if (!res.ok) throw await parseError(res, "Failed to create QA template.");
    return res.json();
}

export async function updateQATemplate(templateId: number, template: Partial<QATemplate>): Promise<QATemplate> {
    const res = await fetch(`${API_BASE}/templates/${templateId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(template)
    });
    if (!res.ok) throw await parseError(res, "Failed to update QA template.");
    return res.json();
}
