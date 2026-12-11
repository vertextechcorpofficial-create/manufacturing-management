export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
    CostingServerError,
    requireProductionCostingAccess,
} from "../../_shared/server-helpers";

const DIRECTUS_URL = (
    process.env.DIRECTUS_URL ||
    process.env.NEXT_PUBLIC_API_BASE_URL ||
    ""
).replace(/\/+$/, "");
const DIRECTUS_TOKEN = process.env.DIRECTUS_STATIC_TOKEN || "";
const SPRING_API_BASE = (process.env.SPRING_API_BASE_URL || "").replace(/\/+$/, "");

function directusHeaders(): Record<string, string> {
    const h: Record<string, string> = { "Content-Type": "application/json" };
    if (DIRECTUS_TOKEN) h.Authorization = `Bearer ${DIRECTUS_TOKEN}`;
    return h;
}

async function getSpringToken(): Promise<string | undefined> {
    try {
        const cookieStore = await cookies();
        return (
            cookieStore.get("vos_mm_springboot_token")?.value ||
            cookieStore.get("vos_mm_access_token")?.value ||
            cookieStore.get("token")?.value
        );
    } catch {
        return undefined;
    }
}

async function handleLots(searchParams: URLSearchParams) {
    const filterBranchId = searchParams.get("branch_id") ? Number(searchParams.get("branch_id")) : null;
    const timestamp = Date.now();

    const [unitsRes, branchesRes] = await Promise.all([
        fetch(
            `${DIRECTUS_URL}/items/units?limit=-1&fields=unit_id,unit_name,unit_shortcut&_t=${timestamp}`,
            { headers: directusHeaders(), cache: "no-store" }
        ).catch(() => null),
        fetch(
            `${DIRECTUS_URL}/items/branches?limit=-1&fields=id,branch_name,branch_code,isActive,isBadStock,bad_stock_branch_id&_t=${timestamp}`,
            { headers: directusHeaders(), cache: "no-store" }
        ).catch(() => null),
    ]);

    const unitsJson = unitsRes && unitsRes.ok ? await unitsRes.json().catch(() => ({})) : {};
    const branchesJson = branchesRes && branchesRes.ok ? await branchesRes.json().catch(() => ({})) : {};
    const unitsList: Array<Record<string, unknown>> = Array.isArray(unitsJson.data) ? unitsJson.data : [];
    const branchesList: Array<Record<string, unknown>> = Array.isArray(branchesJson.data) ? branchesJson.data : [];

    const unitMap = new Map<number, string>();
    for (const u of unitsList) {
        const id = Number(u.unit_id || 0);
        if (id > 0) unitMap.set(id, String(u.unit_name || u.unit_shortcut || ""));
    }
    const branchMap = new Map<number, Record<string, unknown>>();
    for (const b of branchesList) {
        const id = Number(b.id || 0);
        if (id > 0) branchMap.set(id, b);
    }

    const targetBranchIds = new Set<number>();
    if (filterBranchId && Number.isFinite(filterBranchId) && filterBranchId > 0) {
        targetBranchIds.add(filterBranchId);
        const primary = branchMap.get(filterBranchId);
        const badId = Number(primary?.bad_stock_branch_id || 0);
        if (badId > 0) targetBranchIds.add(badId);
    }

    let branchFilter = "";
    if (targetBranchIds.size === 1) {
        branchFilter = `&filter[branch_id][_eq]=${Array.from(targetBranchIds)[0]}`;
    } else if (targetBranchIds.size > 1) {
        branchFilter = `&filter[branch_id][_in]=${Array.from(targetBranchIds).join(",")}`;
    }

    const res = await fetch(
        `${DIRECTUS_URL}/items/mm_lots?limit=-1&sort=-updated_at,-created_at,-lot_id&fields=*${branchFilter}&_t=${timestamp}`,
        { headers: directusHeaders(), cache: "no-store" }
    );
    if (!res.ok) {
        const txt = await res.text().catch(() => "");
        return NextResponse.json({ error: `Failed to fetch mm_lots: ${txt}` }, { status: res.status });
    }
    const json = await res.json().catch(() => ({}));
    const rows: Array<Record<string, unknown>> = Array.isArray(json.data) ? json.data : [];

    const enriched = rows.map((r) => {
        const bId = Number(r.branch_id || 0);
        const b = branchMap.get(bId);
        const uId = r.unit_id !== null && r.unit_id !== undefined ? Number(r.unit_id) : null;
        const branchIsBad = Boolean(
            b && (Number(b.isBadStock) === 1 || b.isBadStock === true || b.isBadStock === "1")
        );
        return {
            ...r,
            unit_name: uId ? unitMap.get(uId) || undefined : undefined,
            branch_name: b?.branch_name ? String(b.branch_name) : undefined,
            branch_code: b?.branch_code ? String(b.branch_code) : undefined,
            branch_is_bad_stock: branchIsBad,
            is_bad_stock: branchIsBad || Boolean(r.is_bad_stock),
        };
    });

    return NextResponse.json(enriched);
}

async function handleInventoryLots(searchParams: URLSearchParams) {
    const branchId = searchParams.get("branch_id");
    const productId = searchParams.get("product_id");
    const lotId = searchParams.get("lot_id");
    const qaStatus = searchParams.get("qa_status");
    const status = searchParams.get("status");

    const targetBranchIds: number[] = [];
    if (branchId && Number(branchId) > 0) {
        targetBranchIds.push(Number(branchId));
        try {
            const bRes = await fetch(
                `${DIRECTUS_URL}/items/branches/${branchId}?fields=id,bad_stock_branch_id`,
                { headers: directusHeaders(), cache: "no-store" }
            );
            if (bRes.ok) {
                const bJson = await bRes.json();
                const badId = Number(bJson?.data?.bad_stock_branch_id || 0);
                if (badId > 0) targetBranchIds.push(badId);
            }
        } catch {
            // ignore twin branch lookup error
        }
    }

    const filters: Record<string, unknown> = {};
    if (targetBranchIds.length === 1) filters.branch_id = { _eq: targetBranchIds[0] };
    else if (targetBranchIds.length > 1) filters.branch_id = { _in: targetBranchIds };
    if (productId) filters.product_id = { _eq: Number(productId) };
    if (lotId) filters.lot_id = { _eq: Number(lotId) };
    if (qaStatus) filters.qa_status = { _eq: qaStatus };
    if (status) filters.status = { _eq: status };

    const queryStr =
        Object.keys(filters).length > 0 ? `&filter=${encodeURIComponent(JSON.stringify(filters))}` : "";
    const fields =
        "*,lot_id.lot_id,lot_id.lot_name,lot_id.branch_id,branch_id.id,branch_id.branch_name,branch_id.branch_code,product_id.product_id,product_id.description,product_id.product_name,product_id.product_code,product_id.product_type,product_id.product_category.category_name,product_id.unit_of_measurement.unit_name";

    const res = await fetch(
        `${DIRECTUS_URL}/items/mm_inventory_lots?limit=-1&fields=${fields}${queryStr}`,
        { headers: directusHeaders(), cache: "no-store" }
    );
    if (!res.ok) {
        const txt = await res.text().catch(() => "");
        return NextResponse.json({ error: `Failed to fetch mm_inventory_lots: ${txt}` }, { status: res.status });
    }
    const json = await res.json().catch(() => ({}));
    const rows: Array<Record<string, unknown>> = Array.isArray(json.data) ? json.data : [];

    // Prefer products.description over product_name for display
    const mapped = rows.map((r) => {
        if (r.product_id && typeof r.product_id === "object") {
            const p = r.product_id as Record<string, unknown>;
            const desc = String(p.description || "").trim();
            if (desc) {
                return { ...r, product_id: { ...p, product_name: desc } };
            }
        }
        return r;
    });

    return NextResponse.json(mapped);
}

async function handleBatchOnhand(searchParams: URLSearchParams) {
    if (!SPRING_API_BASE) {
        return NextResponse.json(
            { error: "SPRING_API_BASE_URL is not configured." },
            { status: 503 }
        );
    }

    const branch = searchParams.get("branch") || searchParams.get("branch_id");
    const product = searchParams.get("product") || searchParams.get("product_id");
    const mmLot = searchParams.get("mmLot") || searchParams.get("mmLotId") || searchParams.get("mm_lot_id");
    const batchNo = searchParams.get("batchNo") || searchParams.get("batch_no");
    const condition = searchParams.get("inventoryCondition") || searchParams.get("inventory_condition");

    const token = await getSpringToken();
    const reqHeaders: Record<string, string> = { Accept: "application/json" };
    if (token) {
        reqHeaders.Authorization = `Bearer ${token}`;
        reqHeaders.Cookie = `vos_mm_access_token=${token}`;
    }

    let list: Array<Record<string, unknown>> = [];
    let ok = false;
    let lastStatus = 502;
    let lastError = "Failed to load batch on-hand from Spring Boot.";

    try {
        const allRes = await fetch(`${SPRING_API_BASE}/api/mm-batch-onhand/all`, {
            headers: reqHeaders,
            cache: "no-store",
        });
        if (allRes.ok) {
            const data = await allRes.json();
            list = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : [];
            ok = true;
        } else {
            lastStatus = allRes.status;
            lastError = (await allRes.text().catch(() => "")) || `Spring Boot HTTP ${allRes.status}`;
        }
    } catch (err) {
        lastError = err instanceof Error ? err.message : lastError;
    }

    if (!ok) {
        const q = new URLSearchParams();
        if (branch) q.set("branch", branch);
        if (product) q.set("product", product);
        if (mmLot) q.set("mmLot", mmLot);
        if (batchNo) q.set("batchNo", batchNo);
        if (condition) q.set("inventoryCondition", condition);
        if (q.toString()) {
            const fRes = await fetch(`${SPRING_API_BASE}/api/mm-batch-onhand/filter?${q.toString()}`, {
                headers: reqHeaders,
                cache: "no-store",
            });
            if (fRes.ok) {
                const data = await fRes.json();
                list = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : [];
                ok = true;
            } else {
                lastStatus = fRes.status;
                lastError = (await fRes.text().catch(() => "")) || `Spring Boot HTTP ${fRes.status}`;
            }
        }
    }

    if (!ok) {
        return NextResponse.json({ error: lastError }, { status: lastStatus });
    }

    // Filter to requested branch (+ twin bad-stock branch if any) and optional filters
    const allowedBranches = new Set<number>();
    if (branch && Number(branch) > 0) {
        allowedBranches.add(Number(branch));
        try {
            const bRes = await fetch(
                `${DIRECTUS_URL}/items/branches/${branch}?fields=id,bad_stock_branch_id`,
                { headers: directusHeaders(), cache: "no-store" }
            );
            if (bRes.ok) {
                const bJson = await bRes.json();
                const badId = Number(bJson?.data?.bad_stock_branch_id || 0);
                if (badId > 0) allowedBranches.add(badId);
            }
        } catch {
            // ignore
        }
    }

    const filtered = list.filter((row) => {
        if (allowedBranches.size > 0) {
            const bId = Number(row.branchId ?? row.branch_id ?? 0);
            if (!allowedBranches.has(bId)) return false;
        }
        if (product) {
            const pId = Number(row.productId ?? row.product_id ?? 0);
            if (pId !== Number(product)) return false;
        }
        if (mmLot) {
            const lId = Number(row.mmLotId ?? row.mm_lot_id ?? row.lotId ?? row.lot_id ?? 0);
            if (lId !== Number(mmLot)) return false;
        }
        if (batchNo) {
            const b = String(row.batchNo ?? row.batch_no ?? "").trim().toLowerCase();
            if (b !== batchNo.trim().toLowerCase()) return false;
        }
        if (condition) {
            const c = String(row.inventoryCondition ?? row.inventory_condition ?? "").trim().toUpperCase();
            if (c !== condition.trim().toUpperCase()) return false;
        }
        return true;
    });

    return NextResponse.json(filtered);
}

export async function GET(request: Request) {
    try {
        await requireProductionCostingAccess();
        const { searchParams } = new URL(request.url);
        const resource = (searchParams.get("resource") || "").trim().toLowerCase();

        if (resource === "lots") return handleLots(searchParams);
        if (resource === "inventory-lots") return handleInventoryLots(searchParams);
        if (resource === "batch-onhand") return handleBatchOnhand(searchParams);

        return NextResponse.json(
            { error: "Invalid resource parameter. Expected lots, inventory-lots, or batch-onhand." },
            { status: 400 }
        );
    } catch (err) {
        if (err instanceof CostingServerError) {
            return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
        }
        return NextResponse.json(
            { error: err instanceof Error ? err.message : "Lot tracking lookup failed." },
            { status: 500 }
        );
    }
}
