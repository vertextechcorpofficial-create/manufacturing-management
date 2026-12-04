import { NextRequest, NextResponse } from "next/server";
import { addEquipmentDocument } from "@/modules/manufacturing-management/master-data/equipments-machineries-master-data/services/equipment.service";
import { createDocumentSchema } from "@/modules/manufacturing-management/master-data/equipments-machineries-master-data/types/equipment.schema";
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
        const parsed = createDocumentSchema.parse(body);
        const userId = await getAuthenticatedUserId();
        const doc = await addEquipmentDocument(equipmentId, parsed, userId);
        return NextResponse.json({ data: doc }, { status: 201 });
    } catch (err) {
        return handleApiError(err);
    }
}
