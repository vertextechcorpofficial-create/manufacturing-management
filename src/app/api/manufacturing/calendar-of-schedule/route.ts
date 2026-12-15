import { NextResponse } from "next/server";
import type {
    CalendarPlanningFeedResponse,
    PlanningRunItem,
    UnscheduledSalesOrderItem
} from "@/modules/manufacturing-management/calendar-of-schedule/types";

export const dynamic = "force-dynamic";

const DIRECTUS_URL = process.env.NEXT_PUBLIC_API_BASE_URL || "";
const DIRECTUS_TOKEN = process.env.DIRECTUS_STATIC_TOKEN || "";

function getHeaders(): Record<string, string> {
    const h: Record<string, string> = { "Content-Type": "application/json" };
    if (DIRECTUS_TOKEN) {
        h["Authorization"] = `Bearer ${DIRECTUS_TOKEN}`;
    }
    return h;
}

interface DirectusScheduleRunRow {
    schedule_run_id: number;
    run_code?: string | null;
    schedule_date?: string | null;
    due_date?: string | null;
    product_id: number;
    work_center_id: number;
    shift_option?: string | null;
    hours_per_shift?: number | string | null;
    target_quantity?: number | string | null;
    planned_hours?: number | string | null;
    sales_order_id?: number | null;
    status?: string | null;
}

interface DirectusProductRow {
    product_id: number;
    product_code?: string | null;
    product_name?: string | null;
}

interface DirectusWorkCenterRow {
    work_center_id: number;
    work_center_name?: string | null;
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
    if (typeof value !== "string" || !value.trim()) return "";
    return value.trim().split("T")[0];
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

        const headers = getHeaders();

        const [runsRes, productsRes, workCentersRes, salesOrdersRes, soDetailsRes, customersRes] =
            await Promise.all([
                fetchItems<DirectusScheduleRunRow>(
                    "/items/bia_calendar_schedule_runs?limit=-1&sort=-schedule_date,-schedule_run_id&filter[status][_neq]=Cancelled",
                    headers
                ).catch(() => [] as DirectusScheduleRunRow[]),
                fetchItems<DirectusProductRow>(
                    "/items/products?limit=-1&fields=product_id,product_code,product_name",
                    headers
                ).catch(() => [] as DirectusProductRow[]),
                fetchItems<DirectusWorkCenterRow>(
                    "/items/manufacturing_work_centers?limit=-1&fields=work_center_id,work_center_name",
                    headers
                ).catch(() => [] as DirectusWorkCenterRow[]),
                fetchItems<DirectusSalesOrderRow>(
                    "/items/sales_order?limit=200&sort=-order_id&filter[order_status][_nin]=Cancelled,Delivered,Not Fulfilled&fields=order_id,order_no,customer_code,due_date,delivery_date,order_status",
                    headers
                ).catch(() => [] as DirectusSalesOrderRow[]),
                fetchItems<DirectusSalesOrderDetailRow>(
                    "/items/sales_order_details?limit=500&sort=-detail_id&fields=detail_id,order_id,product_id,ordered_quantity",
                    headers
                ).catch(() => [] as DirectusSalesOrderDetailRow[]),
                fetchItems<DirectusCustomerRow>(
                    "/items/customer?limit=500&fields=customer_code,customer_name,store_name",
                    headers
                ).catch(() => [] as DirectusCustomerRow[])
            ]);

        const productMap = new Map(productsRes.map((p) => [Number(p.product_id), p]));
        const workCenterMap = new Map(
            workCentersRes.map((w) => [Number(w.work_center_id), w.work_center_name || `Work Center #${w.work_center_id}`])
        );
        const customerMap = new Map(
            customersRes.map((c) => [c.customer_code, c.customer_name || c.store_name || c.customer_code])
        );
        const soById = new Map(salesOrdersRes.map((s) => [Number(s.order_id), s]));

        const linkedSoIds = new Set<number>();
        const planningRuns: PlanningRunItem[] = runsRes.map((row) => {
            const prod = productMap.get(Number(row.product_id));
            const soId = row.sales_order_id ? Number(row.sales_order_id) : null;
            if (soId) linkedSoIds.add(soId);
            const linkedSo = soId ? soById.get(soId) : undefined;
            const status = String(row.status || "Active").toLowerCase() === "released" ? "Released" : "Active";

            return {
                id: String(row.schedule_run_id),
                runCode: row.run_code || `SCH-${row.schedule_run_id}`,
                scheduleDate: normalizeDateOnly(row.schedule_date),
                dueDate: normalizeDateOnly(row.due_date || row.schedule_date),
                productId: Number(row.product_id),
                productCode: prod?.product_code || `FG-${row.product_id}`,
                productName: prod?.product_name || `Product #${row.product_id}`,
                targetQty: Math.max(1, Math.round(Number(row.target_quantity || 0))),
                plannedHours: Number(row.planned_hours || 0),
                shift: row.shift_option || "Day Shift",
                hoursPerShift: Number(row.hours_per_shift || 8),
                workCenterName: workCenterMap.get(Number(row.work_center_id)) || `Work Center #${row.work_center_id}`,
                linkedSoNo: linkedSo?.order_no || (soId ? `SO-${soId}` : null),
                status
            };
        });

        const detailsByOrder = new Map<number, DirectusSalesOrderDetailRow[]>();
        for (const d of soDetailsRes) {
            const list = detailsByOrder.get(Number(d.order_id)) || [];
            list.push(d);
            detailsByOrder.set(Number(d.order_id), list);
        }

        const unscheduledSalesOrders: UnscheduledSalesOrderItem[] = salesOrdersRes
            .filter((so) => !linkedSoIds.has(Number(so.order_id)))
            .map((so) => {
                const details = detailsByOrder.get(Number(so.order_id)) || [];
                const firstProd = details[0] ? productMap.get(Number(details[0].product_id)) : undefined;
                const totalQty = details.reduce((sum, d) => sum + Number(d.ordered_quantity || 0), 0);
                return {
                    id: `SO-${so.order_id}`,
                    orderNo: so.order_no || `SO-${so.order_id}`,
                    customerName: customerMap.get(so.customer_code || "") || so.customer_code || "Customer",
                    productCode: firstProd?.product_code || "N/A",
                    productName: firstProd?.product_name || "Sales Order Item",
                    quantity: totalQty,
                    dueDate: normalizeDateOnly(so.due_date || so.delivery_date),
                    status: so.order_status || "Open"
                };
            });

        const payload: CalendarPlanningFeedResponse = {
            planningRuns,
            unscheduledSalesOrders
        };

        return NextResponse.json(payload);
    } catch (error) {
        console.error("[MM Calendar of Schedule API] GET Error:", error);
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to load calendar planning feed" },
            { status: 500 }
        );
    }
}
