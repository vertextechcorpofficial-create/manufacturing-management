import { NextResponse } from "next/server";
import {
    GET as legacyCancellationGet,
    POST as legacyCancellationPost,
} from "@/app/api/manufacturing/production/job-order-cancellation/route";
import {
    buildInternalRequest,
    fetchProductsDescriptionMap,
    positiveInt,
    requireAuthenticatedUser,
} from "../../../_shared/server-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function enrichCancellationPayload(payload: Record<string, unknown>) {
    const data = payload.data as Record<string, unknown> | undefined;
    if (!data || typeof data !== "object") return payload;

    const productIds = new Set<number>();
    const mainProdId = positiveInt(data.productId);
    if (mainProdId) productIds.add(mainProdId);
    const lines = Array.isArray(data.lines) ? (data.lines as Array<Record<string, unknown>>) : [];
    for (const line of lines) {
        const pid = positiveInt(line.productId);
        if (pid) productIds.add(pid);
    }

    const descMap = await fetchProductsDescriptionMap([...productIds]);
    return {
        ...payload,
        data: {
            ...data,
            productDescription: mainProdId ? (descMap.get(mainProdId)?.description ?? null) : null,
            cancellationImageUrl:
                typeof data.cancellationImageUrl === "string"
                    ? data.cancellationImageUrl.replace(
                        "/api/manufacturing/files",
                        "/api/manufacturing/shop-floor-and-quality/shop-floor-execution/files"
                    )
                    : null,
            lines: lines.map((line) => {
                const pid = positiveInt(line.productId);
                return {
                    ...line,
                    productDescription: pid ? (descMap.get(pid)?.description ?? null) : null,
                };
            }),
        },
    };
}

export async function GET(
    request: Request,
    context: { params: Promise<{ id: string }> }
) {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    try {
        const { id } = await context.params;
        const jobOrderId = positiveInt(id);
        if (!jobOrderId) {
            return NextResponse.json({ error: "A valid Job Order ID is required." }, { status: 400 });
        }

        const res = await legacyCancellationGet(
            buildInternalRequest(
                request,
                `/api/manufacturing/production/job-order-cancellation?joId=${jobOrderId}`,
                { method: "GET" }
            )
        );
        const payload = (await res.json().catch(() => null)) as Record<string, unknown> | null;
        if (!res.ok || !payload) {
            return NextResponse.json(
                { error: (payload?.error as string) || "Failed to load cancellation preview." },
                { status: res.ok ? 502 : res.status }
            );
        }

        return NextResponse.json(await enrichCancellationPayload(payload));
    } catch (error) {
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to load cancellation preview." },
            { status: 500 }
        );
    }
}

export async function POST(
    request: Request,
    context: { params: Promise<{ id: string }> }
) {
    const auth = await requireAuthenticatedUser();
    if (!auth.ok) return auth.response;

    try {
        const { id } = await context.params;
        const jobOrderId = positiveInt(id);
        if (!jobOrderId) {
            return NextResponse.json({ error: "A valid Job Order ID is required." }, { status: 400 });
        }

        const res = await legacyCancellationPost(request);
        const payload = (await res.json().catch(() => null)) as Record<string, unknown> | null;
        if (!res.ok || !payload) {
            return NextResponse.json(
                { error: (payload?.error as string) || "Failed to process request." },
                { status: res.ok ? 502 : res.status }
            );
        }

        return NextResponse.json(await enrichCancellationPayload(payload));
    } catch (error) {
        return NextResponse.json(
            { error: error instanceof Error ? error.message : "Failed to process request." },
            { status: 500 }
        );
    }
}
