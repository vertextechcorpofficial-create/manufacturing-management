export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { DIRECTUS_URL, headers } from "@/app/api/manufacturing/directus-api";

export async function GET() {
    try {
        const res = await fetch(
            `${DIRECTUS_URL}/items/manufacturing_production_lines?limit=-1&sort=line_name&fields=production_line_id,line_name,is_active`,
            {
                headers,
                cache: "no-store",
            }
        );

        if (!res.ok) {
            throw new Error(`Directus failed to fetch production lines: ${res.status}`);
        }

        const json = await res.json();
        const rows = Array.isArray(json?.data) ? json.data : [];
        const items = rows
            .filter((row: Record<string, unknown>) => {
                const active = row.is_active;
                return active === undefined || active === null || active === true || Number(active) === 1;
            })
            .map((row: Record<string, unknown>) => ({
                production_line_id: Number(row.production_line_id),
                line_name: String(row.line_name || "").trim(),
                is_active: true,
            }))
            .filter((row: { production_line_id: number; line_name: string }) => row.production_line_id > 0 && row.line_name.length > 0);

        return NextResponse.json(items);
    } catch (e) {
        console.error("API Error fetching finished-goods production lines:", e);
        return NextResponse.json(
            { error: (e as Error).message || "Failed to fetch production lines" },
            { status: 500 }
        );
    }
}
