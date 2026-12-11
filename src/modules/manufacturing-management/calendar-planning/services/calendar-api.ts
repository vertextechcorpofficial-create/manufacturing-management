import type { CalendarWorkspacePayload, RunFormInput, ShiftOption } from "../types";

async function handleResponse<T>(res: Response, fallbackMessage: string): Promise<T> {
    if (!res.ok) {
        let errMsg = fallbackMessage;
        try {
            const data = await res.json();
            if (data && data.error) errMsg = data.error;
        } catch {}
        throw new Error(errMsg);
    }
    return res.json() as Promise<T>;
}

export async function fetchCalendarWorkspace(
    endpoint = "/api/manufacturing/calendar-planning"
): Promise<CalendarWorkspacePayload> {
    const res = await fetch(endpoint, { cache: "no-store" });
    return handleResponse<CalendarWorkspacePayload>(res, "Failed to load calendar workspace");
}

export async function createScheduleRun(
    endpoint: string,
    input: RunFormInput
): Promise<{ ok: boolean; data?: { schedule_run_id: number; run_code?: string } }> {
    const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input)
    });
    return handleResponse(res, "Failed to create schedule run");
}

export interface UpdateScheduleRunPayload {
    id: string;
    date?: string;
    dueDate?: string;
    workCenterId?: number;
    shift?: ShiftOption;
    hoursPerShift?: number;
    productId?: number;
    versionId?: number;
    targetQty?: number;
    plannedHours?: number;
    autoSyncHours?: boolean;
    allocatedKg?: number;
    linkedSoId?: string | null;
}

export async function updateScheduleRun(
    endpoint: string,
    payload: UpdateScheduleRunPayload
): Promise<{ ok: boolean }> {
    const res = await fetch(endpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
    });
    return handleResponse(res, "Failed to update schedule run");
}

export async function autoAllocateScheduleRuns(
    endpoint: string,
    updates: { id: string; allocatedKg: number }[]
): Promise<{ ok: boolean }> {
    const res = await fetch(endpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "auto-allocate", updates })
    });
    return handleResponse(res, "Failed to auto-allocate materials");
}

export async function saveRunIngredientAllocations(
    endpoint: string,
    id: string,
    ingredientAllocations: { materialProductId: number; allocatedQty: number }[]
): Promise<{ ok: boolean; totalAllocated: number }> {
    const res = await fetch(endpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ingredientAllocations })
    });
    return handleResponse(res, "Failed to save BOM ingredient allocations");
}

export async function saveRunRouteAssignments(
    endpoint: string,
    id: string,
    routeAssignments: { routeId: number; workCenterId: number }[]
): Promise<{ ok: boolean }> {
    const res = await fetch(endpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, routeAssignments })
    });
    return handleResponse(res, "Failed to save work center assignments");
}

export async function postScheduleRun(
    endpoint: string,
    id: string
): Promise<{ ok: boolean }> {
    const res = await fetch(endpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "post", id })
    });
    return handleResponse(res, "Failed to post schedule run");
}

export async function deleteScheduleRun(
    endpoint: string,
    id: string
): Promise<{ ok: boolean }> {
    const res = await fetch(`${endpoint}?id=${encodeURIComponent(id)}`, {
        method: "DELETE"
    });
    return handleResponse(res, "Failed to delete schedule run");
}
