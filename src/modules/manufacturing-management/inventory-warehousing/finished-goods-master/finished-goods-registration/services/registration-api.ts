import {
    Product,
    Brand,
    Category,
    Unit,
    BFFCatalogProduct,
    ProductClass,
    ProductSegment,
    ProductSection
} from "../types";

export type RegisterFormField =
    | "title"
    | "sku"
    | "brandId"
    | "categoryId"
    | "parentId"
    | "baseUom"
    | "uomCount"
    | "densityFactor"
    | "expectedYield"
    | "shelfLife"
    | "maintainingQuantity"
    | "versionName";

export type RegisterFormErrors = Partial<Record<RegisterFormField, string>>;

export interface RegisterFormState {
    title: string;
    sku: string;
    baseUom: string;
    targetSellingPrice: string;
    barcode: string;
    densityFactor: string;
    expectedYield: string;
    versionName: string;
    brandId: string;
    categoryId: string;
    description: string;
    costPerUnit: string;
    uomCount: string;
    classId: string;
    segmentId: string;
    sectionId: string;
    shelfLife: string;
    maintainingQuantity: string;
    hasBom: boolean;
    productImage: string;
    parentId: string;
    supplierIds: string[];
}

export const INITIAL_REGISTER_FORM: RegisterFormState = {
    title: "",
    sku: "",
    baseUom: "",
    targetSellingPrice: "",
    barcode: "",
    densityFactor: "",
    expectedYield: "100",
    versionName: "v1.0",
    brandId: "",
    categoryId: "",
    description: "",
    costPerUnit: "",
    uomCount: "",
    classId: "",
    segmentId: "",
    sectionId: "",
    shelfLife: "",
    maintainingQuantity: "",
    hasBom: true,
    productImage: "",
    parentId: "",
    supplierIds: []
};

const API_BASE = "/api/manufacturing/inventory-warehousing/finished-goods-master/finished-goods-registration";

export function extractId(value: unknown): number | undefined {
    if (value === null || value === undefined || value === "") return undefined;
    if (typeof value === "number") {
        return Number.isFinite(value) && value > 0 ? value : undefined;
    }
    if (typeof value === "string") {
        const parsed = Number(value.trim());
        return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
    }
    if (typeof value === "object") {
        const obj = value as Record<string, unknown>;
        const candidate = obj.category_id ?? obj.brand_id ?? obj.unit_id ?? obj.id ?? obj.class_id ?? obj.segment_id ?? obj.section_id ?? obj.product_id;
        return extractId(candidate);
    }
    return undefined;
}

export function normalizeProductActiveState(value: unknown): boolean {
    if (value === undefined || value === null) return true;
    if (typeof value === "boolean") return value;
    if (typeof value === "number") return value !== 0;
    if (typeof value === "string") {
        return value.trim().toLowerCase() !== "false" && value.trim() !== "0";
    }
    return true;
}

export function resolveProductMasterStatus(statusValue: unknown, isActiveValue: unknown): "Active" | "Inactive" {
    const isActive = normalizeProductActiveState(isActiveValue);
    if (!isActive) return "Inactive";
    if (typeof statusValue === "string") {
        const s = statusValue.trim().toLowerCase();
        if (s === "inactive" || s === "archived" || s === "disabled" || s === "deactivated" || s === "draft") {
            return "Inactive";
        }
    }
    return "Active";
}

function isFinishedGoodCatalogProduct(p: BFFCatalogProduct): boolean {
    const pt: unknown = p.product_type;
    let typeId: number | null = null;
    if (typeof pt === "number") typeId = pt;
    else if (typeof pt === "string" && pt.trim() !== "") typeId = Number(pt);
    else if (pt && typeof pt === "object") {
        const obj = pt as { id?: unknown };
        if (obj.id !== undefined) typeId = Number(obj.id);
    }
    if (typeId === 389 || typeId === 390) return false;
    return true;
}

async function parseError(res: Response, fallback: string): Promise<Error & { fields?: Record<string, string>; code?: string }> {
    let msg = fallback;
    let code: string | undefined;
    let fields: Record<string, string> | undefined;
    try {
        const errJson = await res.json();
        if (errJson?.error) msg = String(errJson.error);
        if (errJson?.code) code = String(errJson.code);
        if (errJson?.fields && typeof errJson.fields === "object") fields = errJson.fields;
    } catch { }
    const error = new Error(msg) as Error & { fields?: Record<string, string>; code?: string };
    error.code = code;
    error.fields = fields;
    return error;
}

export async function fetchFinishedGoodsProducts(search?: string): Promise<Product[]> {
    const query = new URLSearchParams();
    if (search) query.append("search", search);
    query.append("limit", "-1");
    query.append("excludeRollup", "true");

    const res = await fetch(`${API_BASE}/products?${query.toString()}`, { cache: "no-store" });
    if (!res.ok) throw await parseError(res, "Failed to load finished goods.");
    const data: BFFCatalogProduct[] = await res.json();

    return data
        .filter(isFinishedGoodCatalogProduct)
        .map((p) => {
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
                expectedYieldPercent: 100,
                targetSellingPrice: Number(p.price_per_unit || 0),
                parentProduct: parentId === null,
                parent_id: parentId,
                status: resolvedStatus,
                isActive: resolvedStatus === "Active",
                bom: [],
                routings: [],
                densityFactor: p.density_factor ? Number(p.density_factor) : 1.0,
                product_brand: extractId(p.product_brand),
                product_category: extractId(p.product_category),
                product_class: extractId(p.product_class),
                product_segment: extractId(p.product_segment),
                product_section: extractId(p.product_section),
                product_shelf_life: p.product_shelf_life ? Number(p.product_shelf_life) : undefined,
                cost_per_unit: p.cost_per_unit ? Number(p.cost_per_unit) : undefined,
                unit_of_measurement_count: p.unit_of_measurement_count ? Number(p.unit_of_measurement_count) : undefined,
                maintaining_quantity: p.maintaining_quantity !== undefined && p.maintaining_quantity !== null ? Number(p.maintaining_quantity) : null,
                product_image: p.product_image || undefined,
                created_at: p.created_at ?? null,
                created_by: p.created_by ?? null,
                updated_at: p.updated_at ?? null,
                updated_by: p.updated_by ?? null,
                has_versions: Boolean(p.has_versions),
                has_bom: p.has_bom === undefined || p.has_bom === null
                    ? Boolean(p.has_versions)
                    : (p.has_bom === 1 || p.has_bom === true || String(p.has_bom).trim() === "1" || String(p.has_bom).trim().toLowerCase() === "true")
            };
        });
}

export interface PrimaryVersionSummary {
    version_id: number;
    version_name: string;
    is_primary: boolean;
}

export async function fetchPrimaryVersionsMap(): Promise<Record<string, PrimaryVersionSummary>> {
    const res = await fetch(`${API_BASE}/primary-versions`, { cache: "no-store" });
    if (!res.ok) throw await parseError(res, "Failed to load primary versions.");
    return res.json();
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

export async function fetchUnits(): Promise<Unit[]> {
    const res = await fetch(`${API_BASE}/units`, { cache: "no-store" });
    if (!res.ok) throw await parseError(res, "Failed to load units.");
    return res.json();
}

export async function fetchClasses(): Promise<ProductClass[]> {
    const res = await fetch(`${API_BASE}/classes`, { cache: "no-store" });
    if (!res.ok) throw await parseError(res, "Failed to load product classes.");
    return res.json();
}

export async function fetchSegments(): Promise<ProductSegment[]> {
    const res = await fetch(`${API_BASE}/segments`, { cache: "no-store" });
    if (!res.ok) throw await parseError(res, "Failed to load segments.");
    return res.json();
}

export async function fetchSections(): Promise<ProductSection[]> {
    const res = await fetch(`${API_BASE}/sections`, { cache: "no-store" });
    if (!res.ok) throw await parseError(res, "Failed to load sections.");
    return res.json();
}

export async function createBrand(name: string): Promise<Brand> {
    const res = await fetch(`${API_BASE}/brands`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brand_name: name })
    });
    if (!res.ok) throw await parseError(res, "Failed to create brand.");
    return res.json();
}

export async function createCategory(name: string): Promise<Category> {
    const res = await fetch(`${API_BASE}/categories`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category_name: name })
    });
    if (!res.ok) throw await parseError(res, "Failed to create category.");
    return res.json();
}

export async function createClass(name: string): Promise<ProductClass> {
    const res = await fetch(`${API_BASE}/classes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ class_name: name })
    });
    if (!res.ok) throw await parseError(res, "Failed to create class.");
    return res.json();
}

export async function createSegment(name: string): Promise<ProductSegment> {
    const res = await fetch(`${API_BASE}/segments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ segment_name: name })
    });
    if (!res.ok) throw await parseError(res, "Failed to create segment.");
    return res.json();
}

export async function createSection(name: string): Promise<ProductSection> {
    const res = await fetch(`${API_BASE}/sections`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ section_name: name })
    });
    if (!res.ok) throw await parseError(res, "Failed to create section.");
    return res.json();
}

export async function registerProduct(payload: Record<string, unknown>): Promise<{ product?: { product_id: number }; product_id?: number }> {
    const res = await fetch(`${API_BASE}/products`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
    });
    if (!res.ok) throw await parseError(res, "Failed to register finished good.");
    return res.json();
}

export async function updateProduct(productId: number, updates: Record<string, unknown>): Promise<{ success: boolean; data?: unknown }> {
    const res = await fetch(`${API_BASE}/products`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ product_id: productId, ...updates })
    });
    if (!res.ok) throw await parseError(res, "Failed to update product details.");
    return res.json();
}
