import { NextRequest, NextResponse } from "next/server";
import { addEquipmentMeterReading } from "@/modules/manufacturing-management/master-data/equipments-machineries-master-data/services/equipment.service";
import { createMeterReadingSchema } from "@/modules/manufacturing-management/master-data/equipments-machineries-master-data/types/equipment.schema";
import { getAuthenticatedUserId, handleApiError } from "../../_auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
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
        const parsed = createMeterReadingSchema.parse(body);
        const userId = await getAuthenticatedUserId();
        const reading = await addEquipmentMeterReading(equipmentId, parsed, userId);
        return NextResponse.json({ data: reading }, { status: 201 });
    } catch (err) {
        return handleApiError(err);
    }
}
