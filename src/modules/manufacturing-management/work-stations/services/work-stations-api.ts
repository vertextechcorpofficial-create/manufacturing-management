import type {
    WorkStationRecord,
    AssetRecord,
    DepartmentRecord,
    ProductionLineRecord,
} from "../types";

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
    try {
        const body = (await res.json()) as { error?: string; message?: string };
        if (typeof body?.error === "string" && body.error.trim()) return body.error.trim();
        if (typeof body?.message === "string" && body.message.trim()) return body.message.trim();
    } catch {
        // Ignore JSON parse failure and use fallback
    }
    return fallback;
}

export async function fetchWorkCenters(): Promise<WorkStationRecord[]> {
    const res = await fetch("/api/manufacturing/work-stations", { cache: "no-store" });
    if (!res.ok) {
        throw new Error(await readErrorMessage(res, "Failed to fetch work stations"));
    }
    return res.json();
}

export async function createWorkCenter(
    workCenter: Omit<WorkStationRecord, "work_center_id">
): Promise<{ success: boolean; workCenter: WorkStationRecord }> {
    const res = await fetch("/api/manufacturing/work-stations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(workCenter),
    });
    if (!res.ok) {
        throw new Error(await readErrorMessage(res, "Failed to create work station"));
    }
    return res.json();
}

export async function saveWorkCenter(
    workCenterId: number,
    workCenter: Partial<WorkStationRecord>
): Promise<{ success: boolean; workCenter: WorkStationRecord }> {
    const res = await fetch(`/api/manufacturing/work-stations/${workCenterId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(workCenter),
    });
    if (!res.ok) {
        throw new Error(await readErrorMessage(res, "Failed to update work station"));
    }
    return res.json();
}

export async function fetchAssets(): Promise<AssetRecord[]> {
    const res = await fetch("/api/manufacturing/work-stations/assets", { cache: "no-store" });
    if (!res.ok) {
        throw new Error(await readErrorMessage(res, "Failed to fetch work station assets"));
    }
    return res.json();
}

export async function fetchDepartments(): Promise<DepartmentRecord[]> {
    const res = await fetch("/api/manufacturing/work-stations/departments", { cache: "no-store" });
    if (!res.ok) {
        throw new Error(await readErrorMessage(res, "Failed to fetch departments"));
    }
    return res.json();
}

export async function fetchProductionLines(): Promise<ProductionLineRecord[]> {
    const res = await fetch("/api/manufacturing/work-stations/production-lines", { cache: "no-store" });
    if (!res.ok) {
        throw new Error(await readErrorMessage(res, "Failed to fetch production lines"));
    }
    return res.json();
}

export async function createProductionLine(
    lineName: string
): Promise<{ success: boolean; productionLine: ProductionLineRecord }> {
    const res = await fetch("/api/manufacturing/work-stations/production-lines", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ line_name: lineName }),
    });
    if (!res.ok) {
        throw new Error(await readErrorMessage(res, "Failed to create production line"));
    }
    return res.json();
}
