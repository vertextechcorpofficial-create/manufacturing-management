import { NextResponse } from "next/server";
import { fetchEquipmentLookups } from "@/modules/manufacturing-management/master-data/equipments-machineries-master-data/services/equipment.service";
import { handleApiError } from "../_auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
    try {
        const lookups = await fetchEquipmentLookups();
        return NextResponse.json({ data: lookups });
    } catch (err) {
        return handleApiError(err);
    }
}
