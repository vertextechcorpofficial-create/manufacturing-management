import type {
    ComponentAnalysisPayload,
    ExclusionRecordRow,
    FilterOptionsPayload,
    ItemMediansPayload,
    ItemTrendPoint,
    LiveForexPayload,
    RegisterDetailPayload,
    RegisterRow,
    SheetAction,
    SheetAttachmentItem,
    SheetDetailPayload,
    SheetPreviewPayload,
    SheetSummaryRow,
} from "../types";

const API_BASE = "/api/manufacturing/financials-and-costing/raw-materials-landed-cost";

export class ApiClientError extends Error {
    constructor(
        public readonly status: number,
        public readonly code: string,
        message: string,
        public readonly details?: Record<string, unknown>
    ) {
        super(message);
        this.name = "ApiClientError";
    }
}

async function parseApiResponse<T>(response: Response): Promise<{ data: T; warning?: string | null }> {
    const raw = await response.text();
    let payload: Record<string, unknown> = {};
    try {
        payload = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    } catch {
        payload = { error: raw || `Request failed (${response.status}).` };
    }

    if (!response.ok) {
        throw new ApiClientError(
            response.status,
            typeof payload.code === "string" ? payload.code : "REQUEST_FAILED",
            typeof payload.error === "string" && payload.error.trim()
                ? payload.error.trim()
                : `Request failed with HTTP ${response.status}.`,
            payload.details && typeof payload.details === "object"
                ? (payload.details as Record<string, unknown>)
                : undefined
        );
    }

    return {
        data: payload.data as T,
        warning: typeof payload.warning === "string" ? payload.warning : null,
    };
}

function buildQuery(params: Record<string, string | number | boolean | null | undefined>): string {
    const sp = new URLSearchParams();
    for (const [key, val] of Object.entries(params)) {
        if (val === null || val === undefined || val === "") continue;
        sp.set(key, String(val));
    }
    return sp.toString();
}

export async function fetchFilterOptions(): Promise<FilterOptionsPayload> {
    const res = await fetch(`${API_BASE}?view=filters`, { cache: "no-store" });
    return (await parseApiResponse<FilterOptionsPayload>(res)).data;
}

export async function fetchLiveForex(base = "PHP", force = false): Promise<LiveForexPayload> {
    const qs = buildQuery({ view: "forex", base, force: force ? "true" : undefined });
    const res = await fetch(`${API_BASE}?${qs}`, { cache: "no-store" });
    return (await parseApiResponse<LiveForexPayload>(res)).data;
}

export async function fetchRegister(params: {
    q?: string;
    supplierId?: string;
    branchId?: string;
    poCurrencyCode?: string;
    dateFromUtc?: string;
    dateToUtc?: string;
    page: number;
    pageSize: number;
}): Promise<{ rows: RegisterRow[]; total: number; page: number; pageSize: number }> {
    const qs = buildQuery({ view: "register", ...params });
    const res = await fetch(`${API_BASE}?${qs}`, { cache: "no-store" });
    return (await parseApiResponse<{ rows: RegisterRow[]; total: number; page: number; pageSize: number }>(res)).data;
}

export async function fetchRegisterDetail(computationId: number): Promise<RegisterDetailPayload> {
    const qs = buildQuery({ view: "register-detail", computationId });
    const res = await fetch(`${API_BASE}?${qs}`, { cache: "no-store" });
    return (await parseApiResponse<RegisterDetailPayload>(res)).data;
}

export async function fetchItemMedians(params: {
    windowMonths: number | null;
    windowFromUtc?: string | null;
    windowToUtc?: string | null;
    productTypeId?: string;
    q?: string;
    driftThresholdPct: number;
    onlyWithPrices?: boolean;
    page: number;
    pageSize: number;
}): Promise<ItemMediansPayload> {
    const qs = buildQuery({
        view: "items",
        windowMonths: params.windowMonths === null ? "all" : params.windowMonths,
        windowFromUtc: params.windowFromUtc,
        windowToUtc: params.windowToUtc,
        productTypeId: params.productTypeId,
        q: params.q,
        driftThresholdPct: params.driftThresholdPct,
        onlyWithPrices: params.onlyWithPrices ? "true" : undefined,
        page: params.page,
        pageSize: params.pageSize,
    });
    const res = await fetch(`${API_BASE}?${qs}`, { cache: "no-store" });
    return (await parseApiResponse<ItemMediansPayload>(res)).data;
}

export async function fetchItemTrend(productId: number): Promise<ItemTrendPoint[]> {
    const qs = buildQuery({ view: "item-trend", productId });
    const res = await fetch(`${API_BASE}?${qs}`, { cache: "no-store" });
    return (await parseApiResponse<ItemTrendPoint[]>(res)).data;
}

export async function fetchComponentAnalysis(params: {
    windowMonths: number | null;
    windowFromUtc?: string | null;
    windowToUtc?: string | null;
    supplierId?: string;
    branchId?: string;
    poCurrencyCode?: string;
}): Promise<ComponentAnalysisPayload> {
    const qs = buildQuery({
        view: "components",
        windowMonths: params.windowMonths === null ? "all" : params.windowMonths,
        windowFromUtc: params.windowFromUtc,
        windowToUtc: params.windowToUtc,
        supplierId: params.supplierId,
        branchId: params.branchId,
        poCurrencyCode: params.poCurrencyCode,
    });
    const res = await fetch(`${API_BASE}?${qs}`, { cache: "no-store" });
    return (await parseApiResponse<ComponentAnalysisPayload>(res)).data;
}

export async function fetchSheets(params: {
    status?: string;
    q?: string;
    page: number;
    pageSize: number;
}): Promise<{ rows: SheetSummaryRow[]; total: number; page: number; pageSize: number }> {
    const qs = buildQuery({ view: "sheets", ...params });
    const res = await fetch(`${API_BASE}?${qs}`, { cache: "no-store" });
    return (await parseApiResponse<{ rows: SheetSummaryRow[]; total: number; page: number; pageSize: number }>(res)).data;
}

export async function fetchSheetDetail(snapshotId: number): Promise<SheetDetailPayload> {
    const qs = buildQuery({ view: "sheet-detail", snapshotId });
    const res = await fetch(`${API_BASE}?${qs}`, { cache: "no-store" });
    return (await parseApiResponse<SheetDetailPayload>(res)).data;
}

export async function previewSheet(input: {
    windowMonths: number | null;
    windowFromUtc?: string | null;
    windowToUtc?: string | null;
    productIds: number[];
}): Promise<SheetPreviewPayload> {
    const res = await fetch(API_BASE, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            action: "preview",
            windowMonths: input.windowMonths,
            windowFromUtc: input.windowFromUtc ?? null,
            windowToUtc: input.windowToUtc ?? null,
            productIds: input.productIds,
        }),
    });
    return (await parseApiResponse<SheetPreviewPayload>(res)).data;
}

export async function createDraftSheetApi(input: {
    windowMonths: number | null;
    windowFromUtc?: string | null;
    windowToUtc: string;
    productIds: number[];
    previewHash: string;
    remarks?: string | null;
    idempotencyKey: string;
    revisedFromSnapshotId?: number | null;
    reversesSnapshotId?: number | null;
}): Promise<{ data: SheetDetailPayload; warning?: string | null }> {
    const res = await fetch(API_BASE, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create-draft", ...input }),
    });
    return parseApiResponse<SheetDetailPayload>(res);
}

export async function updateDraftSheetApi(input: {
    snapshotId: number;
    expectedRevision: number;
    remarks?: string | null;
    refresh?: boolean;
    windowMonths?: number | null;
    windowFromUtc?: string | null;
    windowToUtc?: string;
    productIds?: number[];
    previewHash?: string;
}): Promise<{ data: SheetDetailPayload; warning?: string | null }> {
    const res = await fetch(API_BASE, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update-draft", ...input }),
    });
    return parseApiResponse<SheetDetailPayload>(res);
}

export async function transitionSheetApi(input: {
    snapshotId: number;
    action: SheetAction;
    note?: string | null;
}): Promise<{ data: SheetDetailPayload; warning?: string | null }> {
    const res = await fetch(API_BASE, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
    });
    return parseApiResponse<SheetDetailPayload>(res);
}

export async function excludeAllocationApi(
    allocationId: number,
    reason: string
): Promise<ExclusionRecordRow> {
    const res = await fetch(API_BASE, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "exclude", allocationId, reason }),
    });
    return (await parseApiResponse<ExclusionRecordRow>(res)).data;
}

export async function restoreExclusionApi(
    exclusionId: number,
    reason: string
): Promise<ExclusionRecordRow> {
    const res = await fetch(API_BASE, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restore-exclusion", exclusionId, reason }),
    });
    return (await parseApiResponse<ExclusionRecordRow>(res)).data;
}

export async function uploadAttachmentApi(
    snapshotId: number,
    file: File
): Promise<{ data: SheetAttachmentItem; warning?: string | null }> {
    const fd = new FormData();
    fd.set("snapshotId", String(snapshotId));
    fd.set("file", file, file.name);
    const res = await fetch(`${API_BASE}/attachments`, {
        method: "POST",
        body: fd,
    });
    return parseApiResponse<SheetAttachmentItem>(res);
}

export async function removeAttachmentApi(
    snapshotId: number,
    attachmentId: number
): Promise<{ warning?: string | null }> {
    const res = await fetch(`${API_BASE}/attachments`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ snapshotId, attachmentId }),
    });
    return parseApiResponse<unknown>(res);
}

export function attachmentDownloadUrl(fileId: string, fileName: string): string {
    const qs = buildQuery({ fileId, fileName });
    return `${API_BASE}/attachments?${qs}`;
}
