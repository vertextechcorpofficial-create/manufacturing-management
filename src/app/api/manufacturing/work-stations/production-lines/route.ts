import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { DIRECTUS_URL, headers } from "@/app/api/manufacturing/directus-api";
import { COOKIE_NAME, decodeJwtPayload } from "@/lib/auth-utils";
import { nowUtcSql } from "@/lib/datetime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface DirectusProductionLine {
    production_line_id: number | string;
    line_name: string;
    is_active?: string | number | boolean | null;
    created_at?: string | null;
    created_by?: number | string | null;
    updated_at?: string | null;
    updated_by?: number | string | null;
    deleted_at?: string | null;
    deleted_by?: number | string | null;
}

function normalizeProductionLine(row: DirectusProductionLine) {
    return {
        production_line_id: Number(row.production_line_id),
        line_name: String(row.line_name ?? "").trim(),
        is_active:
            row.is_active === undefined || row.is_active === null
                ? true
                : Boolean(Number(row.is_active)),
        created_at: row.created_at ?? null,
        created_by: row.created_by != null ? Number(row.created_by) : null,
        updated_at: row.updated_at ?? null,
        updated_by: row.updated_by != null ? Number(row.updated_by) : null,
        deleted_at: row.deleted_at ?? null,
        deleted_by: row.deleted_by != null ? Number(row.deleted_by) : null,
    };
}

async function resolveAuthenticatedUserId(): Promise<number | null> {
    const cookieStore = await cookies();
    const token = cookieStore.get(COOKIE_NAME)?.value;
    if (!token) return null;

    const payload = decodeJwtPayload(token);
    if (!payload) return null;

    const rawId = payload.id ?? payload.user_id ?? payload.sub;
    const numericId = Number(rawId);
    if (!Number.isSafeInteger(numericId) || numericId <= 0) {
        return null;
    }
    return numericId;
}

export async function GET() {
    try {
        const queryParams = new URLSearchParams({
            limit: "-1",
            sort: "line_name",
            fields: "production_line_id,line_name,is_active,created_at,created_by,updated_at,updated_by,deleted_at,deleted_by",
            "filter[is_active][_eq]": "true",
            "filter[deleted_at][_null]": "true",
        });

        const res = await fetch(
            `${DIRECTUS_URL}/items/manufacturing_production_lines?${queryParams.toString()}`,
            { headers, cache: "no-store" }
        );

        if (!res.ok) {
            const errText = await res.text().catch(() => "");
            throw new Error(
                `Failed to fetch production lines from Directus (${res.status})${errText ? `: ${errText}` : ""}`
            );
        }

        const json = (await res.json()) as { data?: DirectusProductionLine[] };
        const rows = Array.isArray(json.data) ? json.data : [];
        return NextResponse.json(rows.map(normalizeProductionLine));
    } catch (e) {
        console.error("API Error fetching work-stations production lines:", e);
        return NextResponse.json(
            { error: e instanceof Error ? e.message : "Failed to fetch production lines" },
            { status: 500 }
        );
    }
}

export async function POST(request: Request) {
    try {
        const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        if (!body || typeof body !== "object" || Array.isArray(body)) {
            return NextResponse.json(
                { error: "Request body must be a JSON object." },
                { status: 400 }
            );
        }

        const rawName = body.line_name;
        if (typeof rawName !== "string" || !rawName.trim()) {
            return NextResponse.json(
                { error: "Production line name is required." },
                { status: 400 }
            );
        }

        const lineName = rawName.trim();
        if (lineName.length > 255) {
            return NextResponse.json(
                { error: "Production line name cannot exceed 255 characters." },
                { status: 400 }
            );
        }

        const userId = await resolveAuthenticatedUserId();
        if (!userId) {
            return NextResponse.json(
                { error: "Unable to resolve authenticated user for audit tracking. Please sign in again." },
                { status: 401 }
            );
        }

        const createdAtUtc = nowUtcSql();
        if (!createdAtUtc) {
            return NextResponse.json(
                { error: "Unable to generate UTC timestamp for audit tracking." },
                { status: 500 }
            );
        }

        // Verify case-insensitive uniqueness before inserting
        const duplicateFilter = encodeURIComponent(
            JSON.stringify({ line_name: { _icontains: lineName } })
        );
        const dupRes = await fetch(
            `${DIRECTUS_URL}/items/manufacturing_production_lines?filter=${duplicateFilter}&fields=production_line_id,line_name&limit=-1`,
            { headers, cache: "no-store" }
        );

        if (!dupRes.ok) {
            return NextResponse.json(
                { error: "Unable to verify production line uniqueness." },
                { status: 503 }
            );
        }

        const dupJson = (await dupRes.json()) as {
            data?: Array<{ production_line_id?: unknown; line_name?: unknown }>;
        };
        const isDuplicate = (dupJson.data || []).some(
            (record) => String(record.line_name ?? "").trim().toLowerCase() === lineName.toLowerCase()
        );

        if (isDuplicate) {
            return NextResponse.json(
                { error: `Production line "${lineName}" already exists.` },
                { status: 409 }
            );
        }

        const directusPayload = {
            line_name: lineName,
            is_active: true,
            created_at: createdAtUtc,
            created_by: userId,
        };

        const createRes = await fetch(`${DIRECTUS_URL}/items/manufacturing_production_lines`, {
            method: "POST",
            headers,
            body: JSON.stringify(directusPayload),
        });

        if (!createRes.ok) {
            const errText = await createRes.text().catch(() => "");
            throw new Error(
                `Failed to create production line in Directus (${createRes.status})${errText ? `: ${errText}` : ""}`
            );
        }

        const createJson = (await createRes.json()) as { data?: DirectusProductionLine };
        if (!createJson.data) {
            throw new Error("Directus returned an empty response when creating production line.");
        }

        return NextResponse.json(
            {
                success: true,
                productionLine: normalizeProductionLine(createJson.data),
            },
            { status: 201 }
        );
    } catch (e) {
        console.error("API Error creating production line:", e);
        return NextResponse.json(
            { error: e instanceof Error ? e.message : "Failed to create production line" },
            { status: 500 }
        );
    }
}
