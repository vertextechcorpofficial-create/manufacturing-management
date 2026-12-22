import type {
    AddSupplierQuoteInput,
    AddSupplierQuoteResult,
    AuditLogPayload,
    FilterOptionsPayload,
    FilterState,
    ItemsListPayload,
    SaveItemQuotesResult,
    SaveQuoteLineInput,
    SoftDeleteQuoteResult,
} from "../types";

const BASE_API = "/api/manufacturing/financials-and-costing/raw-materials-landed-cost";

interface ApiEnvelope<T> {
    data?: T;
    error?: string;
    code?: string;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
    const response = await fetch(url, {
        ...init,
        cache: "no-store",
        headers: {
            "Content-Type": "application/json",
            ...(init?.headers || {}),
        },
    });

    const payload = (await response.json().catch(() => null)) as ApiEnvelope<T> | null;
    if (!response.ok) {
        const message =
            payload?.error || `Request failed with HTTP ${response.status}.`;
        throw new Error(message);
    }
    if (!payload || payload.data === undefined) {
        throw new Error("Server returned an empty response.");
    }
    return payload.data;
}

export async function fetchFilters(): Promise<FilterOptionsPayload> {
    return requestJson<FilterOptionsPayload>(`${BASE_API}?view=filters`);
}

function buildListParams(filters: FilterState, exportAll = false): URLSearchParams {
    const params = new URLSearchParams({ view: "list" });
    if (filters.q.trim()) params.set("q", filters.q.trim());
    if (filters.productTypeId) params.set("productTypeId", String(filters.productTypeId));
    if (filters.supplierId) params.set("supplierId", String(filters.supplierId));
    if (filters.onlyWithQuotes) params.set("onlyWithQuotes", "true");
    if (filters.underThreeSuppliers) params.set("underThreeSuppliers", "true");
    if (filters.sortBy) params.set("sortBy", filters.sortBy);
    if (exportAll) {
        params.set("exportAll", "true");
    } else {
        params.set("page", String(filters.page));
        params.set("pageSize", String(filters.pageSize));
    }
    return params;
}

export async function fetchItemList(filters: FilterState): Promise<ItemsListPayload> {
    return requestJson<ItemsListPayload>(`${BASE_API}?${buildListParams(filters, false).toString()}`);
}

export async function fetchExportItems(filters: FilterState): Promise<ItemsListPayload> {
    return requestJson<ItemsListPayload>(`${BASE_API}?${buildListParams(filters, true).toString()}`);
}

export async function fetchAuditLog(params: {
    productId: number;
    actionType?: string | null;
    q?: string;
    page?: number;
    pageSize?: number;
    exportAll?: boolean;
}): Promise<AuditLogPayload> {
    const qs = new URLSearchParams({
        view: "audit",
        productId: String(params.productId),
    });
    if (params.actionType) qs.set("actionType", params.actionType);
    if (params.q?.trim()) qs.set("q", params.q.trim());
    if (params.exportAll) {
        qs.set("exportAll", "true");
    } else {
        qs.set("page", String(params.page ?? 1));
        qs.set("pageSize", String(params.pageSize ?? 20));
    }
    return requestJson<AuditLogPayload>(`${BASE_API}?${qs.toString()}`);
}

export async function addSupplierQuote(
    productId: number,
    quote: AddSupplierQuoteInput
): Promise<AddSupplierQuoteResult> {
    return requestJson<AddSupplierQuoteResult>(BASE_API, {
        method: "POST",
        body: JSON.stringify({
            action: "add-supplier-quote",
            productId,
            quote,
        }),
    });
}

export async function softDeleteSupplierQuote(
    productId: number,
    quoteId: number,
    reason: string
): Promise<SoftDeleteQuoteResult> {
    return requestJson<SoftDeleteQuoteResult>(BASE_API, {
        method: "POST",
        body: JSON.stringify({
            action: "soft-delete-quote",
            productId,
            quoteId,
            reason,
        }),
    });
}

export async function saveItemQuotes(
    productId: number,
    quotes: SaveQuoteLineInput[]
): Promise<SaveItemQuotesResult> {
    return requestJson<SaveItemQuotesResult>(BASE_API, {
        method: "POST",
        body: JSON.stringify({
            action: "save-item-quotes",
            productId,
            quotes,
        }),
    });
}
