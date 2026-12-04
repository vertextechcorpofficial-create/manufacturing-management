import { NextResponse } from "next/server";
import { DIRECTUS_URL, headers } from "@/app/api/manufacturing/directus-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RawVersionRow {
    version_id: number;
    product_id: number | { product_id?: number } | null;
    version_name?: string | null;
    status?: string | null;
    is_primary?: boolean | number | string | null;
    is_deleted?: boolean | number | string | null;
}

export async function GET() {
    try {
        const url = `${DIRECTUS_URL}/items/product_manufacturing_version?filter[status][_eq]=Active&fields=version_id,product_id,version_name,status,is_primary,is_deleted&sort=-is_primary,-version_id&limit=-1`;
        const res = await fetch(url, { headers, cache: "no-store" });
        if (!res.ok) {
            return NextResponse.json(
                { error: `Failed to load primary versions (${res.status})` },
                { status: res.status }
            );
        }

        const json = await res.json();
        const rows: RawVersionRow[] = Array.isArray(json?.data) ? json.data : [];

        const result: Record<string, { version_id: number; version_name: string; is_primary: boolean }> = {};

        for (const row of rows) {
            const isDeleted = row.is_deleted === 1 || row.is_deleted === true || String(row.is_deleted) === "1";
            if (isDeleted) continue;

            const rawPid = row.product_id;
            const pid = typeof rawPid === "object" && rawPid !== null ? Number(rawPid.product_id) : Number(rawPid);
            if (!Number.isFinite(pid) || pid <= 0) continue;

            const key = String(pid);
            const isPrimary = row.is_primary === true || row.is_primary === 1 || String(row.is_primary) === "1";

            if (!result[key] || (isPrimary && !result[key].is_primary)) {
                result[key] = {
                    version_id: Number(row.version_id),
                    version_name: String(row.version_name || `Version #${row.version_id}`),
                    is_primary: isPrimary
                };
            }
        }

        return NextResponse.json(result);
    } catch (err) {
        console.error("Error fetching primary versions map:", err);
        return NextResponse.json(
            { error: err instanceof Error ? err.message : "Failed to load primary versions." },
            { status: 500 }
        );
    }
}
