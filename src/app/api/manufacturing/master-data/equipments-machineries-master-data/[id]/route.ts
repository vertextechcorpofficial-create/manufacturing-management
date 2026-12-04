import { NextRequest, NextResponse } from "next/server";
import {
    fetchEquipmentProfile,
    updateEquipment,
} from "@/modules/manufacturing-management/master-data/equipments-machineries-master-data/services/equipment.service";
import { updateEquipmentSchema } from "@/modules/manufacturing-management/master-data/equipments-machineries-master-data/types/equipment.schema";
import { getAuthenticatedUserId, handleApiError } from "../_auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
    _req: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await context.params;
        const equipmentId = Number(id);
        if (!Number.isInteger(equipmentId) || equipmentId <= 0) {
            return NextResponse.json({ error: "Invalid equipment ID" }, { status: 400 });
        }
        const profile = await fetchEquipmentProfile(equipmentId);
        return NextResponse.json({ data: profile });
    } catch (err) {
        return handleApiError(err);
    }
}

export async function PATCH(
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await context.params;
        const equipmentId = Number(id);
        if (!Number.isInteger(equipmentId) || equipmentId <= 0) {
            return NextResponse.json({ error: "Invalid equipment ID" }, { status: 400 });
        }
        const body = await req.json();
        const parsed = updateEquipmentSchema.parse(body);
        const userId = await getAuthenticatedUserId();
        const updated = await updateEquipment(equipmentId, parsed, userId);
        return NextResponse.json({ data: updated });
    } catch (err) {
        return handleApiError(err);
    }
}
