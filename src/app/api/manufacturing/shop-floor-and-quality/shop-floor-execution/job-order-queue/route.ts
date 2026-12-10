import { NextResponse } from "next/server";
import { errorToNextResponse, requireAuthenticatedUser } from "../_shared/server-helpers";
import { loadTerminalQueue } from "../_shared/job-order-queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    try {
        const result = await loadTerminalQueue();
        return NextResponse.json(result);
    } catch (error) {
        return errorToNextResponse(error, "Failed to load the production queue.");
    }
}
