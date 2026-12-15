import { NextResponse } from "next/server";
import { DIRECTUS_URL, headers } from "@/app/api/manufacturing/directus-api";

export async function GET() {
    try {
        const [res, linesRes] = await Promise.all([
            fetch(`${DIRECTUS_URL}/items/manufacturing_work_centers?limit=-1`, {
                headers,
                cache: "no-store",
            }),
            fetch(
                `${DIRECTUS_URL}/items/manufacturing_production_lines?limit=-1&fields=production_line_id,line_name`,
                {
                    headers,
                    cache: "no-store",
                }
            ),
        ]);

        if (!res.ok) {
            throw new Error(`Directus failed to fetch work centers: ${res.status}`);
        }

        const [json, linesJson] = await Promise.all([
            res.json(),
            linesRes.ok ? linesRes.json().catch(() => ({ data: [] })) : Promise.resolve({ data: [] }),
        ]);

        const lineNameById = new Map<number, string>();
        for (const line of Array.isArray(linesJson?.data) ? linesJson.data : []) {
            const lid = Number((line as Record<string, unknown>).production_line_id);
            const lname = String((line as Record<string, unknown>).line_name || "").trim();
            if (lid > 0 && lname) lineNameById.set(lid, lname);
        }

        const items = (json.data || []).map((wc: Record<string, unknown>) => {
            const rawLine = wc.production_line_id;
            const parsedLineId =
                rawLine && typeof rawLine === "object"
                    ? Number((rawLine as Record<string, unknown>).production_line_id ?? (rawLine as Record<string, unknown>).id ?? 0)
                    : Number(rawLine || 0);
            const productionLineId = Number.isSafeInteger(parsedLineId) && parsedLineId > 0 ? parsedLineId : null;
            return {
                work_center_id: Number(wc.work_center_id),
                work_center_name: String(wc.work_center_name || ""),
                overhead_cost_per_hour: Number(wc.overhead_cost_per_hour || 0),
                capacity_per_hour: Number(wc.capacity_per_hour || 0),
                is_active: wc.is_active !== false && Number(wc.is_active ?? 1) !== 0,
                asset_id: wc.asset_id ?? null,
                department_id: wc.department_id ?? null,
                production_line_id: productionLineId,
                production_line_name: productionLineId ? lineNameById.get(productionLineId) ?? null : null,
            };
        });

        return NextResponse.json(items);
    } catch (e) {
        console.error("API Error fetching finished-goods work centers:", e);
        return NextResponse.json(
            { error: (e as Error).message || "Failed to fetch work centers" },
            { status: 500 }
        );
    }
}
