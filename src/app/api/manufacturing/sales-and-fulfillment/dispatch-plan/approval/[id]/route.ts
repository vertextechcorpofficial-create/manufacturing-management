import { NextRequest, NextResponse } from "next/server";
import {
  DIRECTUS_URL,
  headers as directusHeaders,
} from "@/app/api/manufacturing/directus-api";
import { nowUtcSql } from "@/lib/datetime";
import {
  directusGet,
  directusGetOne,
  fetchFullDispatchPlanDetail,
  getUserIdFromToken,
  resolveOrdersForInvoices,
  sanitizeDirectusError,
  toId,
  type RawPostDispatchInvoiceRow,
  type RawPostDispatchPlanRow,
  type RawSalesInvoiceRow,
} from "../../_helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/manufacturing/sales-and-fulfillment/dispatch-plan/approval/[id]
 * Full detail for Approval review modal.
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
    console.error("[Dispatch Plan API] GET /approval/[id] error:", error);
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
 * POST /api/manufacturing/sales-and-fulfillment/dispatch-plan/approval/[id]
 * Approves or rejects a 'For Approval' post_dispatch_plan:
 * - approve: post_dispatch_plan.status = 'For Clearance', linked sales_order.order_status = 'Dispatched',
 *            linked sales_invoice.isDispatched = 1 & dispatch_date = utcNow
 * - reject:  post_dispatch_plan.status = 'Reject' (with rejection_reason), linked sales_order.order_status = 'For Loading'
 */
export async function POST(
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

    const body = await req.json().catch(() => null);
    const action = body?.action;
    const reason = typeof body?.reason === "string" ? body.reason.trim() : "";

    if (action !== "approve" && action !== "reject") {
      return NextResponse.json(
        { success: false, message: "Action must be 'approve' or 'reject'." },
        { status: 400 }
      );
    }
    if (action === "reject" && !reason) {
      return NextResponse.json(
        { success: false, message: "A reason is required when rejecting a dispatch plan." },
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

    if (existing.status !== "For Approval") {
      return NextResponse.json(
        {
          success: false,
          message: `Dispatch Plan ${existing.doc_no || `#${planId}`} is already '${existing.status}'. Only plans awaiting approval can be actioned.`,
        },
        { status: 400 }
      );
    }

    const userId = await getUserIdFromToken();
    const utcNow = nowUtcSql();
    if (!utcNow) {
      return NextResponse.json(
        { success: false, message: "Failed to generate UTC timestamp." },
        { status: 500 }
      );
    }

    // Fetch linked invoices -> linked sales orders
    const pdiRows = await directusGet<RawPostDispatchInvoiceRow>(
      `/items/post_dispatch_invoices?filter[post_dispatch_plan_id][_eq]=${planId}&limit=-1&fields=id,invoice_id`
    );
    const invoiceIds = Array.from(
      new Set(pdiRows.map((p) => toId(p.invoice_id)).filter(Boolean))
    );
    const rawInvoices =
      invoiceIds.length > 0
        ? await directusGet<RawSalesInvoiceRow>(
            `/items/sales_invoice?filter[invoice_id][_in]=${invoiceIds.join(
              ","
            )}&limit=-1&fields=invoice_id,order_id`
          )
        : [];
    const { orders } = await resolveOrdersForInvoices(rawInvoices);
    const salesOrderIds = Array.from(new Set(orders.map((o) => Number(o.order_id)).filter(Boolean)));

    // 1. Update post_dispatch_plan record
    const planPatch: Record<string, unknown> =
      action === "approve"
        ? {
            status: "For Clearance",
            approved_at: utcNow,
            time_of_dispatch: utcNow,
            ...(userId ? { approved_by: userId } : {}),
          }
        : {
            status: "Reject",
            rejected_at: utcNow,
            rejection_reason: reason,
            ...(userId ? { rejected_by: userId } : {}),
          };

    const planRes = await fetch(`${DIRECTUS_URL}/items/post_dispatch_plan/${planId}`, {
      method: "PATCH",
      headers: directusHeaders,
      body: JSON.stringify(planPatch),
    });

    if (!planRes.ok) {
      const errTxt = await planRes.text().catch(() => "");
      return NextResponse.json(
        {
          success: false,
          message: sanitizeDirectusError(errTxt, planRes.status),
        },
        { status: planRes.status }
      );
    }

    // 2. Update linked Sales Order statuses and Sales Invoice dispatch flags
    const targetOrderStatus = action === "approve" ? "Dispatched" : "For Loading";
    if (salesOrderIds.length > 0) {
      await Promise.all(
        salesOrderIds.map(async (soId) => {
          const soPatch: Record<string, unknown> = {
            order_status: targetOrderStatus,
            modified_date: utcNow,
          };
          if (userId) soPatch.modified_by = userId;
          const soRes = await fetch(`${DIRECTUS_URL}/items/sales_order/${soId}`, {
            method: "PATCH",
            headers: directusHeaders,
            body: JSON.stringify(soPatch),
          });
          if (!soRes.ok) {
            const errTxt = await soRes.text().catch(() => "");
            throw new Error(
              `Failed to update Sales Order #${soId} to ${targetOrderStatus}: ${errTxt}`
            );
          }
        })
      );
    }

    if (action === "approve" && invoiceIds.length > 0) {
      await Promise.all(
        invoiceIds.map(async (invId) => {
          const invPatch: Record<string, unknown> = {
            isDispatched: 1,
            dispatch_date: utcNow,
            modified_date: utcNow,
            ...(userId ? { modified_by: userId } : {}),
          };
          await fetch(`${DIRECTUS_URL}/items/sales_invoice/${invId}`, {
            method: "PATCH",
            headers: directusHeaders,
            body: JSON.stringify(invPatch),
          }).catch((err) =>
            console.warn(`[Dispatch Plan Approval] Failed to mark invoice #${invId} dispatched:`, err)
          );
        })
      );
    }

    return NextResponse.json({
      success: true,
      dispatch_id: planId,
      status: action === "approve" ? "For Clearance" : "Reject",
      sales_order_status: targetOrderStatus,
    });
  } catch (error) {
    console.error("[Dispatch Plan API] POST /approval/[id] error:", error);
    return NextResponse.json(
      {
        success: false,
        message: (error as Error).message || "Failed to process approval decision",
      },
      { status: 500 }
    );
  }
}
