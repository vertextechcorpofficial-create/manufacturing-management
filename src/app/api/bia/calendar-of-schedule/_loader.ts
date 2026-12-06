import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import type {
    CalendarWorkspacePayload,
    FinishedGoodOption,
    SalesOrderOption,
    ScheduledRun,
    ShiftOption,
    WorkCenterOption
} from "@/modules/business-intelligence-and-analytics/calendar-of-schedule/types";

const DIRECTUS_URL = process.env.NEXT_PUBLIC_API_BASE_URL || "";
const DIRECTUS_TOKEN = process.env.DIRECTUS_STATIC_TOKEN || "";

function getDirectusHeaders(overrideToken?: string | null): Record<string, string> {
    const h: Record<string, string> = {
        "Content-Type": "application/json"
    };
    const token = overrideToken || DIRECTUS_TOKEN;
    if (token) {
        h["Authorization"] = `Bearer ${token}`;
    }
    return h;
}

interface SpringBatchOnhandRow {
    product_id?: number;
    productId?: number;
    onhand_quantity?: number | string | null;
    onhandQuantity?: number | string | null;
    inventory_condition?: string | null;
    inventoryCondition?: string | null;
}

async function fetchSpringOnhandByProduct(): Promise<Map<number, number>> {
    const onhandByProduct = new Map<number, number>();
    const springBaseUrl =
        process.env.SPRING_API_BASE_URL?.trim().replace(/\/+$/, "") ||
        process.env.NEXT_PUBLIC_SPRING_API_URL?.trim().replace(/\/+$/, "") ||
        "";

    if (!springBaseUrl) return onhandByProduct;

    let token = "";
    const cookiePairs: string[] = [];
    try {
        const cookieStore = await cookies();
        for (const cookieName of ["vos_mm_springboot_token", "vos_mm_access_token", "token"]) {
            const val = cookieStore.get(cookieName)?.value?.trim();
            if (val) {
                cookiePairs.push(`${cookieName}=${val}`);
                if (!token) token = val;
            }
        }
    } catch {
        // Cookie context fallback
    }

    const springHeaders: Record<string, string> = { Accept: "application/json" };
    if (token) {
        springHeaders["Authorization"] = `Bearer ${token}`;
        if (cookiePairs.length > 0) {
            springHeaders["Cookie"] = cookiePairs.join("; ");
        }
    }

    try {
        const res = await fetch(`${springBaseUrl}/api/mm-batch-onhand/all`, {
            headers: springHeaders,
            cache: "no-store"
        });
        if (!res.ok) return onhandByProduct;
        const json = await res.json();
        const rows: SpringBatchOnhandRow[] = Array.isArray(json)
            ? json
            : Array.isArray(json?.data)
            ? json.data
            : [];

        for (const row of rows) {
            const cond = String(row.inventory_condition ?? row.inventoryCondition ?? "GOOD").toUpperCase();
            if (cond === "EXPIRED" || cond === "DAMAGED" || cond === "QUARANTINED") continue;
            const pid = Number(row.product_id ?? row.productId ?? 0);
            const qty = Number(row.onhand_quantity ?? row.onhandQuantity ?? 0);
            if (!pid || !Number.isFinite(qty) || qty <= 0) continue;
            onhandByProduct.set(pid, (onhandByProduct.get(pid) || 0) + qty);
        }
    } catch {
        // Fallback to empty map on network error
    }

    return onhandByProduct;
}

interface DirectusScheduleRunRow {
    schedule_run_id: number;
    run_code?: string | null;
    branch_id?: number | null;
    schedule_date?: string | null;
    product_id: number;
    version_id?: number | null;
    work_center_id: number;
    shift_option?: string | null;
    target_quantity?: number | string | null;
    planned_hours?: number | string | null;
    auto_sync_hours?: number | boolean | null;
    allocated_material_kg?: number | string | null;
    sales_order_id?: number | null;
    status?: string | null;
}

interface DirectusPlanningSpecRow {
    product_id: number;
    std_units_per_hour?: number | string | null;
    primary_material_product_id?: number | null;
    material_ratio_kg_per_unit?: number | string | null;
}

interface DirectusProductTypeRow {
    id: number;
    name?: string | null;
}

interface DirectusProductRow {
    product_id: number;
    product_code?: string | null;
    product_name?: string | null;
    product_type?: number | null;
    unit_of_measurement?: number | null;
    isActive?: number | boolean | null;
    has_bom?: number | boolean | null;
}

interface DirectusVersionRow {
    version_id: number;
    product_id: number;
    status?: string | null;
    is_primary?: number | boolean | null;
}

interface DirectusUnitRow {
    unit_id: number;
    unit_name?: string | null;
    unit_shortcut?: string | null;
}

interface DirectusWorkCenterRow {
    work_center_id: number;
    work_center_name?: string | null;
    is_active?: number | boolean | null;
}

interface DirectusSalesOrderRow {
    order_id: number;
    order_no?: string | null;
    customer_code?: string | null;
    due_date?: string | null;
    delivery_date?: string | null;
    order_status?: string | null;
}

interface DirectusSalesOrderDetailRow {
    detail_id: number;
    order_id: number;
    product_id: number;
    ordered_quantity?: number | null;
}

interface DirectusCustomerRow {
    customer_code: string;
    customer_name?: string | null;
    store_name?: string | null;
}

function normalizeDateOnly(value: unknown): string {
    if (typeof value !== "string" || !value.trim()) {
        return new Date().toISOString().split("T")[0];
    }
    return value.trim().split("T")[0];
}

function mapShiftOption(raw: string | null | undefined): ShiftOption {
    if (raw === "Night Shift" || raw === "Mid Shift" || raw === "Day Shift") return raw;
    const val = String(raw ?? "").toLowerCase();
    if (val.includes("night") || val === "24") return "Night Shift";
    if (val.includes("mid") || val === "12") return "Mid Shift";
    return "Day Shift";
}

function parseSoIdToNumeric(linkedSoId: string | null | undefined): number | null {
    if (!linkedSoId) return null;
    const cleaned = String(linkedSoId).replace(/^SO-/i, "").trim();
    const num = Number(cleaned);
    return Number.isFinite(num) && num > 0 ? num : null;
}

async function fetchItems<T>(path: string, headers: Record<string, string>): Promise<T[]> {
    const res = await fetch(`${DIRECTUS_URL}${path}`, { headers, cache: "no-store" });
    if (!res.ok) {
        throw new Error(`Directus ${res.status} for ${path}`);
    }
    const json = (await res.json()) as { data?: T[] };
    return Array.isArray(json.data) ? json.data : [];
}

export async function GET() {
    try {
        if (!DIRECTUS_URL) {
            return NextResponse.json(
                { error: "Directus API base URL is not configured." },
                { status: 500 }
            );
        }

        const directusHeaders = getDirectusHeaders();

        const [
            runsRes,
            specsRes,
            productTypesRes,
            productsRes,
            versionsRes,
            unitsRes,
            workCentersRes,
            salesOrdersRes,
            soDetailsRes,
            customersRes,
            onhandByProduct
        ] = await Promise.all([
            fetchItems<DirectusScheduleRunRow>(
                "/items/bia_calendar_schedule_runs?limit=-1&sort=-schedule_date,-schedule_run_id&filter[status][_neq]=Cancelled",
                directusHeaders
            ).catch(() => [] as DirectusScheduleRunRow[]),
            fetchItems<DirectusPlanningSpecRow>(
                "/items/bia_calendar_product_planning_specs?limit=-1",
                directusHeaders
            ).catch(() => [] as DirectusPlanningSpecRow[]),
            fetchItems<DirectusProductTypeRow>(
                "/items/product_type?limit=-1&fields=id,name",
                directusHeaders
            ).catch(() => [] as DirectusProductTypeRow[]),
            fetchItems<DirectusProductRow>(
                "/items/products?limit=500&filter[isActive][_eq]=1&fields=product_id,product_code,product_name,product_type,unit_of_measurement,isActive,has_bom",
                directusHeaders
            ).catch(() => [] as DirectusProductRow[]),
            fetchItems<DirectusVersionRow>(
                "/items/product_manufacturing_version?limit=-1&filter[status][_eq]=Active&fields=version_id,product_id,status,is_primary",
                directusHeaders
            ).catch(() => [] as DirectusVersionRow[]),
            fetchItems<DirectusUnitRow>(
                "/items/units?limit=-1&fields=unit_id,unit_name,unit_shortcut",
                directusHeaders
            ).catch(() => [] as DirectusUnitRow[]),
            fetchItems<DirectusWorkCenterRow>(
                "/items/manufacturing_work_centers?limit=-1&filter[is_active][_eq]=1&fields=work_center_id,work_center_name,is_active",
                directusHeaders
            ).catch(() => [] as DirectusWorkCenterRow[]),
            fetchItems<DirectusSalesOrderRow>(
                "/items/sales_order?limit=150&sort=-order_id&filter[order_status][_nin]=Cancelled,Delivered,Not Fulfilled&fields=order_id,order_no,customer_code,due_date,delivery_date,order_status",
                directusHeaders
            ).catch(() => [] as DirectusSalesOrderRow[]),
            fetchItems<DirectusSalesOrderDetailRow>(
                "/items/sales_order_details?limit=500&sort=-detail_id&fields=detail_id,order_id,product_id,ordered_quantity",
                directusHeaders
            ).catch(() => [] as DirectusSalesOrderDetailRow[]),
            fetchItems<DirectusCustomerRow>(
                "/items/customer?limit=500&fields=customer_code,customer_name,store_name",
                directusHeaders
            ).catch(() => [] as DirectusCustomerRow[]),
            fetchSpringOnhandByProduct()
        ]);

        const unitMap = new Map<number, string>(
            unitsRes.map((u) => [Number(u.unit_id), u.unit_shortcut || u.unit_name || "PCS"])
        );

        const specsByProduct = new Map<number, DirectusPlanningSpecRow>();
        for (const s of specsRes) {
            specsByProduct.set(Number(s.product_id), s);
        }

        const finishedGoodTypeIds = new Set<number>(
            productTypesRes
                .filter((t) => String(t.name ?? "").toLowerCase().includes("finished"))
                .map((t) => Number(t.id))
        );

        const activeVersionProductIds = new Set<number>();
        for (const v of versionsRes) {
            activeVersionProductIds.add(Number(v.product_id));
        }

        const workCenters: WorkCenterOption[] = workCentersRes.length > 0
            ? workCentersRes.map((wc) => ({
                  id: Number(wc.work_center_id),
                  name: wc.work_center_name || `Work Center #${wc.work_center_id}`,
                  dailyCapacityHours: 16
              }))
            : [
                  { id: 1, name: "Line 1 — Main Production", dailyCapacityHours: 16 },
                  { id: 2, name: "Line 2 — Packaging & Finish", dailyCapacityHours: 16 }
              ];

        const productNameMap = new Map<number, DirectusProductRow>(
            productsRes.map((p) => [Number(p.product_id), p])
        );

        const filteredProducts = productsRes.filter((p) => {
            const pid = Number(p.product_id);
            if (activeVersionProductIds.size > 0 && activeVersionProductIds.has(pid)) return true;
            if (finishedGoodTypeIds.size > 0 && p.product_type && finishedGoodTypeIds.has(Number(p.product_type))) {
                return true;
            }
            return p.has_bom !== 0 && p.has_bom !== false;
        });

        const products: FinishedGoodOption[] = filteredProducts.slice(0, 200).map((p) => {
            const pid = Number(p.product_id);
            const spec = specsByProduct.get(pid);
            const matId = Number(spec?.primary_material_product_id || 0);
            const matRow = matId ? productNameMap.get(matId) : undefined;
            const stockKg = Math.round(onhandByProduct.get(matId || pid) || 0);

            return {
                id: pid,
                code: p.product_code || `FG-${pid}`,
                name: p.product_name || `Product #${pid}`,
                stdUnitsPerHour: Number(spec?.std_units_per_hour || 100),
                materialName: matRow?.product_name || "Primary Raw Material Blend",
                materialRatioKgPerUnit: Number(spec?.material_ratio_kg_per_unit || 0.5),
                availableStockKg: stockKg,
                uomLabel: unitMap.get(Number(p.unit_of_measurement || 0)) || "PCS"
            };
        });

        const productOptionMap = new Map<number, FinishedGoodOption>(
            products.map((p) => [p.id, p])
        );

        // Sales Orders + Details + Customers
        const customerMap = new Map<string, string>(
            customersRes.map((c) => [c.customer_code, c.customer_name || c.store_name || c.customer_code])
        );

        const detailsByOrderId = new Map<number, DirectusSalesOrderDetailRow[]>();
        for (const d of soDetailsRes) {
            const list = detailsByOrderId.get(Number(d.order_id)) || [];
            list.push(d);
            detailsByOrderId.set(Number(d.order_id), list);
        }

        const salesOrders: SalesOrderOption[] = salesOrdersRes.map((so) => {
            const firstDetail = (detailsByOrderId.get(Number(so.order_id)) || [])[0];
            const prodId = Number(firstDetail?.product_id || 0);
            const prod = productNameMap.get(prodId);
            const totalQty = (detailsByOrderId.get(Number(so.order_id)) || []).reduce(
                (sum, d) => sum + Number(d.ordered_quantity || 0),
                0
            );
            return {
                id: `SO-${so.order_id}`,
                orderId: Number(so.order_id),
                orderNo: so.order_no || `SO-${so.order_id}`,
                customerName: customerMap.get(so.customer_code || "") || so.customer_code || "Customer",
                productId: prodId,
                productCode: prod?.product_code || (prodId ? `FG-${prodId}` : "N/A"),
                productName: prod?.product_name || "Finished Good",
                quantity: totalQty,
                dueDate: normalizeDateOnly(so.due_date || so.delivery_date),
                status: so.order_status || "Open"
            };
        });

        const defaultWcId = workCenters[0]?.id ?? 1;
        const runs: ScheduledRun[] = runsRes.map((row) => {
            const prodId = Number(row.product_id || 0);
            const prodRow = productNameMap.get(prodId);

            if (prodId && !productOptionMap.has(prodId)) {
                const fallbackProd: FinishedGoodOption = {
                    id: prodId,
                    code: prodRow?.product_code || `FG-${prodId}`,
                    name: prodRow?.product_name || `Product #${prodId}`,
                    stdUnitsPerHour: 100,
                    materialName: "Primary Raw Material Blend",
                    materialRatioKgPerUnit: 0.5,
                    availableStockKg: Math.round(onhandByProduct.get(prodId) || 0),
                    uomLabel: "PCS"
                };
                products.push(fallbackProd);
                productOptionMap.set(prodId, fallbackProd);
            }

            const wcId = Number(row.work_center_id || defaultWcId);
            return {
                id: String(row.schedule_run_id),
                jobOrderNo: row.run_code || `SCH-${row.schedule_run_id}`,
                date: normalizeDateOnly(row.schedule_date),
                productId: prodId,
                productCode: prodRow?.product_code || `FG-${prodId}`,
                productName: prodRow?.product_name || `Product #${prodId}`,
                targetQty: Math.max(1, Math.round(Number(row.target_quantity || 1))),
                plannedHours: Number(row.planned_hours || 0.5),
                autoSyncHours: Boolean(row.auto_sync_hours ?? true),
                workCenterId: workCenters.some((w) => w.id === wcId) ? wcId : defaultWcId,
                shift: mapShiftOption(row.shift_option),
                allocatedKg: Math.max(0, Math.round(Number(row.allocated_material_kg || 0))),
                linkedSoId: row.sales_order_id ? `SO-${row.sales_order_id}` : null,
                status: row.status || "Active"
            };
        });

        const payload: CalendarWorkspacePayload = {
            runs,
            products,
            workCenters,
            salesOrders
        };

        return NextResponse.json(payload);
    } catch (error) {
        console.error("[BIA Calendar of Schedule API] GET Error:", error);
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to load calendar workspace" },
            { status: 500 }
        );
    }
}

export async function POST(request: Request) {
    try {
        if (!DIRECTUS_URL) {
            return NextResponse.json({ error: "Directus API base URL is not configured." }, { status: 500 });
        }

        const body = (await request.json()) as {
            date?: string;
            workCenterId?: number;
            shift?: ShiftOption;
            productId?: number;
            targetQty?: number;
            plannedHours?: number;
            autoSyncHours?: boolean;
            linkedSoId?: string | null;
        };

        if (!body.date || !body.workCenterId || !body.productId || !body.targetQty || !body.plannedHours) {
            return NextResponse.json({ error: "Missing required schedule run fields." }, { status: 400 });
        }

        const headers = getDirectusHeaders();
        const dateCompact = body.date.replace(/-/g, "");
        const suffix = String(Date.now()).slice(-4);
        const runCode = `SCH-${dateCompact}-${suffix}`;

        let branchId: number | null = null;
        try {
            const branches = await fetchItems<{ id: number }>("/items/branches?limit=1&fields=id", headers);
            if (branches.length > 0 && Number.isFinite(Number(branches[0].id))) {
                branchId = Number(branches[0].id);
            }
        } catch {
            branchId = null;
        }

        const payload: Record<string, unknown> = {
            run_code: runCode,
            ...(branchId !== null ? { branch_id: branchId } : {}),
            schedule_date: body.date,
            product_id: Number(body.productId),
            work_center_id: Number(body.workCenterId),
            shift_option: mapShiftOption(body.shift),
            target_quantity: Math.max(1, Math.round(Number(body.targetQty))),
            planned_hours: Number(body.plannedHours),
            auto_sync_hours: body.autoSyncHours ? 1 : 0,
            allocated_material_kg: 0,
            sales_order_id: parseSoIdToNumeric(body.linkedSoId),
            status: "Active"
        };

        const res = await fetch(`${DIRECTUS_URL}/items/bia_calendar_schedule_runs`, {
            method: "POST",
            headers,
            body: JSON.stringify(payload)
        });

        if (!res.ok) {
            const errText = await res.text();
            return NextResponse.json(
                { error: `Failed to create schedule run (${res.status}): ${errText}` },
                { status: res.status }
            );
        }

        const json = (await res.json()) as { data?: DirectusScheduleRunRow };
        return NextResponse.json({ ok: true, data: json.data }, { status: 201 });
    } catch (error) {
        console.error("[BIA Calendar of Schedule API] POST Error:", error);
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to create schedule run" },
            { status: 500 }
        );
    }
}

export async function PATCH(request: Request) {
    try {
        if (!DIRECTUS_URL) {
            return NextResponse.json({ error: "Directus API base URL is not configured." }, { status: 500 });
        }

        const body = (await request.json()) as {
            action?: string;
            updates?: { id: string; allocatedKg: number }[];
            id?: string;
            date?: string;
            workCenterId?: number;
            shift?: ShiftOption;
            productId?: number;
            targetQty?: number;
            plannedHours?: number;
            autoSyncHours?: boolean;
            allocatedKg?: number;
            linkedSoId?: string | null;
        };

        const headers = getDirectusHeaders();

        // Bulk Auto-Allocate (capped by live available inventory per product)
        if (body.action === "auto-allocate" && Array.isArray(body.updates)) {
            const [allRuns, specs, onhandByProduct] = await Promise.all([
                fetchItems<DirectusScheduleRunRow>(
                    "/items/bia_calendar_schedule_runs?limit=-1&filter[status][_neq]=Cancelled",
                    headers
                ).catch(() => [] as DirectusScheduleRunRow[]),
                fetchItems<DirectusPlanningSpecRow>(
                    "/items/bia_calendar_product_planning_specs?limit=-1",
                    headers
                ).catch(() => [] as DirectusPlanningSpecRow[]),
                fetchSpringOnhandByProduct()
            ]);

            const runById = new Map(allRuns.map((r) => [String(r.schedule_run_id), r]));
            const specByProduct = new Map(specs.map((s) => [Number(s.product_id), s]));
            const remainingStock = new Map<number, number>();

            const cappedUpdates = body.updates.map((item) => {
                const run = runById.get(String(item.id));
                if (!run) return { id: item.id, allocatedKg: 0 };
                const pid = Number(run.product_id);
                const matId = Number(specByProduct.get(pid)?.primary_material_product_id || pid);
                if (!remainingStock.has(matId)) {
                    remainingStock.set(matId, Math.max(0, Math.round(onhandByProduct.get(matId) || 0)));
                }
                const avail = remainingStock.get(matId) || 0;
                const requested = Math.max(0, Math.round(Number(item.allocatedKg) || 0));
                const granted = Math.min(requested, avail);
                remainingStock.set(matId, avail - granted);
                return { id: item.id, allocatedKg: granted };
            });

            await Promise.all(
                cappedUpdates.map((item) =>
                    fetch(`${DIRECTUS_URL}/items/bia_calendar_schedule_runs/${encodeURIComponent(item.id)}`, {
                        method: "PATCH",
                        headers,
                        body: JSON.stringify({ allocated_material_kg: item.allocatedKg })
                    })
                )
            );
            return NextResponse.json({ ok: true, updates: cappedUpdates });
        }

        if (!body.id) {
            return NextResponse.json({ error: "Schedule run id is required." }, { status: 400 });
        }

        // Enforce server-side available stock cap on single-run allocation update
        if (body.allocatedKg !== undefined) {
            const requestedKg = Math.max(0, Math.round(Number(body.allocatedKg) || 0));
            const [allRuns, specs, onhandByProduct] = await Promise.all([
                fetchItems<DirectusScheduleRunRow>(
                    "/items/bia_calendar_schedule_runs?limit=-1&filter[status][_neq]=Cancelled",
                    headers
                ).catch(() => [] as DirectusScheduleRunRow[]),
                fetchItems<DirectusPlanningSpecRow>(
                    "/items/bia_calendar_product_planning_specs?limit=-1",
                    headers
                ).catch(() => [] as DirectusPlanningSpecRow[]),
                fetchSpringOnhandByProduct()
            ]);

            const currentRun = allRuns.find((r) => String(r.schedule_run_id) === String(body.id));
            if (currentRun) {
                const pid = Number(currentRun.product_id);
                const specByProduct = new Map(specs.map((s) => [Number(s.product_id), s]));
                const matId = Number(specByProduct.get(pid)?.primary_material_product_id || pid);
                const totalStock = Math.max(0, Math.round(onhandByProduct.get(matId) || 0));
                const allocatedByOthers = allRuns
                    .filter((r) => {
                        if (String(r.schedule_run_id) === String(body.id)) return false;
                        const rMatId = Number(
                            specByProduct.get(Number(r.product_id))?.primary_material_product_id || r.product_id
                        );
                        return rMatId === matId;
                    })
                    .reduce((sum, r) => sum + Math.max(0, Math.round(Number(r.allocated_material_kg || 0))), 0);
                const maxAllowed = Math.max(0, totalStock - allocatedByOthers);
                if (requestedKg > maxAllowed) {
                    return NextResponse.json(
                        {
                            error: `Allocation exceeds available inventory (max ${maxAllowed.toLocaleString()} kg remaining).`
                        },
                        { status: 400 }
                    );
                }
            }
        }

        const patchPayload: Record<string, unknown> = {};
        if (body.date !== undefined) patchPayload.schedule_date = body.date;
        if (body.workCenterId !== undefined) patchPayload.work_center_id = Number(body.workCenterId);
        if (body.shift !== undefined) patchPayload.shift_option = mapShiftOption(body.shift);
        if (body.productId !== undefined) patchPayload.product_id = Number(body.productId);
        if (body.targetQty !== undefined) patchPayload.target_quantity = Math.max(1, Math.round(Number(body.targetQty)));
        if (body.plannedHours !== undefined) patchPayload.planned_hours = Number(body.plannedHours);
        if (body.autoSyncHours !== undefined) patchPayload.auto_sync_hours = body.autoSyncHours ? 1 : 0;
        if (body.allocatedKg !== undefined) {
            patchPayload.allocated_material_kg = Math.max(0, Math.round(Number(body.allocatedKg) || 0));
        }
        if (body.linkedSoId !== undefined) {
            patchPayload.sales_order_id = parseSoIdToNumeric(body.linkedSoId);
        }

        const res = await fetch(
            `${DIRECTUS_URL}/items/bia_calendar_schedule_runs/${encodeURIComponent(body.id)}`,
            {
                method: "PATCH",
                headers,
                body: JSON.stringify(patchPayload)
            }
        );

        if (!res.ok) {
            const errText = await res.text();
            return NextResponse.json(
                { error: `Failed to update schedule run (${res.status}): ${errText}` },
                { status: res.status }
            );
        }

        const json = (await res.json()) as { data?: DirectusScheduleRunRow };
        return NextResponse.json({ ok: true, data: json.data });
    } catch (error) {
        console.error("[BIA Calendar of Schedule API] PATCH Error:", error);
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to update schedule run" },
            { status: 500 }
        );
    }
}

export async function DELETE(request: Request) {
    try {
        if (!DIRECTUS_URL) {
            return NextResponse.json({ error: "Directus API base URL is not configured." }, { status: 500 });
        }

        const { searchParams } = new URL(request.url);
        const id = searchParams.get("id");
        if (!id) {
            return NextResponse.json({ error: "Schedule run id is required." }, { status: 400 });
        }

        const headers = getDirectusHeaders();
        const res = await fetch(
            `${DIRECTUS_URL}/items/bia_calendar_schedule_runs/${encodeURIComponent(id)}`,
            { method: "DELETE", headers }
        );

        if (!res.ok) {
            const errText = await res.text();
            return NextResponse.json(
                { error: `Failed to delete schedule run (${res.status}): ${errText}` },
                { status: res.status }
            );
        }

        return NextResponse.json({ ok: true });
    } catch (error) {
        console.error("[BIA Calendar of Schedule API] DELETE Error:", error);
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to delete schedule run" },
            { status: 500 }
        );
    }
}
