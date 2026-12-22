import { NextResponse } from "next/server";
import { DIRECTUS_URL, headers } from "@/app/api/manufacturing/directus-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
    try {
        const url = `${DIRECTUS_URL}/items/categories?limit=-1&sort=category_name`;
        const res = await fetch(url, { headers, cache: "no-store" });
        if (!res.ok) {
            return NextResponse.json({ error: `Directus failed to fetch categories: ${res.status}` }, { status: res.status });
        }
        const json = await res.json();
        return NextResponse.json(json.data || []);
    } catch (e) {
        console.error("API Error fetching categories:", e);
        return NextResponse.json({ error: (e as Error).message || "Failed to fetch categories" }, { status: 500 });
    }
}
