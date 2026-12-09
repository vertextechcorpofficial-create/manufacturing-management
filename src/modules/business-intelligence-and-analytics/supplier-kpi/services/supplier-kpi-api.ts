import type { SupplierKpiWorkspacePayload } from "@/modules/business-intelligence-and-analytics/supplier-kpi/types";

export interface FetchSupplierKpiOptions {
    signal?: AbortSignal;
    forceRefresh?: boolean;
}

export async function fetchSupplierKpiWorkspace(
    endpoint = "/api/bia/supplier-kpi",
    options: FetchSupplierKpiOptions = {}
): Promise<SupplierKpiWorkspacePayload> {
    const url = options.forceRefresh
        ? `${endpoint}${endpoint.includes("?") ? "&" : "?"}refresh=true`
        : endpoint;

    const res = await fetch(url, {
        cache: "no-store",
        signal: options.signal
    });

    if (!res.ok) {
        let message = "Failed to load Supplier KPI dashboard data.";
        try {
            const json = (await res.json()) as { error?: string };
            if (json?.error) message = json.error;
        } catch {
            // fallback to default message
        }
        throw new Error(message);
    }

    return (await res.json()) as SupplierKpiWorkspacePayload;
}
