import { v4 as uuidv4 } from "uuid";
import type {
    CancellationPreviewData,
    JobOrderDetailApiResponse,
    QueueApiResponse,
    ShiftWorkspaceApiResponse,
    TraceabilityHistoryApiResponse,
    WorkCenterInfo,
} from "../types";

const API_BASE = "/api/manufacturing/shop-floor-and-quality/shop-floor-execution";

async function parseJsonOrThrow<T>(res: Response, fallbackMessage: string): Promise<T> {
    const payload = await res.json().catch(() => null);
    if (!res.ok) {
        const msg = (payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string")
            ? payload.error
            : fallbackMessage;
        throw new Error(msg);
    }
    if (payload === null) {
        throw new Error(fallbackMessage);
    }
    return payload as T;
}

export async function fetchProductionQueue(signal?: AbortSignal): Promise<QueueApiResponse> {
    const res = await fetch(`${API_BASE}/job-order-queue`, { cache: "no-store", signal });
    return parseJsonOrThrow<QueueApiResponse>(res, "Unable to load the production queue.");
}

export async function fetchJobOrderDetail(jobOrderId: number, signal?: AbortSignal): Promise<JobOrderDetailApiResponse> {
    const res = await fetch(`${API_BASE}/job-order/${encodeURIComponent(String(jobOrderId))}`, {
        cache: "no-store",
        signal,
    });
    return parseJsonOrThrow<JobOrderDetailApiResponse>(res, "Unable to load order details.");
}

export async function runOrderWorkflowAction(
    jobOrderId: number,
    payload: {
        action:
            | "initialize"
            | "start-production"
            | "place-on-hold"
            | "resume-production"
            | "complete-production"
            | "terminate-production";
        remarks?: string;
        resolutionRemarks?: string;
        evidenceFile?: File | null;
        joRouteId?: number | null;
        workCenterId?: number | null;
    }
): Promise<unknown> {
    const { evidenceFile, ...rest } = payload;
    const bodyObj = {
        ...rest,
        idempotencyKey: uuidv4(),
    };
    const init: RequestInit = { method: "POST" };

    if (payload.action === "place-on-hold" || payload.action === "terminate-production") {
        const fd = new FormData();
        fd.set("payload", JSON.stringify(bodyObj));
        if (evidenceFile) fd.set("image", evidenceFile, evidenceFile.name);
        init.body = fd;
    } else {
        init.headers = { "Content-Type": "application/json" };
        init.body = JSON.stringify(bodyObj);
    }

    const res = await fetch(`${API_BASE}/job-order/${encodeURIComponent(String(jobOrderId))}/workflow`, init);
    return parseJsonOrThrow(res, "Unable to complete the requested order action.");
}

export async function fetchCancellationPreview(jobOrderId: number, signal?: AbortSignal): Promise<CancellationPreviewData> {
    const res = await fetch(`${API_BASE}/job-order/${encodeURIComponent(String(jobOrderId))}/cancellation`, {
        cache: "no-store",
        signal,
    });
    const json = await parseJsonOrThrow<{ data: CancellationPreviewData }>(res, "Unable to load material return preview.");
    return json.data;
}

export async function submitCancellationOrReturn(
    jobOrderId: number,
    payload: {
        action: "cancel-and-return" | "return-materials";
        reason?: string;
        evidenceFile?: File | null;
    }
): Promise<unknown> {
    const init: RequestInit = { method: "POST" };
    if (payload.action === "cancel-and-return") {
        const fd = new FormData();
        fd.set("payload", JSON.stringify({ action: payload.action, joId: jobOrderId, reason: payload.reason }));
        if (payload.evidenceFile) fd.set("image", payload.evidenceFile, payload.evidenceFile.name);
        init.body = fd;
    } else {
        init.headers = { "Content-Type": "application/json" };
        init.body = JSON.stringify({ action: payload.action, joId: jobOrderId, reason: payload.reason });
    }
    const res = await fetch(`${API_BASE}/job-order/${encodeURIComponent(String(jobOrderId))}/cancellation`, init);
    return parseJsonOrThrow(res, "Unable to process cancellation or material return.");
}

export async function fetchAssignableWorkstations(jobOrderId?: number, signal?: AbortSignal): Promise<{
    data: WorkCenterInfo[];
    productionLines: Array<{ production_line_id: number; line_name: string }>;
    applicableWorkCenterIds: number[];
    routeOptions: Array<{
        joRouteId: number;
        sequenceOrder: number;
        status: string | null;
        currentWorkCenterId: number | null;
        workCenterIds: number[];
    }>;
}> {
    const query = jobOrderId ? `?mode=workstations&joId=${encodeURIComponent(String(jobOrderId))}` : "?mode=workstations";
    const res = await fetch(`${API_BASE}/workstation-operators${query}`, { cache: "no-store", signal });
    const json = await parseJsonOrThrow<Record<string, unknown>>(res, "Unable to load workstations.");
    return {
        data: Array.isArray(json.data) ? (json.data as WorkCenterInfo[]) : [],
        productionLines: Array.isArray(json.productionLines)
            ? (json.productionLines as Array<{ production_line_id: number; line_name: string }>)
            : [],
        applicableWorkCenterIds: Array.isArray(json.applicableWorkCenterIds) ? (json.applicableWorkCenterIds as number[]) : [],
        routeOptions: Array.isArray(json.routeOptions) ? (json.routeOptions as Array<{
            joRouteId: number;
            sequenceOrder: number;
            status: string | null;
            currentWorkCenterId: number | null;
            workCenterIds: number[];
        }>) : [],
    };
}

export async function fetchBreakdownEligibility(jobOrderId: number, routeId: number): Promise<{
    eligible: boolean;
    message?: string;
}> {
    const res = await fetch(
        `${API_BASE}/workstation-operators?mode=breakdown-eligibility&jobOrderId=${encodeURIComponent(String(jobOrderId))}&routeId=${encodeURIComponent(String(routeId))}`,
        { cache: "no-store" }
    );
    return parseJsonOrThrow(res, "Unable to check breakdown eligibility.");
}

export async function manageStepOperator(payload: {
    action: "assign-operator" | "start-timer" | "stop-timer" | "remove-operator" | "swap-operator" | "edit-times";
    taskId: number;
    userId: number;
    joId: string;
    routeOperatorId?: number;
    routingId?: number;
    replacementUserId?: number;
    startedAt?: string;
    stoppedAt?: string;
    changeReason?: string;
    requestId?: string;
}): Promise<unknown> {
    const res = await fetch(`${API_BASE}/workstation-operators`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            ...payload,
            requestId: payload.requestId || `${payload.action}:${payload.taskId}:${payload.userId}:${uuidv4()}`,
        }),
    });
    return parseJsonOrThrow(res, "Unable to update operator assignment or timer.");
}

export async function reportStepBreakdown(input: {
    jobOrderId: number;
    joRouteId: number;
    reason: string;
    reportedYieldQuantity: number;
    files: File[];
}): Promise<unknown> {
    const fd = new FormData();
    fd.set(
        "payload",
        JSON.stringify({
            action: "report-workstation-breakdown",
            jobOrderId: input.jobOrderId,
            joRouteId: input.joRouteId,
            reason: input.reason,
            reportedYieldQuantity: input.reportedYieldQuantity,
            idempotencyKey: uuidv4(),
        })
    );
    input.files.forEach((f) => fd.append("evidenceFiles", f, f.name));
    const res = await fetch(`${API_BASE}/workstation-operators`, {
        method: "POST",
        body: fd,
    });
    return parseJsonOrThrow(res, "Unable to submit machine breakdown report.");
}

export async function completeProductionStep(taskId: number): Promise<unknown> {
    const res = await fetch(`${API_BASE}/workstation-operators`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "complete-step", taskId }),
    });
    return parseJsonOrThrow(res, "Unable to complete production step.");
}

export async function saveStepWorkstations(
    jobOrderId: number,
    assignments: Array<{ joRouteId: number; workCenterId: number }>
): Promise<unknown> {
    const res = await fetch(`${API_BASE}/workstation-operators`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "assign-route-workstations", jobOrderId, assignments }),
    });
    return parseJsonOrThrow(res, "Unable to save workstation assignments.");
}

export async function fetchShiftWorkspace(jobOrderId: number, signal?: AbortSignal): Promise<ShiftWorkspaceApiResponse> {
    const res = await fetch(`${API_BASE}/shift-output-logging?joId=${encodeURIComponent(String(jobOrderId))}`, {
        cache: "no-store",
        signal,
    });
    return parseJsonOrThrow<ShiftWorkspaceApiResponse>(res, "Unable to load shift output workspace.");
}

export async function saveShiftDraft(input: {
    jobOrderId: number;
    sessionKey: string;
    payload: Record<string, unknown>;
}): Promise<{ draft: { sessionKey: string; revision: number; savedAt: string } }> {
    const res = await fetch(`${API_BASE}/shift-output-logging`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            action: "save-draft",
            jobOrderId: input.jobOrderId,
            sessionKey: input.sessionKey,
            payload: input.payload,
        }),
    });
    return parseJsonOrThrow(res, "Unable to save shift draft.");
}

export async function discardShiftDraft(input: {
    jobOrderId: number;
    sessionKey: string;
}): Promise<{ success: boolean }> {
    const res = await fetch(`${API_BASE}/shift-output-logging`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            action: "discard-draft",
            jobOrderId: input.jobOrderId,
            sessionKey: input.sessionKey,
        }),
    });
    return parseJsonOrThrow(res, "Unable to discard shift draft.");
}

const fileKeyMap = new WeakMap<File, string>();

export async function submitShiftOutputLog(payload: {
    sessionKey: string;
    joId: number;
    shiftName: string;
    productionDate: string;
    yieldQty: number;
    rejectedQty: number;
    scrapQty: number;
    remarks?: string | null;
    rejectionReasonId?: number | string | null;
    rejectionRemarks?: string | null;
    varianceReason?: string | null;
    approveVariance?: boolean;
    materialsConsumed: Array<{
        joMaterialId: number;
        reservationId: number;
        productId: number;
        mmLotId: number;
        inventoryLotId: number;
        batchNo: string;
        uomId: number;
        actualQty: number;
    }>;
    evidenceFiles: File[];
}): Promise<unknown> {
    const { evidenceFiles, ...sessionPayload } = payload;
    const fd = new FormData();
    fd.set(
        "payload",
        JSON.stringify({
            ...sessionPayload,
            sessionScope: "JOB_ORDER",
            taskId: null,
            workCenterId: null,
        })
    );
    const keys = evidenceFiles.map((file) => {
        let key = fileKeyMap.get(file);
        if (!key) {
            key = uuidv4();
            fileKeyMap.set(file, key);
        }
        return key;
    });
    fd.set("inspectorEvidenceKeys", JSON.stringify(keys));
    evidenceFiles.forEach((file) => fd.append("inspectorEvidence", file, file.name));

    const res = await fetch(`${API_BASE}/shift-output-logging`, {
        method: "POST",
        body: fd,
    });
    return parseJsonOrThrow(res, "Unable to submit shift output.");
}

export async function resumePendingShift(jobOrderId: number, sessionKey: string): Promise<unknown> {
    const res = await fetch(`${API_BASE}/shift-output-logging`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resume-session", jobOrderId, sessionKey }),
    });
    return parseJsonOrThrow(res, "Unable to resume pending shift session.");
}

export async function cancelPendingShift(jobOrderId: number, sessionKey: string, reason: string): Promise<unknown> {
    const res = await fetch(`${API_BASE}/shift-output-logging`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel-session", jobOrderId, sessionKey, reason }),
    });
    return parseJsonOrThrow(res, "Unable to cancel pending shift session.");
}

export async function addFloorMaterialStock(payload: {
    jobOrderId: number;
    joMaterialId: number;
    productId: number;
    uomId?: number | null;
    remarks?: string;
    allocations: Array<{
        sourceType: "RAW_MATERIAL" | "MANUFACTURING";
        receiptId?: number | null;
        mmLotId?: number | null;
        inventoryLotId?: number | null;
        batchNo: string;
        quantity: number;
    }>;
}): Promise<unknown> {
    const res = await fetch(`${API_BASE}/shift-output-logging`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            action: "top-up-material",
            ...payload,
            idempotencyKey: uuidv4(),
        }),
    });
    return parseJsonOrThrow(res, "Unable to issue additional floor stock.");
}

export async function fetchTraceabilityAndHistory(
    jobOrderId: number,
    signal?: AbortSignal
): Promise<TraceabilityHistoryApiResponse> {
    const res = await fetch(`${API_BASE}/traceability-history?joId=${encodeURIComponent(String(jobOrderId))}`, {
        cache: "no-store",
        signal,
    });
    return parseJsonOrThrow<TraceabilityHistoryApiResponse>(res, "Unable to load traceability and activity history.");
}
