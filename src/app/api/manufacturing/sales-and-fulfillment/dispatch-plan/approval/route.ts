import { NextRequest, NextResponse } from "next/server";
import { queryPostDispatchPlanList } from "../_helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/manufacturing/sales-and-fulfillment/dispatch-plan/approval
 * Lists `post_dispatch_plan` records for the Approval queue (For Approval, For Clearance/Posted, Reject).
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const search = (searchParams.get("search") || "").trim().toLowerCase();
    const branchIdParam = searchParams.get("branchId");
    const branchId = branchIdParam ? Number(branchIdParam) : null;
    const status = (searchParams.get("status") || "For Approval").trim();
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
    console.error("[Dispatch Plan API] GET /approval error:", error);
    return NextResponse.json(
      {
        success: false,
        message: (error as Error).message || "Failed to load dispatch plans for approval",
      },
      { status: 500 }
    );
  }
}
