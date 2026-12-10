import { NextResponse } from "next/server";
import { GET as legacyFilesGet } from "@/app/api/manufacturing/files/route";
import { requireAuthenticatedUser } from "../_shared/server-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    try {
        return await legacyFilesGet(request);
    } catch (error) {
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to load file." },
            { status: 500 }
        );
    }
}
