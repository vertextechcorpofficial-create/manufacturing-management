export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { authorizeDispositionView } from "./_auth";
import { fetchBadOrderQueue } from "./_data";
import { queueQuerySchema } from "./_schema";

export async function GET(request: Request) {
    const auth = await authorizeDispositionView();
    if (!auth.ok) return auth.response;

    try {
        const { searchParams } = new URL(request.url);
        const parsed = queueQuerySchema.safeParse({
            search: searchParams.get("search") || undefined,
            sourceType: searchParams.get("sourceType") || undefined,
            productId: searchParams.get("productId") || undefined,
            branchId: searchParams.get("branchId") || undefined,
            status: searchParams.get("status") || undefined,
            dateFrom: searchParams.get("dateFrom") || undefined,
            dateTo: searchParams.get("dateTo") || undefined,
        });

        if (!parsed.success) {
            return NextResponse.json(
                {
                    success: false,
                    error: "Invalid filter parameters.",
                    details: parsed.error.flatten(),
                },
                { status: 400 }
            );
        }

        const result = await fetchBadOrderQueue(parsed.data);
        return NextResponse.json({
            success: true,
            data: result.items,
            meta: result.meta,
        });
    } catch (error) {
        const message =
            error instanceof Error
                ? error.message
                : "Failed to load Bad Order Disposition queue.";
        return NextResponse.json({ success: false, error: message }, { status: 500 });
    }
}
