import { NextRequest, NextResponse } from "next/server";
import {
  DIRECTUS_URL,
  headers as directusHeaders,
} from "@/app/api/manufacturing/directus-api";
import { nowUtcSql, parseUtc } from "@/lib/datetime";
import {
  buildAndValidateStopPayloads,
  directusGet,
  generateDispatchNo,
  getUserIdFromToken,
  isVehicle3PL,
  queryPostDispatchPlanList,
  sanitizeDirectusError,
  syncPostDispatchStaff,
  toUtcSqlTimestamp,
  type RawSalesOrderRow,
  type StopInput,
} from "../_helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/manufacturing/sales-and-fulfillment/dispatch-plan/creation
 * Paginated list of `post_dispatch_plan` records for the creation view.
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const search = (searchParams.get("search") || "").trim().toLowerCase();
    const branchIdParam = searchParams.get("branchId");
    const branchId = branchIdParam ? Number(branchIdParam) : null;
    const status = (searchParams.get("status") || "").trim();
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
    const pageSize = Math.max(
      1,
      Math.min(100, parseInt(searchParams.get("pageSize") || "10", 10) || 10)
    );

    const result = await queryPostDispatchPlanList({
      search,
      branchId,
      status,
      page,
      pageSize,
    });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error) {
    console.error("[Dispatch Plan API] GET /creation error:", error);
    return NextResponse.json(
      {
        success: false,
        message: (error as Error).message || "Failed to load dispatch plans",
      },
      { status: 500 }
    );
  }
}

/**
 * POST /api/manufacturing/sales-and-fulfillment/dispatch-plan/creation
 * Creates a new `post_dispatch_plan` (status = 'For Approval'), inserts crew in
 * `post_dispatch_plan_staff`, budgets in `post_dispatch_budgeting`, sequenced stops in
 * `post_dispatch_invoices` / `post_dispatch_purchases` / `post_dispatch_plan_others`,
 * and transitions linked `sales_order` records from 'For Loading' -> 'For Shipping'.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    if (!body) {
      return NextResponse.json(
        { success: false, message: "Invalid JSON payload" },
        { status: 400 }
      );
    }

    const branchId = Number(body.branch_id);
    const vehicleId =
      body.vehicle_id !== undefined && body.vehicle_id !== null
        ? Number(body.vehicle_id)
        : null;
    const is3PL = await isVehicle3PL(vehicleId);

    const driverId = body.driver_id ? Number(body.driver_id) : null;
    const helperId = body.helper_id ? Number(body.helper_id) : null;
    const departureRaw = typeof body.departure_date === "string" ? body.departure_date.trim() : "";
    const arrivalRaw = typeof body.arrival_date === "string" ? body.arrival_date.trim() : "";
    const remarks = typeof body.remarks === "string" ? body.remarks.trim() : "";
    const totalAmount = Number(body.total_amount ?? 0);
    const salesOrderIds: number[] = Array.isArray(body.sales_order_ids)
      ? Array.from(
          new Set(body.sales_order_ids.map(Number).filter((n: number) => !Number.isNaN(n) && n > 0))
        )
      : [];
    const stops: StopInput[] = Array.isArray(body.stops) ? body.stops : [];
    const budgetRows: Array<{ coa_id: number; amount: number; remarks?: string }> = Array.isArray(
      body.budget_rows
    )
      ? body.budget_rows
      : [];

    if (!branchId || Number.isNaN(branchId)) {
      return NextResponse.json(
        { success: false, message: "Source Branch is required." },
        { status: 400 }
      );
    }
    if (!is3PL) {
      if (!driverId || Number.isNaN(driverId)) {
        return NextResponse.json(
          { success: false, message: "Driver is required for internal vehicles." },
          { status: 400 }
        );
      }
      if (!helperId || Number.isNaN(helperId)) {
        return NextResponse.json(
          { success: false, message: "Helper is required for internal vehicles." },
          { status: 400 }
        );
      }
      if (driverId === helperId) {
        return NextResponse.json(
          { success: false, message: "Driver cannot also be assigned as Helper." },
          { status: 400 }
        );
      }
    }
    if (!departureRaw || !arrivalRaw) {
      return NextResponse.json(
        { success: false, message: "Departure (ETD) and Arrival (ETDA) dates are required." },
        { status: 400 }
      );
    }

    const departureUtc = toUtcSqlTimestamp(departureRaw);
    const arrivalUtc = toUtcSqlTimestamp(arrivalRaw);
    if (!departureUtc || !arrivalUtc) {
      return NextResponse.json(
        { success: false, message: "Departure (ETD) or Arrival (ETDA) date format is invalid." },
        { status: 400 }
      );
    }
    if ((parseUtc(arrivalUtc)?.getTime() ?? 0) < (parseUtc(departureUtc)?.getTime() ?? 0)) {
      return NextResponse.json(
        { success: false, message: "Arrival (ETDA) must be at or after Departure (ETD)." },
        { status: 400 }
      );
    }

    if (salesOrderIds.length === 0 && stops.length === 0) {
      return NextResponse.json(
        { success: false, message: "Select at least one Sales Order / Invoice or Route Stop." },
        { status: 400 }
      );
    }

    for (const row of budgetRows) {
      if (
        !row.coa_id ||
        Number(row.coa_id) <= 0 ||
        Number.isNaN(Number(row.amount)) ||
        Number(row.amount) < 0
      ) {
        return NextResponse.json(
          {
            success: false,
            message: "Each budget row must have a valid COA and non-negative amount.",
          },
          { status: 400 }
        );
      }
    }

    // Verify all selected SOs are still in 'For Loading' status
    if (salesOrderIds.length > 0) {
      const selectedOrders = await directusGet<RawSalesOrderRow>(
        `/items/sales_order?filter[order_id][_in]=${salesOrderIds.join(
          ","
        )}&limit=-1&fields=order_id,order_no,order_status`
      );
      if (selectedOrders.length !== salesOrderIds.length) {
        return NextResponse.json(
          { success: false, message: "One or more selected Sales Orders could not be found." },
          { status: 400 }
        );
      }
      const invalidStatusOrders = selectedOrders.filter((o) => o.order_status !== "For Loading");
      if (invalidStatusOrders.length > 0) {
        return NextResponse.json(
          {
            success: false,
            message: `Cannot include orders not in 'For Loading' status: ${invalidStatusOrders
              .map((o) => `${o.order_no} (${o.order_status})`)
              .join(", ")}`,
          },
          { status: 400 }
        );
      }
    }

    // Pre-validate invoices & conflicts BEFORE creating the post_dispatch_plan header
    const stopBuild = await buildAndValidateStopPayloads({
      planId: 0,
      salesOrderIds,
      stops,
    });
    if (!stopBuild.ok) {
      return NextResponse.json(
        { success: false, message: stopBuild.message },
        { status: stopBuild.status }
      );
    }

    const [userId, docNo] = await Promise.all([
      getUserIdFromToken(),
      generateDispatchNo(),
    ]);
    const utcNow = nowUtcSql();
    if (!utcNow) {
      return NextResponse.json(
        { success: false, message: "Failed to generate UTC timestamp." },
        { status: 500 }
      );
    }

    // 1. Insert post_dispatch_plan header
    const headerPayload: Record<string, unknown> = {
      doc_no: docNo,
      starting_point: branchId,
      vehicle_id: vehicleId && vehicleId > 0 ? vehicleId : null,
      driver_id: is3PL ? driverId || null : driverId,
      estimated_time_of_dispatch: departureUtc,
      estimated_time_of_arrival: arrivalUtc,
      status: "For Approval",
      amount: totalAmount,
      remarks: remarks || null,
      date_encoded: utcNow,
    };
    if (userId) headerPayload.encoder_id = userId;

    const createRes = await fetch(`${DIRECTUS_URL}/items/post_dispatch_plan`, {
      method: "POST",
      headers: directusHeaders,
      body: JSON.stringify(headerPayload),
    });

    if (!createRes.ok) {
      const errTxt = await createRes.text().catch(() => "");
      return NextResponse.json(
        {
          success: false,
          message: sanitizeDirectusError(errTxt, createRes.status),
        },
        { status: createRes.status }
      );
    }

    const createdPlan = (await createRes.json()).data;
    const newPlanId = Number(createdPlan.id);

    // 2. Insert staff, stops, and budget rows
    const invoicePayloads = stopBuild.invoicePayloads.map((p) => ({
      ...p,
      post_dispatch_plan_id: newPlanId,
    }));
    const purchasePayloads = stopBuild.purchasePayloads.map((p) => ({
      ...p,
      post_dispatch_plan_id: newPlanId,
    }));
    const otherPayloads = stopBuild.otherPayloads.map((p) => ({
      ...p,
      post_dispatch_plan_id: newPlanId,
    }));

    await syncPostDispatchStaff(
      newPlanId,
      is3PL ? driverId || null : driverId,
      is3PL ? helperId || null : helperId
    );

    if (invoicePayloads.length > 0) {
      const invRes = await fetch(`${DIRECTUS_URL}/items/post_dispatch_invoices`, {
        method: "POST",
        headers: directusHeaders,
        body: JSON.stringify(invoicePayloads),
      });
      if (!invRes.ok) {
        const errTxt = await invRes.text().catch(() => "");
        return NextResponse.json(
          {
            success: false,
            message: `Dispatch plan ${docNo} created, but failed to link Invoices: ${errTxt}`,
          },
          { status: invRes.status }
        );
      }
    }

    if (purchasePayloads.length > 0) {
      const poRes = await fetch(`${DIRECTUS_URL}/items/post_dispatch_purchases`, {
        method: "POST",
        headers: directusHeaders,
        body: JSON.stringify(purchasePayloads),
      });
      if (!poRes.ok) {
        const errTxt = await poRes.text().catch(() => "");
        return NextResponse.json(
          {
            success: false,
            message: `Dispatch plan ${docNo} created, but failed to save PO stops: ${errTxt}`,
          },
          { status: poRes.status }
        );
      }
    }

    if (otherPayloads.length > 0) {
      const othRes = await fetch(`${DIRECTUS_URL}/items/post_dispatch_plan_others`, {
        method: "POST",
        headers: directusHeaders,
        body: JSON.stringify(otherPayloads),
      });
      if (!othRes.ok) {
        const errTxt = await othRes.text().catch(() => "");
        return NextResponse.json(
          {
            success: false,
            message: `Dispatch plan ${docNo} created, but failed to save manual stops: ${errTxt}`,
          },
          { status: othRes.status }
        );
      }
    }

    if (budgetRows.length > 0) {
      const budgetPayloads = budgetRows.map((b) => ({
        post_dispatch_plan_id: newPlanId,
        coa_id: Number(b.coa_id),
        amount: Number(b.amount),
        remarks: b.remarks?.trim() || null,
      }));
      const budgetRes = await fetch(`${DIRECTUS_URL}/items/post_dispatch_budgeting`, {
        method: "POST",
        headers: directusHeaders,
        body: JSON.stringify(budgetPayloads),
      });
      if (!budgetRes.ok) {
        const errTxt = await budgetRes.text().catch(() => "");
        return NextResponse.json(
          {
            success: false,
            message: `Dispatch plan ${docNo} created, but failed to save budget rows: ${errTxt}`,
          },
          { status: budgetRes.status }
        );
      }
    }

    // 3. Transition linked Sales Orders: 'For Loading' -> 'For Shipping'
    if (salesOrderIds.length > 0) {
      await Promise.all(
        salesOrderIds.map(async (soId) => {
          const soPatch: Record<string, unknown> = {
            order_status: "For Shipping",
            for_shipping_at: utcNow,
            modified_date: utcNow,
          };
          if (userId) soPatch.modified_by = userId;
          const r = await fetch(`${DIRECTUS_URL}/items/sales_order/${soId}`, {
            method: "PATCH",
            headers: directusHeaders,
            body: JSON.stringify(soPatch),
          });
          if (!r.ok) {
            const errTxt = await r.text().catch(() => "");
            throw new Error(`Failed to update Sales Order #${soId} to For Shipping: ${errTxt}`);
          }
        })
      );
    }

    return NextResponse.json(
      {
        success: true,
        dispatch_id: newPlanId,
        dispatch_no: docNo,
        status: "For Approval",
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[Dispatch Plan API] POST /creation error:", error);
    return NextResponse.json(
      {
        success: false,
        message: (error as Error).message || "Failed to create dispatch plan",
      },
      { status: 500 }
    );
  }
}
