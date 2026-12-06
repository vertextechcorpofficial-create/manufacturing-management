import { NextResponse } from "next/server";
import { procurementDirectusFetch } from "@/app/api/manufacturing/procurement/_directus";
import {
    PURCHASE_ORDER_MODULE_PATHS,
    PurchaseOrderAuthorizationError,
    requirePurchaseOrderModuleAccess
} from "@/app/api/manufacturing/procurement-and-inbound/incoming-shipments/_auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface DirectusProductRow {
    product_id?: unknown;
    product_name?: unknown;
    product_code?: unknown;
    cost_per_unit?: unknown;
    estimated_unit_cost?: unknown;
    unit_of_measurement?: {
        unit_shortcut?: unknown;
        unit_name?: unknown;
    } | null;
}

function relationId(value: unknown): number | null {
    if (value && typeof value === "object") {
        const record = value as Record<string, unknown>;
        return relationId(record.product_id ?? record.id);
    }
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function text(value: unknown, fallback = ""): string {
    return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function numberValue(value: unknown): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
}

async function dataRows(response: Response, message: string): Promise<Record<string, unknown>[]> {
    if (!response.ok) throw new Error(message);
    const body = await response.json().catch(() => null);
    return Array.isArray(body?.data) ? body.data as Record<string, unknown>[] : [];
}

export async function GET(request: Request) {
    try {
        await requirePurchaseOrderModuleAccess({ modulePath: PURCHASE_ORDER_MODULE_PATHS.warehouseReceiving });
        const { searchParams } = new URL(request.url);
        const purchaseOrderId = Number(searchParams.get("purchaseOrderId") || 0);
        if (!Number.isSafeInteger(purchaseOrderId) || purchaseOrderId <= 0) {
            return NextResponse.json({ error: "purchaseOrderId is required." }, { status: 400 });
        }
        const search = (searchParams.get("search") || "").trim();
        const excludedIds = new Set<number>(
            (searchParams.get("excludeProductIds") || "")
                .split(",")
                .map(value => Number(value.trim()))
                .filter(value => Number.isSafeInteger(value) && value > 0)
        );

        const orderResponse = await procurementDirectusFetch(
            `/items/purchase_order/${purchaseOrderId}?fields=purchase_order_id,supplier_name`
        );
        if (!orderResponse.ok) {
            return NextResponse.json({ error: "Unable to load the purchase order." }, { status: 503 });
        }
        const orderBody = await orderResponse.json().catch(() => null);
        const order = orderBody?.data as Record<string, unknown> | null;
        if (!order) {
            return NextResponse.json({ error: "Purchase order not found." }, { status: 404 });
        }
        const supplierId = relationId(order.supplier_name);
        const poLineRows = await dataRows(
            await procurementDirectusFetch(
                `/items/purchase_order_products?filter[purchase_order_id][_eq]=${purchaseOrderId}&fields=product_id&limit=-1`
            ),
            "Unable to load purchase-order products."
        );
        for (const row of poLineRows) {
            const productId = relationId(row.product_id);
            if (productId) excludedIds.add(productId);
        }

        const params = new URLSearchParams({
            "filter[isActive][_eq]": "1",
            fields: [
                "product_id",
                "product_name",
                "product_code",
                "isActive",
                "cost_per_unit",
                "estimated_unit_cost",
                "unit_of_measurement.unit_shortcut",
                "unit_of_measurement.unit_name"
            ].join(","),
            sort: "product_name",
            limit: "100"
        });
        if (search) {
            params.set("filter[_or][0][product_name][_icontains]", search);
            params.set("filter[_or][1][product_code][_icontains]", search);
        }

        const supplierLinkedIds = new Set<number>();
        if (supplierId) {
            const linkRows = await dataRows(
                await procurementDirectusFetch(
                    `/items/product_per_supplier?filter[supplier_id][_eq]=${supplierId}&fields=product_id&limit=-1`
                ),
                "Unable to load the supplier catalog."
            ).catch(() => []);
            for (const row of linkRows) {
                const productId = relationId(row.product_id);
                if (productId) supplierLinkedIds.add(productId);
            }
        }

        const products = await dataRows(
            await procurementDirectusFetch(`/items/products?${params.toString()}`),
            "Unable to load products."
        );
        const options = products
            .map((row: DirectusProductRow) => {
                const productId = relationId(row.product_id);
                if (!productId || excludedIds.has(productId)) return null;
                const uom = row.unit_of_measurement
                    ? text(row.unit_of_measurement.unit_shortcut) || text(row.unit_of_measurement.unit_name, "PCS")
                    : "PCS";
                return {
                    productId,
                    productName: text(row.product_name, `Product #${productId}`),
                    productCode: text(row.product_code),
                    uom,
                    unitPrice: numberValue(row.cost_per_unit) || numberValue(row.estimated_unit_cost),
                    supplierLinked: supplierLinkedIds.has(productId)
                };
            })
            .filter((option): option is NonNullable<typeof option> => option !== null)
            .sort((left, right) =>
                Number(right.supplierLinked) - Number(left.supplierLinked)
                || left.productName.localeCompare(right.productName)
            );

        return NextResponse.json({ data: options });
    } catch (error) {
        const status = error instanceof PurchaseOrderAuthorizationError ? error.status : 500;
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Unable to load products for unlisted receiving." },
            { status }
        );
    }
}
