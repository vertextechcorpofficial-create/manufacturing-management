import { NextRequest, NextResponse } from "next/server";
import {
  directusGet,
  fetchInvoicesForOrders,
  getInvoicesForOrder,
  resolveOrdersForInvoices,
  toId,
  type RawBranchRow,
  type RawCustomerRow,
  type RawPostDispatchInvoiceRow,
  type RawPostDispatchPlanRow,
  type RawSalesInvoiceRow,
  type RawSalesOrderRow,
} from "../_helpers";
import type { EligibleSalesOrder } from "@/modules/manufacturing-management/sales-and-fulfillment/dispatch-plan/shared.types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/manufacturing/sales-and-fulfillment/dispatch-plan/invoices
 * Fetches eligible Sales Orders (order_status = 'For Loading') that have at least one
 * valid Sales Invoice and are not yet assigned to an active (status != 'Reject') post_dispatch_plan.
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const search = (searchParams.get("search") || "").trim().toLowerCase();
    const branchIdParam = searchParams.get("branchId");
    const branchId = branchIdParam ? Number(branchIdParam) : null;
    const includeDispatchIdParam = searchParams.get("includeDispatchId");
    const includeDispatchId = includeDispatchIdParam ? Number(includeDispatchIdParam) : null;

    if ((!branchId || Number.isNaN(branchId)) && (!includeDispatchId || Number.isNaN(includeDispatchId))) {
      return NextResponse.json({ success: true, data: [] });
    }

    // 1. Fetch Sales Orders in 'For Loading' status (+ orders already linked to includeDispatchId)
    const soFilter: Record<string, unknown> = {
      order_status: { _eq: "For Loading" },
    };
    if (branchId && !Number.isNaN(branchId)) {
      soFilter.branch_id = { _eq: branchId };
    }

    const forLoadingQs = new URLSearchParams({
      filter: JSON.stringify(soFilter),
      limit: "-1",
      sort: "-created_date,-order_id",
      fields:
        "order_id,order_no,customer_code,branch_id,order_status,total_amount,net_amount,created_date,order_date",
    });

    const [forLoadingOrders, currentPlanPdis] = await Promise.all([
      directusGet<RawSalesOrderRow>(`/items/sales_order?${forLoadingQs.toString()}`),
      includeDispatchId && !Number.isNaN(includeDispatchId)
        ? directusGet<RawPostDispatchInvoiceRow>(
            `/items/post_dispatch_invoices?filter[post_dispatch_plan_id][_eq]=${includeDispatchId}&limit=-1&fields=id,post_dispatch_plan_id,invoice_id`
          )
        : Promise.resolve([]),
    ]);

    const currentPlanInvoiceIds = Array.from(
      new Set(currentPlanPdis.map((p) => toId(p.invoice_id)).filter(Boolean))
    );

    const currentPlanRawInvoices =
      currentPlanInvoiceIds.length > 0
        ? await directusGet<RawSalesInvoiceRow>(
            `/items/sales_invoice?filter[invoice_id][_in]=${currentPlanInvoiceIds.join(
              ","
            )}&limit=-1&fields=invoice_id,order_id,invoice_no,total_amount,net_amount,transaction_status,invoice_date,isDispatched,isReplaced`
          )
        : [];

    const { orders: includedOrders } = await resolveOrdersForInvoices(currentPlanRawInvoices);

    // 2. Fetch valid invoices for all candidate orders
    const allCandidateOrdersMap = new Map<number, RawSalesOrderRow>();
    for (const o of includedOrders) allCandidateOrdersMap.set(Number(o.order_id), o);
    for (const o of forLoadingOrders) allCandidateOrdersMap.set(Number(o.order_id), o);

    const allCandidateOrders = Array.from(allCandidateOrdersMap.values());
    if (allCandidateOrders.length === 0) {
      return NextResponse.json({ success: true, data: [] });
    }

    const { invoiceMap, rawInvoices } = await fetchInvoicesForOrders(allCandidateOrders);

    // 3. Check post_dispatch_invoices ONLY for those candidate invoice IDs
    const candidateInvoiceIds = Array.from(
      new Set(rawInvoices.map((inv) => Number(inv.invoice_id)).filter(Boolean))
    );
    const assignedInvoiceIds = new Set<number>();

    if (candidateInvoiceIds.length > 0) {
      const existingLinks: RawPostDispatchInvoiceRow[] = [];
      const chunkSize = 50;
      for (let i = 0; i < candidateInvoiceIds.length; i += chunkSize) {
        const chunk = candidateInvoiceIds.slice(i, i + chunkSize);
        const rows = await directusGet<RawPostDispatchInvoiceRow>(
          `/items/post_dispatch_invoices?filter[invoice_id][_in]=${chunk.join(
            ","
          )}&limit=-1&fields=id,post_dispatch_plan_id,invoice_id`
        );
        existingLinks.push(...rows);
      }

      const candidatePlanIds = Array.from(
        new Set(
          existingLinks
            .map((l) => toId(l.post_dispatch_plan_id))
            .filter((id) => id > 0 && id !== includeDispatchId)
        )
      );

      if (candidatePlanIds.length > 0) {
        const linkedPlans = await directusGet<RawPostDispatchPlanRow>(
          `/items/post_dispatch_plan?filter[id][_in]=${candidatePlanIds.join(
            ","
          )}&limit=-1&fields=id,status`
        );
        const activePlanIds = new Set(
          linkedPlans.filter((p) => p.status !== "Reject").map((p) => Number(p.id))
        );

        for (const link of existingLinks) {
          if (activePlanIds.has(toId(link.post_dispatch_plan_id))) {
            assignedInvoiceIds.add(toId(link.invoice_id));
          }
        }
      }
    }

    const includedOrderIdsSet = new Set(includedOrders.map((o) => Number(o.order_id)));

    // Require at least one invoice per Sales Order and exclude SOs whose invoices are already assigned
    const eligibleOrders = allCandidateOrders.filter((o) => {
      const oId = Number(o.order_id);
      const invs = getInvoicesForOrder(invoiceMap, oId, o.order_no);
      if (invs.length === 0) return false;
      if (includedOrderIdsSet.has(oId)) return true;
      return invs.every((inv) => !assignedInvoiceIds.has(inv.invoice_id));
    });

    if (eligibleOrders.length === 0) {
      return NextResponse.json({ success: true, data: [] });
    }

    // 4. Enrich with customers and branches
    const customerCodes = Array.from(
      new Set(eligibleOrders.map((o) => o.customer_code).filter(Boolean))
    );
    const branchIds = Array.from(
      new Set(
        eligibleOrders
          .map((o) => Number(o.branch_id))
          .filter((n) => !Number.isNaN(n) && n > 0)
      )
    );

    const [customers, branches] = await Promise.all([
      customerCodes.length > 0
        ? directusGet<RawCustomerRow>(
            `/items/customer?filter[customer_code][_in]=${customerCodes
              .map((c) => encodeURIComponent(c))
              .join(",")}&limit=-1&fields=customer_code,customer_name,store_name,city`
          )
        : Promise.resolve([]),
      branchIds.length > 0
        ? directusGet<RawBranchRow>(
            `/items/branches?filter[id][_in]=${branchIds.join(
              ","
            )}&limit=-1&fields=id,branch_name,branch_code`
          )
        : Promise.resolve([]),
    ]);

    const customerMap = new Map(customers.map((c) => [c.customer_code, c]));
    const branchMap = new Map(branches.map((b) => [Number(b.id), b.branch_name]));

    let results: EligibleSalesOrder[] = eligibleOrders.map((o) => {
      const oId = Number(o.order_id);
      const cust = customerMap.get(o.customer_code);
      const invs = getInvoicesForOrder(invoiceMap, oId, o.order_no);
      const computedAmount = invs.reduce((sum, inv) => sum + Number(inv.total_amount || 0), 0);

      return {
        order_id: oId,
        order_no: o.order_no,
        order_status: o.order_status,
        customer_code: o.customer_code,
        customer_name: cust?.customer_name || o.customer_code || "-",
        store_name: cust?.store_name || cust?.customer_name || o.customer_code || "-",
        city: cust?.city || "-",
        branch_id: Number(o.branch_id || 0),
        branch_name: o.branch_id ? branchMap.get(Number(o.branch_id)) || "-" : "-",
        total_amount: computedAmount,
        created_date: o.created_date ?? o.order_date ?? null,
        invoices: invs,
      };
    });

    if (search) {
      results = results.filter(
        (item) =>
          item.order_no.toLowerCase().includes(search) ||
          item.customer_name.toLowerCase().includes(search) ||
          item.store_name.toLowerCase().includes(search) ||
          item.customer_code.toLowerCase().includes(search) ||
          item.city.toLowerCase().includes(search) ||
          item.invoices.some((inv) => inv.invoice_no.toLowerCase().includes(search))
      );
    }

    return NextResponse.json({ success: true, data: results });
  } catch (error) {
    console.error("[Dispatch Plan API] GET /invoices error:", error);
    return NextResponse.json(
      {
        success: false,
        message: (error as Error).message || "Failed to fetch eligible sales orders",
      },
      { status: 500 }
    );
  }
}
