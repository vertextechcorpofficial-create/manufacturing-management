export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { authorizeJobCostView } from "./_auth";
import { fetchJobCostRegister } from "./_data";

export async function GET(request: Request) {
    const auth = await authorizeJobCostView();
    if (!auth.ok) return auth.response;

    try {
        const { searchParams } = new URL(request.url);
        const search = searchParams.get("search") ?? undefined;
        const readiness = searchParams.get("readiness") ?? undefined;
        const items = await fetchJobCostRegister({ search, readiness });
        return NextResponse.json({ success: true, data: items });
    } catch (error) {
        const message =
            error instanceof Error
                ? error.message
                : "Failed to load Job Cost & Close register.";
        return NextResponse.json(
            { success: false, error: message },
            { status: 500 }
        );
    }
}
