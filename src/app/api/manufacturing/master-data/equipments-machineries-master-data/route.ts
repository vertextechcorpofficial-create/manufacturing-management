import { NextRequest, NextResponse } from "next/server";
import {
    buildDashboardSummary,
    createEquipment,
    fetchEquipmentList,
    fetchEquipmentLookups,
} from "@/modules/manufacturing-management/master-data/equipments-machineries-master-data/services/equipment.service";
import { createEquipmentSchema } from "@/modules/manufacturing-management/master-data/equipments-machineries-master-data/types/equipment.schema";
import { getAuthenticatedUserId, handleApiError } from "./_auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
    try {
        const sp = req.nextUrl.searchParams;
        const records = await fetchEquipmentList({
            search: sp.get("search") || undefined,
            class_id: sp.get("class_id") || undefined,
            status: sp.get("status") || undefined,
            criticality: sp.get("criticality") || undefined,
            branch_id: sp.get("branch_id") || undefined,
            department_id: sp.get("department_id") || undefined,
            work_center_id: sp.get("work_center_id") || undefined,
            available_only: sp.get("available_only") === "true",
        });

        if (sp.get("include_summary") === "true") {
            const lookups = await fetchEquipmentLookups();
            const summary = await buildDashboardSummary(records, lookups.classes);
            return NextResponse.json({ data: records, summary });
        }

        return NextResponse.json({ data: records });
    } catch (err) {
        return handleApiError(err);
    }
}

export async function POST(req: NextRequest) {
    try {
        const body = await req.json();
        const parsed = createEquipmentSchema.parse(body);
        const userId = await getAuthenticatedUserId();
        const created = await createEquipment(parsed, userId);
        return NextResponse.json({ data: created }, { status: 201 });
    } catch (err) {
        return handleApiError(err);
    }
}
