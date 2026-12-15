import {
    CLOSE_OUT_HISTORY_API,
    COSTING_JOURNAL_API,
    JOB_CLOSE_OUT_API,
} from "../constants";
import type {
    CloseJobOrderPayload,
    CloseOutHistoryResponse,
    CostingJournalResponse,
    JobCloseOutDetailResponse,
    JobCloseOutRegisterResponse,
} from "../types";

export class ProductionCostingApiError extends Error {
    constructor(
        message: string,
        readonly status: number,
        readonly code?: string
    ) {
        super(message);
        this.name = "ProductionCostingApiError";
    }
}

async function parseJson<T>(res: Response, fallback: string): Promise<T> {
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok) {
        const msg =
            (body && typeof body.error === "string" && body.error.trim()) ||
            `${fallback} (HTTP ${res.status})`;
        const code = body && typeof body.code === "string" ? body.code : undefined;
        throw new ProductionCostingApiError(msg, res.status, code);
    }
    return body as T;
}

export async function fetchJobCloseOutRegister(): Promise<JobCloseOutRegisterResponse> {
    const res = await fetch(JOB_CLOSE_OUT_API, { cache: "no-store" });
    return parseJson<JobCloseOutRegisterResponse>(res, "Failed to load Production Finalization register");
}

export async function fetchJobCloseOutDetail(
    jobOrderId: number
): Promise<JobCloseOutDetailResponse> {
    const res = await fetch(`${JOB_CLOSE_OUT_API}/${jobOrderId}`, { cache: "no-store" });
    return parseJson<JobCloseOutDetailResponse>(res, "Failed to load Production Finalization details");
}

export async function executeJobOrderCloseOut(
    jobOrderId: number,
    payload: CloseJobOrderPayload
): Promise<{
    idempotent: boolean;
    closeRunId: number;
    closeNo: string;
    entryNo: string | null;
    jobOrderStatus: string;
    allocatedGoodQty: number;
    capitalizedFgCost: number;
    actualCostPerGoodUnit: number;
}> {
    const res = await fetch(`${JOB_CLOSE_OUT_API}/${jobOrderId}/close`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
    });
    return parseJson(res, "Failed to close Job Order");
}

export async function reverseJobOrderCloseOut(
    jobOrderId: number,
    payload: {
        closeRunId: number;
        confirmJobOrderNo: string;
        reason: string;
    }
): Promise<{
    closeRunId: number;
    closeNo: string;
    reversalEntryNo: string | null;
    jobOrderStatus: string;
}> {
    const res = await fetch(`${JOB_CLOSE_OUT_API}/${jobOrderId}/reverse`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
    });
    return parseJson(res, "Failed to reverse Production Finalization");
}

export async function returnRemainingWipMaterials(
    jobOrderId: number,
    reservationIds?: number[]
): Promise<{
    updatedCount: number;
    totalReturnedQty: number;
}> {
    const res = await fetch(`${JOB_CLOSE_OUT_API}/${jobOrderId}/material-return`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reservationIds }),
    });
    return parseJson(res, "Failed to return remaining WIP materials");
}

export async function fetchCostingJournal(params?: {
    dateFrom?: string;
    dateTo?: string;
}): Promise<CostingJournalResponse> {
    const qs = new URLSearchParams();
    if (params?.dateFrom) qs.set("dateFrom", params.dateFrom);
    if (params?.dateTo) qs.set("dateTo", params.dateTo);
    const query = qs.toString();
    const res = await fetch(`${COSTING_JOURNAL_API}${query ? `?${query}` : ""}`, {
        cache: "no-store",
    });
    return parseJson<CostingJournalResponse>(res, "Failed to load Costing Journal");
}

export async function fetchCloseOutHistory(params?: {
    dateFrom?: string;
    dateTo?: string;
}): Promise<CloseOutHistoryResponse> {
    const qs = new URLSearchParams();
    if (params?.dateFrom) qs.set("dateFrom", params.dateFrom);
    if (params?.dateTo) qs.set("dateTo", params.dateTo);
    const query = qs.toString();
    const res = await fetch(`${CLOSE_OUT_HISTORY_API}${query ? `?${query}` : ""}`, {
        cache: "no-store",
    });
    return parseJson<CloseOutHistoryResponse>(res, "Failed to load Close-Out History");
}
