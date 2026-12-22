import {
    Product,
    ProductVersion,
    WorkCenter,
    BFFCatalogProduct,
    Brand,
    Category
} from "../types";

const API_BASE = "/api/manufacturing/inventory-warehousing/finished-goods-master/finished-goods-summary";

export interface PrimaryVersionSummary {
    version_id: number;
    version_name: string;
    is_primary: boolean;
}

function extractId(value: unknown): number | undefined {
    if (value === null || value === undefined || value === "") return undefined;
    if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : undefined;
    if (typeof value === "string") {
        const parsed = Number(value.trim());
        return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
    }
    if (typeof value === "object") {
        const obj = value as Record<string, unknown>;
        const candidate = obj.category_id ?? obj.brand_id ?? obj.unit_id ?? obj.id ?? obj.product_id;
        return extractId(candidate);
    }
    return undefined;
}

function resolveProductMasterStatus(statusValue: unknown, isActiveValue: unknown): "Active" | "Inactive" {
    const isActive = isActiveValue === undefined || isActiveValue === null
        ? true
        : typeof isActiveValue === "boolean"
            ? isActiveValue
            : typeof isActiveValue === "number"
                ? isActiveValue !== 0
                : String(isActiveValue).trim().toLowerCase() !== "false" && String(isActiveValue).trim() !== "0";
    if (!isActive) return "Inactive";
    if (typeof statusValue === "string") {
        const s = statusValue.trim().toLowerCase();
        if (s === "inactive" || s === "archived" || s === "disabled" || s === "deactivated" || s === "draft") {
            return "Inactive";
        }
    }
    return "Active";
}

async function parseError(res: Response, fallback: string): Promise<Error> {
    try {
        const err = await res.json();
        if (err?.error) return new Error(String(err.error));
    } catch { }
    return new Error(fallback);
}

function isFinishedGood(p: BFFCatalogProduct): boolean {
    const pt: unknown = p.product_type;
    let typeId: number | null = null;
    if (typeof pt === "number") typeId = pt;
    else if (typeof pt === "string" && pt.trim() !== "") typeId = Number(pt);
    else if (pt && typeof pt === "object") {
        const obj = pt as { id?: unknown };
        if (obj.id !== undefined) typeId = Number(obj.id);
    }
    return typeId !== 389 && typeId !== 390;
}

export async function fetchCatalogAndFinishedGoods(): Promise<{
    products: Product[];
    allCatalogProducts: BFFCatalogProduct[];
}> {
    const res = await fetch(`${API_BASE}/products?limit=-1&excludeRollup=true`, { cache: "no-store" });
    if (!res.ok) throw await parseError(res, "Failed to load products.");
    const raw: BFFCatalogProduct[] = await res.json();

    const products: Product[] = raw.filter(isFinishedGood).map((p) => {
        const rawUom: unknown = p.unit_of_measurement;
        const parsedUomId = rawUom && typeof rawUom === "object"
            ? Number((rawUom as { unit_id?: unknown; id?: unknown }).unit_id ?? (rawUom as { id?: unknown }).id)
            : Number(rawUom);
        const parentId = extractId(p.parent_id) ?? null;
        const resolvedStatus = resolveProductMasterStatus((p as unknown as { status?: string }).status, p.isActive);
        return {
            id: String(p.product_id),
            sku: p.product_code || `SKU-${p.product_id}`,
            title: p.product_name,
            description: p.short_description || p.description || "",
            identityKey: p.description || null,
            barcode: p.barcode || "",
            baseUom: p.unit_of_measurement?.unit_shortcut || p.unit_of_measurement?.unit_name || "PCS",
            baseUomId: Number.isFinite(parsedUomId) && parsedUomId > 0 ? parsedUomId : null,
            expectedYieldPercent: 100,
            targetSellingPrice: Number(p.price_per_unit || 0),
            parentProduct: parentId === null,
            parent_id: parentId,
            product_brand: extractId(p.product_brand),
            product_category: extractId(p.product_category),
            status: resolvedStatus,
            isActive: resolvedStatus === "Active",
            bom: [],
            routings: [],
            cost_per_unit: p.cost_per_unit ? Number(p.cost_per_unit) : undefined
        };
    });

    return { products, allCatalogProducts: raw };
}

export async function fetchBrands(): Promise<Brand[]> {
    const res = await fetch(`${API_BASE}/brands`, { cache: "no-store" });
    if (!res.ok) throw await parseError(res, "Failed to load brands.");
    return res.json();
}

export async function fetchCategories(): Promise<Category[]> {
    const res = await fetch(`${API_BASE}/categories`, { cache: "no-store" });
    if (!res.ok) throw await parseError(res, "Failed to load categories.");
    return res.json();
}

export async function fetchPrimaryVersionsMap(): Promise<Record<string, PrimaryVersionSummary>> {
    const res = await fetch(`${API_BASE}/primary-versions`, { cache: "no-store" });
    if (!res.ok) throw await parseError(res, "Failed to load primary versions.");
    return res.json();
}

export async function fetchWorkCenters(): Promise<WorkCenter[]> {
    const res = await fetch(`${API_BASE}/work-centers`, { cache: "no-store" });
    if (!res.ok) throw await parseError(res, "Failed to load work centers.");
    return res.json();
}

export async function fetchVersions(productId: number): Promise<ProductVersion[]> {
    const res = await fetch(`${API_BASE}/versions?productId=${productId}`, { cache: "no-store" });
    if (!res.ok) throw await parseError(res, "Failed to load versions.");
    return res.json();
}

export async function fetchActiveDrafts(productId: number): Promise<Record<string, unknown>[]> {
    const res = await fetch(`${API_BASE}/versions/drafts?productId=${productId}`, { cache: "no-store" });
    if (!res.ok) throw await parseError(res, "Failed to load drafts.");
    const json = await res.json();
    return Array.isArray(json.drafts) ? json.drafts : [];
}

export async function fetchApprovedVersionDetails(productId: number, versionId: number): Promise<ProductVersion | null> {
    const res = await fetch(`${API_BASE}/bom-details?productId=${productId}&versionId=${versionId}`, { cache: "no-store" });
    if (!res.ok) throw await parseError(res, "Failed to load active version details.");
    return res.json();
}

export async function initiateDraft(payload: {
    productId: number;
    mode?: "blank" | "duplicate";
    sourceVersionId?: number | null;
    sourceDraftId?: number | null;
    versionName?: string;
    baseQuantity?: number;
    uomId?: number;
    expectedYieldPercentage?: number;
}): Promise<{ draftId?: number; versionName?: string; draft?: Record<string, unknown> }> {
    const res = await fetch(`${API_BASE}/versions/drafts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
    });
    if (!res.ok) throw await parseError(res, "Failed to create version draft.");
    return res.json();
}

export async function setPrimaryVersion(productId: number, versionId: number): Promise<{ success: boolean }> {
    const res = await fetch(`${API_BASE}/versions`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_primary", productId, versionId })
    });
    if (!res.ok) throw await parseError(res, "Failed to set primary version.");
    return res.json();
}

export async function archiveVersion(productId: number, versionId: number): Promise<{ success: boolean }> {
    const res = await fetch(`${API_BASE}/versions`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "archive", productId, versionId })
    });
    if (!res.ok) throw await parseError(res, "Failed to archive version.");
    return res.json();
}

export async function submitDraftForApproval(draftId: number): Promise<{ success: boolean }> {
    const res = await fetch(`${API_BASE}/versions/drafts`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ draftId, action: "submit" })
    });
    if (!res.ok) throw await parseError(res, "Failed to submit draft for approval.");
    return res.json();
}

export async function reopenDraft(draftId: number): Promise<{ success: boolean }> {
    const res = await fetch(`${API_BASE}/versions/drafts`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ draftId, action: "reopen" })
    });
    if (!res.ok) throw await parseError(res, "Failed to reopen draft for editing.");
    return res.json();
}

export async function cancelDraft(draftId: number, reason: string): Promise<{ success: boolean }> {
    const res = await fetch(`${API_BASE}/versions/drafts`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ draftId, action: "cancel", reason })
    });
    if (!res.ok) throw await parseError(res, "Failed to cancel revision draft.");
    return res.json();
}
