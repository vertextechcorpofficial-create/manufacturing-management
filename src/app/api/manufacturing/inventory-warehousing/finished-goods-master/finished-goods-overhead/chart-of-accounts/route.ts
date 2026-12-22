import { NextResponse } from "next/server";
import { getEligibleExpenseAccounts } from "@/app/api/manufacturing/expense-types/_domain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
    try {
        const accounts = await getEligibleExpenseAccounts();
        return NextResponse.json(accounts);
    } catch (e) {
        console.error("API Error fetching chart of accounts:", e);
        return NextResponse.json(
            { error: e instanceof Error ? e.message : "Failed to fetch chart of accounts" },
            { status: 500 }
        );
    }
}
