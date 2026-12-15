import type { CalendarPlanningFeedResponse, IncomingShipment } from "../types";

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

export async function fetchShipments(): Promise<IncomingShipment[]> {
    const res = await fetch("/api/manufacturing/procurement/shipments");
    return handleResponse<IncomingShipment[]>(res, "Failed to load shipments");
}

export async function fetchCalendarPlanningFeed(): Promise<CalendarPlanningFeedResponse> {
    const res = await fetch("/api/manufacturing/calendar-of-schedule", { cache: "no-store" });
    return handleResponse<CalendarPlanningFeedResponse>(res, "Failed to load calendar planning feed");
}
