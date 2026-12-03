import { NextRequest, NextResponse } from "next/server";
import {
  DIRECTUS_URL,
  headers as directusHeaders,
} from "@/app/api/manufacturing/directus-api";
import { nowUtcSql, parseUtc } from "@/lib/datetime";
import {
  buildAndValidateStopPayloads,
  directusGet,
  directusGetOne,
  fetchFullDispatchPlanDetail,
  getUserIdFromToken,
  isVehicle3PL,
  resolveOrdersForInvoices,
  sanitizeDirectusError,
  syncPostDispatchStaff,
  toId,
  toUtcSqlTimestamp,
  type RawPostDispatchBudgetRow,
  type RawPostDispatchInvoiceRow,
  type RawPostDispatchOtherRow,
  type RawPostDispatchPlanRow,
  type RawPostDispatchPurchaseRow,
  type RawPostDispatchStaffRow,
  type RawSalesInvoiceRow,
  type StopInput,
} from "../../_helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function replaceCollectionRows<T extends { id: number }>(
  collection: string,
  planId: number,
  newPayloads: Record<string, unknown>[]
): Promise<void> {
  const existing = await directusGet<T>(
    `/items/${collection}?filter[post_dispatch_plan_id][_eq]=${planId}&limit=-1&fields=id`
  ).catch(() => [] as T[]);

  if (existing.length > 0) {
    const delRes = await fetch(`${DIRECTUS_URL}/items/${collection}`, {
      method: "DELETE",
      headers: directusHeaders,
      body: JSON.stringify(existing.map((r) => r.id)),
    });
    if (!delRes.ok) {
      const errTxt = await delRes.text().catch(() => "");
      throw new Error(`Failed clearing ${collection}: ${errTxt}`);
    }
  }

  if (newPayloads.length > 0) {
    const postRes = await fetch(`${DIRECTUS_URL}/items/${collection}`, {
      method: "POST",
      headers: directusHeaders,
      body: JSON.stringify(newPayloads),
    });
    if (!postRes.ok) {
      const errTxt = await postRes.text().catch(() => "");
      throw new Error(`Failed saving ${collection}: ${errTxt}`);
    }
  }
}

/**
 * GET /api/manufacturing/sales-and-fulfillment/dispatch-plan/creation/[id]
 * Full detail for View / Edit modal.
 */
export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const planId = Number(id);
    if (!planId || Number.isNaN(planId)) {
      return NextResponse.json(
        { success: false, message: "Valid dispatch plan ID is required." },
        { status: 400 }
      );
    }

    const detail = await fetchFullDispatchPlanDetail(planId);
    if (!detail) {
      return NextResponse.json(
        { success: false, message: `Dispatch Plan #${planId} not found.` },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, data: detail });
  } catch (error) {
    console.error("[Dispatch Plan API] GET /creation/[id] error:", error);
    return NextResponse.json(
      {
        success: false,
        message: (error as Error).message || "Failed to load dispatch plan details",
      },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/manufacturing/sales-and-fulfillment/dispatch-plan/creation/[id]
 * Updates a `post_dispatch_plan` while status is 'For Approval' or 'Reject'.
 * Reverts removed SOs to 'For Loading' and sets newly added / resubmitted SOs to 'For Shipping'.
 */
export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const planId = Number(id);
    if (!planId || Number.isNaN(planId)) {
      return NextResponse.json(
        { success: false, message: "Valid dispatch plan ID is required." },
        { status: 400 }
      );
    }

    const existing = await directusGetOne<RawPostDispatchPlanRow>(
      `/items/post_dispatch_plan/${planId}?fields=*`
    );
    if (!existing) {
      return NextResponse.json(
        { success: false, message: `Dispatch Plan #${planId} not found.` },
        { status: 404 }
      );
    }

    if (existing.status !== "For Approval" && existing.status !== "Reject") {
      return NextResponse.json(
        {
          success: false,
          message: `Dispatch Plan ${existing.doc_no || `#${planId}`} is '${existing.status}' and cannot be edited.`,
        },
        { status: 400 }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body) {
      return NextResponse.json(
        { success: false, message: "Invalid JSON payload." },
        { status: 400 }
      );
    }

    const existingStaff = await directusGet<RawPostDispatchStaffRow>(
      `/items/post_dispatch_plan_staff?filter[post_dispatch_plan_id][_eq]=${planId}&limit=-1&fields=id,user_id,role`
    ).catch(() => [] as RawPostDispatchStaffRow[]);
    const existingHelperId =
      existingStaff.find((s) => s.role === "Helper")?.user_id ?? null;

    const branchId =
      body.branch_id !== undefined ? Number(body.branch_id) : existing.starting_point;
    const vehicleId =
      body.vehicle_id !== undefined
        ? body.vehicle_id !== null
          ? Number(body.vehicle_id)
          : null
        : existing.vehicle_id
        ? Number(existing.vehicle_id)
        : null;
    const is3PL = await isVehicle3PL(vehicleId);

    const driverId =
      body.driver_id !== undefined
        ? body.driver_id
          ? Number(body.driver_id)
          : null
        : existing.driver_id ?? null;
    const helperId =
      body.helper_id !== undefined
        ? body.helper_id
          ? Number(body.helper_id)
          : null
        : existingHelperId;

    const departureRaw =
      typeof body.departure_date === "string"
        ? body.departure_date.trim()
        : existing.estimated_time_of_dispatch ?? "";
    const arrivalRaw =
      typeof body.arrival_date === "string"
        ? body.arrival_date.trim()
        : existing.estimated_time_of_arrival ?? "";
    const remarks =
      body.remarks !== undefined ? String(body.remarks).trim() : existing.remarks ?? "";
    const totalAmount =
      body.total_amount !== undefined ? Number(body.total_amount) : Number(existing.amount ?? 0);
    const resubmit = Boolean(body.resubmit);

    if (!branchId) {
      return NextResponse.json(
        { success: false, message: "Source Branch is required." },
        { status: 400 }
      );
    }
    if (!is3PL) {
      if (!driverId || !helperId) {
        return NextResponse.json(
          { success: false, message: "Driver and Helper are required for internal vehicles." },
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

    const stops: StopInput[] | undefined = Array.isArray(body.stops) ? body.stops : undefined;
    const hasOrderArray = Array.isArray(body.sales_order_ids);
    const newOrderIds: number[] = hasOrderArray
      ? Array.from(
          new Set(body.sales_order_ids.map(Number).filter((n: number) => !Number.isNaN(n) && n > 0))
        )
      : [];

    if (hasOrderArray && newOrderIds.length === 0 && (!stops || stops.length === 0)) {
      return NextResponse.json(
        { success: false, message: "At least one Sales Order or Route Stop is required." },
        { status: 400 }
      );
    }

    // Pre-validate stops/invoices BEFORE mutating header
    let stopBuildResult:
      | Awaited<ReturnType<typeof buildAndValidateStopPayloads>>
      | null = null;
    if (hasOrderArray || stops) {
      stopBuildResult = await buildAndValidateStopPayloads({
        planId,
        salesOrderIds: newOrderIds,
        stops,
        excludePlanId: planId,
      });
      if (!stopBuildResult.ok) {
        return NextResponse.json(
          { success: false, message: stopBuildResult.message },
          { status: stopBuildResult.status }
        );
      }
    }

    const userId = await getUserIdFromToken();
    const utcNow = nowUtcSql();
    if (!utcNow) {
      return NextResponse.json(
        { success: false, message: "Failed to generate UTC timestamp." },
        { status: 500 }
      );
    }

    // 1. Update post_dispatch_plan header
    const headerPatch: Record<string, unknown> = {
      starting_point: branchId,
      vehicle_id: vehicleId && vehicleId > 0 ? vehicleId : null,
      driver_id: is3PL ? driverId || null : driverId,
      estimated_time_of_dispatch: departureUtc,
      estimated_time_of_arrival: arrivalUtc,
      remarks: remarks || null,
      amount: totalAmount,
    };

    if (existing.status === "Reject" && resubmit) {
      headerPatch.status = "For Approval";
      headerPatch.rejection_reason = null;
    }

    const patchRes = await fetch(`${DIRECTUS_URL}/items/post_dispatch_plan/${planId}`, {
      method: "PATCH",
      headers: directusHeaders,
      body: JSON.stringify(headerPatch),
    });

    if (!patchRes.ok) {
      const errTxt = await patchRes.text().catch(() => "");
      return NextResponse.json(
        {
          success: false,
          message: sanitizeDirectusError(errTxt, patchRes.status),
        },
        { status: patchRes.status }
      );
    }

    // 2. Sync Driver & Helper in post_dispatch_plan_staff
    await syncPostDispatchStaff(
      planId,
      is3PL ? driverId || null : driverId,
      is3PL ? helperId || null : helperId
    );

    // 3. Sync stops & Sales Order statuses if supplied
    if (stopBuildResult && stopBuildResult.ok) {
      const existingPdis = await directusGet<RawPostDispatchInvoiceRow>(
        `/items/post_dispatch_invoices?filter[post_dispatch_plan_id][_eq]=${planId}&limit=-1&fields=id,invoice_id`
      );
      const oldInvoiceIds = Array.from(
        new Set(existingPdis.map((p) => toId(p.invoice_id)).filter(Boolean))
      );
      const oldInvoices =
        oldInvoiceIds.length > 0
          ? await directusGet<RawSalesInvoiceRow>(
              `/items/sales_invoice?filter[invoice_id][_in]=${oldInvoiceIds.join(
                ","
              )}&limit=-1&fields=invoice_id,order_id,invoice_no,transaction_status,isReplaced`
            )
          : [];
      const { orders: oldOrders } = await resolveOrdersForInvoices(oldInvoices);
      const oldOrderIds = oldOrders.map((o) => Number(o.order_id));

      const removedOrderIds = oldOrderIds.filter((soId) => !newOrderIds.includes(soId));
      const addedOrderIds = newOrderIds.filter((soId) => !oldOrderIds.includes(soId));

      await Promise.all([
        replaceCollectionRows<RawPostDispatchInvoiceRow>(
          "post_dispatch_invoices",
          planId,
          stopBuildResult.invoicePayloads
        ),
        replaceCollectionRows<RawPostDispatchPurchaseRow>(
          "post_dispatch_purchases",
          planId,
          stopBuildResult.purchasePayloads
        ),
        replaceCollectionRows<RawPostDispatchOtherRow>(
          "post_dispatch_plan_others",
          planId,
          stopBuildResult.otherPayloads
        ),
      ]);

      if (removedOrderIds.length > 0) {
        await Promise.all(
          removedOrderIds.map(async (soId) => {
            const soRevert: Record<string, unknown> = {
              order_status: "For Loading",
              modified_date: utcNow,
            };
            if (userId) soRevert.modified_by = userId;
            await fetch(`${DIRECTUS_URL}/items/sales_order/${soId}`, {
              method: "PATCH",
              headers: directusHeaders,
              body: JSON.stringify(soRevert),
            });
          })
        );
      }

      const toMarkShipping =
        existing.status === "Reject" && resubmit ? newOrderIds : addedOrderIds;
      if (toMarkShipping.length > 0) {
        await Promise.all(
          toMarkShipping.map(async (soId) => {
            const soPatch: Record<string, unknown> = {
              order_status: "For Shipping",
              for_shipping_at: utcNow,
              modified_date: utcNow,
            };
            if (userId) soPatch.modified_by = userId;
            await fetch(`${DIRECTUS_URL}/items/sales_order/${soId}`, {
              method: "PATCH",
              headers: directusHeaders,
              body: JSON.stringify(soPatch),
            });
          })
        );
      }
    }

    // 4. Sync Budget Rows in post_dispatch_budgeting
    if (Array.isArray(body.budget_rows)) {
      const existingBudgets = await directusGet<RawPostDispatchBudgetRow>(
        `/items/post_dispatch_budgeting?filter[post_dispatch_plan_id][_eq]=${planId}&limit=-1&fields=id,post_dispatch_plan_id,coa_id,amount,remarks`
      );
      const incomingRows: Array<{ id?: number; coa_id: number; amount: number; remarks?: string }> =
        body.budget_rows;
      const keepIds = new Set(
        incomingRows.map((r) => Number(r.id)).filter((n) => !Number.isNaN(n) && n > 0)
      );

      await Promise.all([
        ...existingBudgets
          .filter((eb) => !keepIds.has(Number(eb.id)))
          .map((eb) =>
            fetch(`${DIRECTUS_URL}/items/post_dispatch_budgeting/${eb.id}`, {
              method: "DELETE",
              headers: directusHeaders,
            })
          ),
        ...incomingRows
          .filter((r) => r.id && keepIds.has(Number(r.id)))
          .map((r) =>
            fetch(`${DIRECTUS_URL}/items/post_dispatch_budgeting/${r.id}`, {
              method: "PATCH",
              headers: directusHeaders,
              body: JSON.stringify({
                coa_id: Number(r.coa_id),
                amount: Number(r.amount),
                remarks: r.remarks?.trim() || null,
              }),
            })
          ),
      ]);

      const newBudgets = incomingRows
        .filter((r) => !r.id)
        .map((r) => ({
          post_dispatch_plan_id: planId,
          coa_id: Number(r.coa_id),
          amount: Number(r.amount),
          remarks: r.remarks?.trim() || null,
        }));

      if (newBudgets.length > 0) {
        await fetch(`${DIRECTUS_URL}/items/post_dispatch_budgeting`, {
          method: "POST",
          headers: directusHeaders,
          body: JSON.stringify(newBudgets),
        });
      }
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[Dispatch Plan API] PATCH /creation/[id] error:", error);
    return NextResponse.json(
      {
        success: false,
        message: (error as Error).message || "Failed to update dispatch plan",
      },
      { status: 500 }
    );
  }
}
