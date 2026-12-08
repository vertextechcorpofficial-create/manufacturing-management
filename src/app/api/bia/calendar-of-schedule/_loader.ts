import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import type {
    BomIngredientItem,
    CalendarWorkspacePayload,
    FinishedGoodOption,
    ProductRouteStep,
    ProductVersionOption,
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
    due_date?: string | null;
    product_id: number;
    version_id?: number | null;
    work_center_id: number;
    shift_option?: string | null;
    hours_per_shift?: number | string | null;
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
    version_name?: string | null;
    base_quantity?: number | string | null;
    status?: string | null;
    is_primary?: number | boolean | null;
}

interface DirectusMfgRouteRow {
    route_id: number;
    version_id: number;
    work_center_id: number;
    operation_id: number;
    sequence_order?: number | null;
    setup_time_hours?: number | string | null;
    run_time_hours?: number | string | null;
}

interface DirectusMfgRouteBomRow {
    id: number;
    route_id: number;
    product_id: number;
    quantity_required?: number | string | null;
    unit_of_measurement?: number | null;
    wastage_factor_percentage?: number | string | null;
}

interface DirectusOperationRow {
    id: number;
    operation_name?: string | null;
}

interface DirectusMatAllocationRow {
    allocation_id?: number;
    schedule_run_id: number;
    material_product_id: number;
    allocated_quantity?: number | string | null;
}

interface DirectusRouteAssignmentRow {
    assignment_id?: number;
    schedule_run_id: number;
    route_id: number;
    work_center_id: number;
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
            mfgRoutesRes,
            mfgRoutesBomRes,
            operationsRes,
            matAllocationsRes,
            routeAssignmentsRes,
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
                "/items/products?limit=-1&filter[isActive][_eq]=1&fields=product_id,product_code,product_name,product_type,unit_of_measurement,isActive,has_bom",
                directusHeaders
            ).catch(() => [] as DirectusProductRow[]),
            fetchItems<DirectusVersionRow>(
                "/items/product_manufacturing_version?limit=-1&filter[status][_eq]=Active&fields=version_id,product_id,version_name,base_quantity,status,is_primary",
                directusHeaders
            ).catch(() => [] as DirectusVersionRow[]),
            fetchItems<DirectusMfgRouteRow>(
                "/items/manufacturing_routes?limit=-1&fields=route_id,version_id,work_center_id,operation_id,sequence_order,setup_time_hours,run_time_hours",
                directusHeaders
            ).catch(() => [] as DirectusMfgRouteRow[]),
            fetchItems<DirectusMfgRouteBomRow>(
                "/items/manufacturing_routes_bom?limit=-1&fields=id,route_id,product_id,quantity_required,unit_of_measurement,wastage_factor_percentage",
                directusHeaders
            ).catch(() => [] as DirectusMfgRouteBomRow[]),
            fetchItems<DirectusOperationRow>(
                "/items/manufacturing_operations?limit=-1&fields=id,operation_name",
                directusHeaders
            ).catch(() => [] as DirectusOperationRow[]),
            fetchItems<DirectusMatAllocationRow>(
                "/items/bia_calendar_schedule_material_allocations?limit=-1&fields=allocation_id,schedule_run_id,material_product_id,allocated_quantity",
                directusHeaders
            ).catch(() => [] as DirectusMatAllocationRow[]),
            fetchItems<DirectusRouteAssignmentRow>(
                "/items/bia_calendar_schedule_route_assignments?limit=-1&fields=assignment_id,schedule_run_id,route_id,work_center_id",
                directusHeaders
            ).catch(() => [] as DirectusRouteAssignmentRow[]),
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

        const postedRunIds = new Set<number>(
            runsRes
                .filter((r) => String(r.status || "").toLowerCase() === "released")
                .map((r) => Number(r.schedule_run_id))
        );

        // Module-scoped planning stock deduction: subtract Posted (Released) run allocations
        const planningOnhandByProduct = new Map<number, number>(onhandByProduct);
        const postedRunIdsWithChildAlloc = new Set<number>();
        for (const row of matAllocationsRes) {
            const runId = Number(row.schedule_run_id);
            if (!postedRunIds.has(runId)) continue;
            postedRunIdsWithChildAlloc.add(runId);
            const matId = Number(row.material_product_id);
            const deducted = Math.max(0, Math.round(Number(row.allocated_quantity || 0)));
            const current = planningOnhandByProduct.get(matId) || 0;
            planningOnhandByProduct.set(matId, Math.max(0, current - deducted));
        }
        for (const run of runsRes) {
            const runId = Number(run.schedule_run_id);
            if (!postedRunIds.has(runId) || postedRunIdsWithChildAlloc.has(runId)) continue;
            const pid = Number(run.product_id);
            const deducted = Math.max(0, Math.round(Number(run.allocated_material_kg || 0)));
            const current = planningOnhandByProduct.get(pid) || 0;
            planningOnhandByProduct.set(pid, Math.max(0, current - deducted));
        }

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

        const activeVersionByProduct = new Map<number, DirectusVersionRow>();
        const activeVersionsByProduct = new Map<number, DirectusVersionRow[]>();
        for (const v of versionsRes) {
            const pid = Number(v.product_id);
            const list = activeVersionsByProduct.get(pid) || [];
            list.push(v);
            activeVersionsByProduct.set(pid, list);
            const existing = activeVersionByProduct.get(pid);
            if (!existing || (v.is_primary && !existing.is_primary)) {
                activeVersionByProduct.set(pid, v);
            }
        }

        const operationMap = new Map<number, string>(
            operationsRes.map((o) => [Number(o.id), o.operation_name || `Operation #${o.id}`])
        );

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

        const workCenterNameMap = new Map<number, string>(
            workCenters.map((w) => [w.id, w.name])
        );

        const productNameMap = new Map<number, DirectusProductRow>(
            productsRes.map((p) => [Number(p.product_id), p])
        );

        const routesByVersion = new Map<number, DirectusMfgRouteRow[]>();
        for (const r of mfgRoutesRes) {
            const list = routesByVersion.get(Number(r.version_id)) || [];
            list.push(r);
            routesByVersion.set(Number(r.version_id), list);
        }

        const bomByRoute = new Map<number, DirectusMfgRouteBomRow[]>();
        for (const b of mfgRoutesBomRes) {
            const list = bomByRoute.get(Number(b.route_id)) || [];
            list.push(b);
            bomByRoute.set(Number(b.route_id), list);
        }

        const buildProductBomAndRoutes = (pid: number): {
            baseQuantity: number;
            bomIngredients: BomIngredientItem[];
            routes: ProductRouteStep[];
            activeVersions: ProductVersionOption[];
        } => {
            const verList = activeVersionsByProduct.get(pid) || [];
            const activeVersions: ProductVersionOption[] = verList.map((v) => {
                const vRoutes = [...(routesByVersion.get(Number(v.version_id)) || [])].sort(
                    (a, b) => Number(a.sequence_order || 0) - Number(b.sequence_order || 0)
                );
                return {
                    versionId: Number(v.version_id),
                    versionName: v.version_name || `Version #${v.version_id}`,
                    baseQuantity: Math.max(0.0001, Number(v.base_quantity || 1)),
                    isPrimary: Boolean(v.is_primary),
                    defaultWorkCenterId: vRoutes[0]?.work_center_id ? Number(vRoutes[0].work_center_id) : null
                };
            });

            const ver = activeVersionByProduct.get(pid);
            if (!ver) return { baseQuantity: 1, bomIngredients: [], routes: [], activeVersions };
            const baseQuantity = Math.max(0.0001, Number(ver.base_quantity || 1));
            const rawRoutes = [...(routesByVersion.get(Number(ver.version_id)) || [])].sort(
                (a, b) => Number(a.sequence_order || 0) - Number(b.sequence_order || 0)
            );

            const routes: ProductRouteStep[] = rawRoutes.map((r) => ({
                routeId: Number(r.route_id),
                sequenceOrder: Number(r.sequence_order || 0),
                operationId: Number(r.operation_id),
                operationName: operationMap.get(Number(r.operation_id)) || `Operation #${r.operation_id}`,
                defaultWorkCenterId: Number(r.work_center_id),
                defaultWorkCenterName:
                    workCenterNameMap.get(Number(r.work_center_id)) || `Work Center #${r.work_center_id}`,
                setupTimeHours: Number(r.setup_time_hours || 0),
                runTimeHours: Number(r.run_time_hours || 0)
            }));

            const bomIngredients: BomIngredientItem[] = [];
            for (const r of rawRoutes) {
                const boms = bomByRoute.get(Number(r.route_id)) || [];
                for (const b of boms) {
                    const matPid = Number(b.product_id);
                    const matProd = productNameMap.get(matPid);
                    bomIngredients.push({
                        bomId: Number(b.id),
                        routeId: Number(r.route_id),
                        materialProductId: matPid,
                        materialCode: matProd?.product_code || `MAT-${matPid}`,
                        materialName: matProd?.product_name || `Material #${matPid}`,
                        quantityPerBase: Number(b.quantity_required || 0),
                        wastageFactorPct: Number(b.wastage_factor_percentage || 0),
                        uomLabel: unitMap.get(Number(b.unit_of_measurement || 0)) || "kg",
                        availableStock: Math.max(0, Math.round(planningOnhandByProduct.get(matPid) || 0))
                    });
                }
            }

            return { baseQuantity, bomIngredients, routes, activeVersions };
        };

        // Strictly Finished Goods products that have an Active version with existing BOM ingredients
        const products: FinishedGoodOption[] = [];
        for (const p of productsRes) {
            const pid = Number(p.product_id);
            const isFinishedGood =
                finishedGoodTypeIds.size > 0
                    ? Boolean(p.product_type && finishedGoodTypeIds.has(Number(p.product_type)))
                    : Number(p.product_type) === 388;
            if (!isFinishedGood) continue;

            const { baseQuantity, bomIngredients, routes, activeVersions } = buildProductBomAndRoutes(pid);
            if (activeVersions.length === 0 || bomIngredients.length === 0) continue;

            const spec = specsByProduct.get(pid);
            const stockKg = bomIngredients.reduce((sum, item) => sum + item.availableStock, 0);

            products.push({
                id: pid,
                code: p.product_code || `FG-${pid}`,
                name: p.product_name || `Product #${pid}`,
                stdUnitsPerHour: Number(spec?.std_units_per_hour || 100),
                baseQuantity,
                materialName: `${bomIngredients.length} BOM Ingredient${bomIngredients.length > 1 ? "s" : ""}`,
                materialRatioKgPerUnit: Number(spec?.material_ratio_kg_per_unit || 0.5),
                availableStockKg: stockKg,
                uomLabel: unitMap.get(Number(p.unit_of_measurement || 0)) || "PCS",
                bomIngredients,
                routes,
                activeVersions
            });
        }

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
            const orderDetails = detailsByOrderId.get(Number(so.order_id)) || [];
            const firstDetail = orderDetails[0];
            const prodId = Number(firstDetail?.product_id || 0);
            const productIds = Array.from(
                new Set(orderDetails.map((d) => Number(d.product_id || 0)).filter((id) => id > 0))
            );
            const prod = productNameMap.get(prodId);
            const totalQty = orderDetails.reduce(
                (sum, d) => sum + Number(d.ordered_quantity || 0),
                0
            );
            return {
                id: `SO-${so.order_id}`,
                orderId: Number(so.order_id),
                orderNo: so.order_no || `SO-${so.order_id}`,
                customerName: customerMap.get(so.customer_code || "") || so.customer_code || "Customer",
                productId: prodId,
                productIds,
                productCode: prod?.product_code || (prodId ? `FG-${prodId}` : "N/A"),
                productName: prod?.product_name || "Finished Good",
                quantity: totalQty,
                dueDate: normalizeDateOnly(so.due_date || so.delivery_date),
                status: so.order_status || "Open"
            };
        });

        const matAllocByRun = new Map<number, Record<number, number>>();
        for (const row of matAllocationsRes) {
            const runId = Number(row.schedule_run_id);
            const existing = matAllocByRun.get(runId) || {};
            existing[Number(row.material_product_id)] = Math.max(
                0,
                Math.round(Number(row.allocated_quantity || 0))
            );
            matAllocByRun.set(runId, existing);
        }

        const routeAssignByRun = new Map<number, Record<number, number>>();
        for (const row of routeAssignmentsRes) {
            const runId = Number(row.schedule_run_id);
            const existing = routeAssignByRun.get(runId) || {};
            existing[Number(row.route_id)] = Number(row.work_center_id);
            routeAssignByRun.set(runId, existing);
        }

        const defaultWcId = workCenters[0]?.id ?? 1;
        const runs: ScheduledRun[] = runsRes.map((row) => {
            const prodId = Number(row.product_id || 0);
            const prodRow = productNameMap.get(prodId);

            if (prodId && !productOptionMap.has(prodId)) {
                const { baseQuantity, bomIngredients, routes, activeVersions } = buildProductBomAndRoutes(prodId);
                const fallbackProd: FinishedGoodOption = {
                    id: prodId,
                    code: prodRow?.product_code || `FG-${prodId}`,
                    name: prodRow?.product_name || `Product #${prodId}`,
                    stdUnitsPerHour: 100,
                    baseQuantity,
                    materialName:
                        bomIngredients.length > 0
                            ? `${bomIngredients.length} BOM Ingredient${bomIngredients.length > 1 ? "s" : ""}`
                            : "Primary Raw Material Blend",
                    materialRatioKgPerUnit: 0.5,
                    availableStockKg:
                        bomIngredients.length > 0
                            ? bomIngredients.reduce((sum, item) => sum + item.availableStock, 0)
                            : Math.round(planningOnhandByProduct.get(prodId) || 0),
                    uomLabel: "PCS",
                    bomIngredients,
                    routes,
                    activeVersions
                };
                products.push(fallbackProd);
                productOptionMap.set(prodId, fallbackProd);
            }

            const wcId = Number(row.work_center_id || defaultWcId);
            return {
                id: String(row.schedule_run_id),
                jobOrderNo: row.run_code || `SCH-${row.schedule_run_id}`,
                date: normalizeDateOnly(row.schedule_date),
                dueDate: row.due_date ? normalizeDateOnly(row.due_date) : normalizeDateOnly(row.schedule_date),
                productId: prodId,
                versionId: row.version_id ? Number(row.version_id) : null,
                productCode: prodRow?.product_code || `FG-${prodId}`,
                productName: prodRow?.product_name || `Product #${prodId}`,
                targetQty: Math.max(1, Math.round(Number(row.target_quantity || 1))),
                plannedHours: Number(row.planned_hours || 0.5),
                hoursPerShift: Number(row.hours_per_shift || 8),
                autoSyncHours: Boolean(row.auto_sync_hours ?? true),
                workCenterId: workCenters.some((w) => w.id === wcId) ? wcId : defaultWcId,
                shift: mapShiftOption(row.shift_option),
                allocatedKg: Math.max(0, Math.round(Number(row.allocated_material_kg || 0))),
                ingredientAllocations: matAllocByRun.get(Number(row.schedule_run_id)) || {},
                routeWorkCenters: routeAssignByRun.get(Number(row.schedule_run_id)) || {},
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
            dueDate?: string;
            workCenterId?: number;
            shift?: ShiftOption;
            hoursPerShift?: number;
            productId?: number;
            versionId?: number;
            targetQty?: number;
            plannedHours?: number;
            autoSyncHours?: boolean;
            linkedSoId?: string | null;
        };

        if (!body.date || !body.productId || !body.targetQty || !body.plannedHours) {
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

        let resolvedWorkCenterId = body.workCenterId ? Number(body.workCenterId) : 0;
        if (!resolvedWorkCenterId && body.versionId) {
            try {
                const versionRoutes = await fetchItems<{ work_center_id: number }>(
                    `/items/manufacturing_routes?limit=1&sort=sequence_order&filter[version_id][_eq]=${Number(body.versionId)}&fields=work_center_id`,
                    headers
                );
                if (versionRoutes[0]?.work_center_id) {
                    resolvedWorkCenterId = Number(versionRoutes[0].work_center_id);
                }
            } catch {}
        }
        if (!resolvedWorkCenterId) {
            try {
                const wcs = await fetchItems<{ work_center_id: number }>(
                    "/items/manufacturing_work_centers?limit=1&filter[is_active][_eq]=1&fields=work_center_id",
                    headers
                );
                if (wcs[0]?.work_center_id) {
                    resolvedWorkCenterId = Number(wcs[0].work_center_id);
                }
            } catch {}
        }

        const payload: Record<string, unknown> = {
            run_code: runCode,
            ...(branchId !== null ? { branch_id: branchId } : {}),
            schedule_date: body.date,
            due_date: body.dueDate || body.date,
            product_id: Number(body.productId),
            ...(body.versionId ? { version_id: Number(body.versionId) } : {}),
            work_center_id: resolvedWorkCenterId || 1,
            shift_option: mapShiftOption(body.shift),
            hours_per_shift: Number(body.hoursPerShift || 8),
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
            ingredientAllocations?: { materialProductId: number; allocatedQty: number }[];
            routeAssignments?: { routeId: number; workCenterId: number }[];
            linkedSoId?: string | null;
        };

        const headers = getDirectusHeaders();

        // Post action: lock run (status = 'Released')
        if (body.action === "post" && body.id) {
            const existingRunRes = await fetch(
                `${DIRECTUS_URL}/items/bia_calendar_schedule_runs/${encodeURIComponent(body.id)}?fields=schedule_run_id,status`,
                { headers, cache: "no-store" }
            );
            if (existingRunRes.ok) {
                const existingJson = (await existingRunRes.json()) as { data?: DirectusScheduleRunRow };
                if (String(existingJson.data?.status || "").toLowerCase() === "released") {
                    return NextResponse.json({ error: "This schedule run is already posted." }, { status: 400 });
                }
            }
            const postRes = await fetch(
                `${DIRECTUS_URL}/items/bia_calendar_schedule_runs/${encodeURIComponent(body.id)}`,
                {
                    method: "PATCH",
                    headers,
                    body: JSON.stringify({ status: "Released" })
                }
            );
            if (!postRes.ok) {
                const errText = await postRes.text();
                return NextResponse.json(
                    { error: `Failed to post schedule run (${postRes.status}): ${errText}` },
                    { status: postRes.status }
                );
            }
            return NextResponse.json({ ok: true });
        }

        // Immutability guard: block edits on already-Posted (Released) runs
        if (body.id) {
            const checkRes = await fetch(
                `${DIRECTUS_URL}/items/bia_calendar_schedule_runs/${encodeURIComponent(body.id)}?fields=schedule_run_id,status,product_id`,
                { headers, cache: "no-store" }
            );
            if (checkRes.ok) {
                const checkJson = (await checkRes.json()) as { data?: DirectusScheduleRunRow };
                if (String(checkJson.data?.status || "").toLowerCase() === "released") {
                    return NextResponse.json(
                        { error: "Posted schedule runs are locked and cannot be modified." },
                        { status: 400 }
                    );
                }
                // Validate SO product match when linking a Sales Order
                const numericSoId = parseSoIdToNumeric(body.linkedSoId);
                if (body.linkedSoId !== undefined && numericSoId !== null && checkJson.data?.product_id) {
                    const soDetails = await fetchItems<DirectusSalesOrderDetailRow>(
                        `/items/sales_order_details?limit=-1&filter[order_id][_eq]=${numericSoId}&fields=detail_id,order_id,product_id`,
                        headers
                    ).catch(() => [] as DirectusSalesOrderDetailRow[]);
                    const hasProduct = soDetails.some(
                        (d) => Number(d.product_id) === Number(checkJson.data?.product_id)
                    );
                    if (!hasProduct) {
                        return NextResponse.json(
                            { error: "Selected Sales Order does not contain this run's product." },
                            { status: 400 }
                        );
                    }
                }
            }
        }

        // Per-route Work Center assignment save
        if (body.id && Array.isArray(body.routeAssignments)) {
            const existing = await fetchItems<DirectusRouteAssignmentRow>(
                `/items/bia_calendar_schedule_route_assignments?limit=-1&filter[schedule_run_id][_eq]=${encodeURIComponent(body.id)}`,
                headers
            ).catch(() => [] as DirectusRouteAssignmentRow[]);

            const existingByRoute = new Map(existing.map((r) => [Number(r.route_id), r]));
            await Promise.all(
                body.routeAssignments.map((item) => {
                    const routeId = Number(item.routeId);
                    const wcId = Number(item.workCenterId);
                    const match = existingByRoute.get(routeId);
                    if (match?.assignment_id) {
                        return fetch(
                            `${DIRECTUS_URL}/items/bia_calendar_schedule_route_assignments/${match.assignment_id}`,
                            {
                                method: "PATCH",
                                headers,
                                body: JSON.stringify({ work_center_id: wcId })
                            }
                        );
                    }
                    return fetch(`${DIRECTUS_URL}/items/bia_calendar_schedule_route_assignments`, {
                        method: "POST",
                        headers,
                        body: JSON.stringify({
                            schedule_run_id: Number(body.id),
                            route_id: routeId,
                            work_center_id: wcId
                        })
                    });
                })
            );

            // Also sync primary work_center_id on the parent run if assignments exist
            const firstWcId = body.routeAssignments[0]?.workCenterId;
            if (firstWcId) {
                await fetch(
                    `${DIRECTUS_URL}/items/bia_calendar_schedule_runs/${encodeURIComponent(body.id)}`,
                    {
                        method: "PATCH",
                        headers,
                        body: JSON.stringify({ work_center_id: Number(firstWcId) })
                    }
                );
            }
            return NextResponse.json({ ok: true });
        }

        // Per-ingredient BOM allocation save
        if (body.id && Array.isArray(body.ingredientAllocations)) {
            const onhandByProduct = await fetchSpringOnhandByProduct();
            let totalAllocated = 0;

            for (const item of body.ingredientAllocations) {
                const matId = Number(item.materialProductId);
                const qty = Math.max(0, Math.round(Number(item.allocatedQty) || 0));
                const avail = Math.max(0, Math.round(onhandByProduct.get(matId) || 0));
                if (qty > avail) {
                    return NextResponse.json(
                        { error: `Material #${matId} exceeds available inventory (max ${avail.toLocaleString()}).` },
                        { status: 400 }
                    );
                }
                totalAllocated += qty;
            }

            // Best-effort persist to child table if it exists in Directus
            try {
                const existing = await fetchItems<DirectusMatAllocationRow>(
                    `/items/bia_calendar_schedule_material_allocations?limit=-1&filter[schedule_run_id][_eq]=${encodeURIComponent(body.id)}`,
                    headers
                );
                const existingByMat = new Map(existing.map((r) => [Number(r.material_product_id), r]));
                await Promise.all(
                    body.ingredientAllocations.map((item) => {
                        const matId = Number(item.materialProductId);
                        const qty = Math.max(0, Math.round(Number(item.allocatedQty) || 0));
                        const match = existingByMat.get(matId);
                        if (match?.allocation_id) {
                            return fetch(
                                `${DIRECTUS_URL}/items/bia_calendar_schedule_material_allocations/${match.allocation_id}`,
                                {
                                    method: "PATCH",
                                    headers,
                                    body: JSON.stringify({ allocated_quantity: qty })
                                }
                            );
                        }
                        return fetch(`${DIRECTUS_URL}/items/bia_calendar_schedule_material_allocations`, {
                            method: "POST",
                            headers,
                            body: JSON.stringify({
                                schedule_run_id: Number(body.id),
                                material_product_id: matId,
                                allocated_quantity: qty
                            })
                        });
                    })
                );
            } catch {
                // Optional child table may not exist; still update total on schedule run
            }

            const runRes = await fetch(
                `${DIRECTUS_URL}/items/bia_calendar_schedule_runs/${encodeURIComponent(body.id)}`,
                {
                    method: "PATCH",
                    headers,
                    body: JSON.stringify({ allocated_material_kg: totalAllocated })
                }
            );
            if (!runRes.ok) {
                const errText = await runRes.text();
                return NextResponse.json(
                    { error: `Failed to save allocations (${runRes.status}): ${errText}` },
                    { status: runRes.status }
                );
            }
            return NextResponse.json({ ok: true, totalAllocated });
        }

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
        if (body.dueDate !== undefined) patchPayload.due_date = body.dueDate;
        if (body.workCenterId !== undefined) patchPayload.work_center_id = Number(body.workCenterId);
        if (body.shift !== undefined) patchPayload.shift_option = mapShiftOption(body.shift);
        if (body.hoursPerShift !== undefined) patchPayload.hours_per_shift = Number(body.hoursPerShift);
        if (body.productId !== undefined) patchPayload.product_id = Number(body.productId);
        if (body.versionId !== undefined) patchPayload.version_id = Number(body.versionId);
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
        const checkRes = await fetch(
            `${DIRECTUS_URL}/items/bia_calendar_schedule_runs/${encodeURIComponent(id)}?fields=schedule_run_id,status`,
            { headers, cache: "no-store" }
        );
        if (checkRes.ok) {
            const checkJson = (await checkRes.json()) as { data?: DirectusScheduleRunRow };
            if (String(checkJson.data?.status || "").toLowerCase() === "released") {
                return NextResponse.json(
                    { error: "Posted schedule runs are locked and cannot be deleted." },
                    { status: 400 }
                );
            }
        }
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
