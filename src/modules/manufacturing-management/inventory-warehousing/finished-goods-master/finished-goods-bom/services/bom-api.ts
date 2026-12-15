import {
    Product,
    ProductVersion,
    OperationType,
    WorkCenter,
    QATemplate,
    Unit,
    BFFCatalogProduct,
    RouteStep
} from "../types";
import type { DraftSectionStatus } from "../components/DraftContextHeader";

const API_BASE = "/api/manufacturing/inventory-warehousing/finished-goods-master/finished-goods-bom";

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
            parentProduct: !p.parent_id,
            status: (p.isActive === false ? "Inactive" : "Active") as "Active" | "Inactive",
            isActive: p.isActive !== false,
            bom: [],
            routings: [],
            cost_per_unit: p.cost_per_unit ? Number(p.cost_per_unit) : undefined
        };
    });

    return { products, allCatalogProducts: raw };
}

export async function fetchOperations(): Promise<OperationType[]> {
    const res = await fetch(`${API_BASE}/operations`, { cache: "no-store" });
    if (!res.ok) throw await parseError(res, "Failed to load operations.");
    return res.json();
}

export async function fetchWorkCenters(): Promise<WorkCenter[]> {
    const res = await fetch(`${API_BASE}/work-centers`, { cache: "no-store" });
    if (!res.ok) throw await parseError(res, "Failed to load work centers.");
    return res.json();
}

export async function fetchQATemplates(): Promise<QATemplate[]> {
    const res = await fetch(`${API_BASE}/qa-templates`, { cache: "no-store" });
    if (!res.ok) throw await parseError(res, "Failed to load QA templates.");
    return res.json();
}

export async function fetchUnits(): Promise<Unit[]> {
    const res = await fetch(`${API_BASE}/units`, { cache: "no-store" });
    if (!res.ok) throw await parseError(res, "Failed to load units.");
    return res.json();
}

export async function fetchVersions(productId: number): Promise<ProductVersion[]> {
    const res = await fetch(`${API_BASE}/versions?productId=${productId}`, { cache: "no-store" });
    if (!res.ok) throw await parseError(res, "Failed to load versions.");
    return res.json();
}

export async function fetchActiveDrafts(productId: number): Promise<Record<string, unknown>[]> {
    const res = await fetch(`${API_BASE}/versions/drafts?productId=${productId}`, { cache: "no-store" });
    if (!res.ok) throw await parseError(res, "Failed to load active drafts.");
    const json = await res.json();
    return Array.isArray(json.drafts) ? json.drafts : [];
}

export async function fetchApprovedVersionDetails(productId: number, versionId: number): Promise<ProductVersion | null> {
    const res = await fetch(`${API_BASE}/bom-details?productId=${productId}&versionId=${versionId}`, { cache: "no-store" });
    if (!res.ok) throw await parseError(res, "Failed to load version BOM details.");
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
    isAutoBaseQty?: boolean;
}): Promise<{ draftId?: number; versionName?: string; draft?: Record<string, unknown> }> {
    const res = await fetch(`${API_BASE}/versions/drafts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
    });
    if (!res.ok) throw await parseError(res, "Failed to create version draft.");
    return res.json();
}

export async function saveBomDraftSection(payload: {
    draftId: number;
    details: {
        base_quantity: number;
        expected_yield_percentage: number;
        is_auto_base_qty?: boolean;
        uom_id?: number;
    };
    routes: RouteStep[];
    bomStatus?: DraftSectionStatus;
}): Promise<{ success: boolean; draft: Record<string, unknown>; recheckTriggered?: string[] }> {
    const res = await fetch(`${API_BASE}/versions/drafts`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            draftId: payload.draftId,
            action: "save",
            details: payload.details,
            routes: payload.routes,
            sectionReadiness: payload.bomStatus ? { bom_status: payload.bomStatus } : undefined
        })
    });
    if (!res.ok) throw await parseError(res, "Failed to save BOM draft.");
    return res.json();
}
