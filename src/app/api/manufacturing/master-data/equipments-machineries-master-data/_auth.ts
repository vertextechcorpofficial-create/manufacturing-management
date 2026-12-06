import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { decodeJwtPayload } from "@/lib/auth-utils";
import {
    EquipmentServiceError,
    formatFieldLabel,
} from "@/modules/manufacturing-management/master-data/equipments-machineries-master-data/services/equipment.service";
import { ZodError } from "zod";

export async function getAuthenticatedUserId(): Promise<number | null> {
    try {
        const cookieStore = await cookies();
        const token =
            cookieStore.get("vos_mm_access_token")?.value ||
            cookieStore.get("vos_mm_springboot_token")?.value;
        if (!token) return null;
        const payload = decodeJwtPayload(token);
        const raw = payload?.id ?? payload?.user_id ?? payload?.userId ?? payload?.sub;
        const num = Number(raw);
        return Number.isFinite(num) && num > 0 ? num : null;
    } catch {
        return null;
    }
}

export function handleApiError(err: unknown) {
    if (err instanceof ZodError) {
        const details = err.issues.map((i) => {
            const field = i.path.length > 0 ? formatFieldLabel(String(i.path[i.path.length - 1])) : "Field";
            return `${field}: ${i.message}`;
        });
        return NextResponse.json(
            {
                error: "Please check the following fields",
                details,
            },
            { status: 400 }
        );
    }
    if (err instanceof EquipmentServiceError) {
        return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    console.error("[Equipment API] Unhandled error:", err);
    return NextResponse.json(
        { error: "Something went wrong while processing your request. Please try again." },
        { status: 500 }
    );
}
