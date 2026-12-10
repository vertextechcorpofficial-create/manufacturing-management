import { PRODUCTION_INSPECTION_API_BASE, type QueueStatusView } from "../constants";
import type {
    JobOrderHubResponse,
    ProductionInspectionQueueResponse,
    SubmitInspectionRunPayload,
    SubmitInspectionRunResponse,
} from "../types";

export class ApiClientError extends Error {
    constructor(
        message: string,
        readonly status: number,
        readonly code?: string
    ) {
        super(message);
        this.name = "ApiClientError";
    }
}

async function parseJsonResponse<T>(response: Response, fallbackMessage: string): Promise<T> {
    const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok) {
        const message =
            (payload && typeof payload.error === "string" && payload.error.trim()) ||
            `${fallbackMessage} (HTTP ${response.status})`;
        const code = payload && typeof payload.code === "string" ? payload.code : undefined;
        throw new ApiClientError(message, response.status, code);
    }
    return payload as T;
}

export async function fetchProductionInspectionQueue(options: {
    statusView?: QueueStatusView;
    page?: number;
    pageSize?: number;
    dateFrom?: string;
    dateTo?: string;
} = {}): Promise<ProductionInspectionQueueResponse> {
    const params = new URLSearchParams();
    if (options.statusView) params.set("statusView", options.statusView);
    if (options.page) params.set("page", String(options.page));
    if (options.pageSize) params.set("pageSize", String(options.pageSize));
    if (options.dateFrom) params.set("dateFrom", options.dateFrom);
    if (options.dateTo) params.set("dateTo", options.dateTo);

    const qs = params.toString();
    const res = await fetch(`${PRODUCTION_INSPECTION_API_BASE}${qs ? `?${qs}` : ""}`, {
        cache: "no-store",
    });
    return parseJsonResponse<ProductionInspectionQueueResponse>(
        res,
        "Failed to load Production Inspection queue"
    );
}

export async function fetchJobOrderHub(jobOrderId: number): Promise<JobOrderHubResponse> {
    const res = await fetch(`${PRODUCTION_INSPECTION_API_BASE}/${jobOrderId}`, {
        cache: "no-store",
    });
    return parseJsonResponse<JobOrderHubResponse>(res, "Failed to load Job Order inspection workspace");
}

export async function submitProductionInspectionRun(
    jobOrderId: number,
    payload: SubmitInspectionRunPayload
): Promise<SubmitInspectionRunResponse> {
    const res = await fetch(`${PRODUCTION_INSPECTION_API_BASE}/${jobOrderId}/runs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
    });
    return parseJsonResponse<SubmitInspectionRunResponse>(res, "Failed to save inspection record");
}

export async function voidProductionInspectionRun(
    jobOrderId: number,
    runId: number,
    voidReason: string
): Promise<{
    runId: number;
    voidedAt: string;
    jobOrderStatus: string;
    revertedToForQa: boolean;
}> {
    const res = await fetch(`${PRODUCTION_INSPECTION_API_BASE}/${jobOrderId}/runs/${runId}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ void_reason: voidReason }),
    });
    return parseJsonResponse(res, "Failed to void inspection record");
}

export async function reconcileJobOrderInspectionStatus(jobOrderId: number): Promise<{
    jobOrderStatus: string;
    transitioned: boolean;
    message: string;
}> {
    const res = await fetch(`${PRODUCTION_INSPECTION_API_BASE}/${jobOrderId}/reconcile-status`, {
        method: "POST",
    });
    return parseJsonResponse(res, "Failed to update Job Order status");
}
