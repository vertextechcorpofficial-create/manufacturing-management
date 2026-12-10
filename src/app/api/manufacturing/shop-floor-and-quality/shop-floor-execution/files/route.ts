import { NextResponse } from "next/server";
import { cleanText, directusStreamAsset, requireAuthenticatedUser } from "../_shared/server-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    try {
        const id = cleanText(new URL(request.url).searchParams.get("id"));
        if (!id) {
            return NextResponse.json(
                { error: "File ID is required.", code: "FILE_ID_REQUIRED" },
                { status: 400 }
            );
        }
        return await directusStreamAsset(id, request.headers.get("range"));
    } catch (error) {
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to load file." },
            { status: 500 }
        );
    }
}
