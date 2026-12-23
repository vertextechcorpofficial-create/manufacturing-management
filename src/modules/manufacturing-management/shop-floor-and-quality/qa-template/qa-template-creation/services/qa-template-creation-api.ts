import {
    QATemplateAggregate,
    QATemplateCreationBootstrapResponse,
    QATemplateSavePayload,
} from "../../shared/types";

const API_BASE = "/api/manufacturing/shop-floor-and-quality/qa-template/qa-template-creation";

export class RevisionConflictError extends Error {
    constructor(
        message: string,
        readonly currentRevision: string,
        readonly currentRevisionId: number | null
    ) {
        super(message);
        this.name = "RevisionConflictError";
    }
}

export interface SaveTemplateResult {
    unchanged: boolean;
    template: QATemplateAggregate;
}

async function parseError(res: Response, fallback: string): Promise<Error> {
    try {
        const body = (await res.json()) as {
            error?: string;
            code?: string;
            current_revision?: string;
            current_revision_id?: number | null;
        };
        if (res.status === 409 && body?.code === "REVISION_CONFLICT") {
            return new RevisionConflictError(
                body.error || "Another user saved a newer revision of this template.",
                body.current_revision || "",
                body.current_revision_id ?? null
            );
        }
        if (body?.error) return new Error(String(body.error));
    } catch {
        // ignore JSON parse errors
    }
    return new Error(fallback);
}

export async function fetchCreationBootstrap(
    templateId: number | null,
    duplicateFromId?: number | null
): Promise<QATemplateCreationBootstrapResponse> {
    const query = templateId
        ? `?templateId=${templateId}`
        : duplicateFromId
          ? `?duplicateFrom=${duplicateFromId}`
          : "";
    const res = await fetch(`${API_BASE}${query}`, { cache: "no-store" });
    if (!res.ok) throw await parseError(res, "Failed to load QA template editor data.");
    return res.json();
}

export async function createQATemplate(payload: QATemplateSavePayload): Promise<SaveTemplateResult> {
    const res = await fetch(API_BASE, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
    });
    if (!res.ok) throw await parseError(res, "Failed to create QA template.");
    return res.json();
}

export async function updateQATemplate(templateId: number, payload: QATemplateSavePayload): Promise<SaveTemplateResult> {
    const res = await fetch(`${API_BASE}/${templateId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
    });
    if (!res.ok) throw await parseError(res, "Failed to update QA template.");
    return res.json();
}

export async function restoreQATemplateFromEditor(
    templateId: number
): Promise<{ restored: boolean; template_id: number; is_active: boolean; updated_at: string }> {
    const res = await fetch(`${API_BASE}/${templateId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restore" }),
    });
    if (!res.ok) throw await parseError(res, "Failed to restore QA template.");
    return res.json();
}

export async function archiveQATemplateFromEditor(
    templateId: number
): Promise<{ archived: boolean; template_id: number; is_active: boolean; updated_at: string }> {
    const res = await fetch(`${API_BASE}/${templateId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "archive" }),
    });
    if (!res.ok) throw await parseError(res, "Failed to archive QA template.");
    return res.json();
}

export async function duplicateQATemplateFromEditor(
    templateId: number
): Promise<{ template: QATemplateAggregate; active: boolean }> {
    const res = await fetch(`${API_BASE}/${templateId}`, {
        method: "POST",
    });
    if (!res.ok) throw await parseError(res, "Failed to duplicate QA template.");
    return res.json();
}
