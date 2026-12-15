import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { ZodError } from "zod";
import { decodeJwtPayload } from "@/lib/auth-utils";
import { BreakdownServiceError } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/breakdown.service";
import type { AuthenticatedActor } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.types";

function pickString(obj: Record<string, unknown> | null | undefined, keys: string[]): string {
    if (!obj) return "";
    for (const k of keys) {
        const v = obj[k];
        if (typeof v === "string" && v.trim()) return v.trim();
    }
    return "";
}

export async function getAuthenticatedActor(): Promise<AuthenticatedActor> {
    try {
        const cookieStore = await cookies();
        const token =
            cookieStore.get("vos_mm_access_token")?.value ||
            cookieStore.get("vos_mm_springboot_token")?.value;

        if (!token) {
            return { id: null, name: "Operator", role: "User" };
        }

        const payload = decodeJwtPayload(token) as Record<string, unknown> | null;
        const rawId = payload?.id ?? payload?.user_id ?? payload?.userId ?? payload?.sub;
        const parsedId = Number(rawId);
        const id = Number.isSafeInteger(parsedId) && parsedId > 0 ? parsedId : null;

        const first = pickString(payload, [
            "Firstname",
            "FirstName",
            "firstName",
            "firstname",
            "first_name",
        ]);
        const last = pickString(payload, [
            "LastName",
            "Lastname",
            "lastName",
            "lastname",
            "last_name",
        ]);
        const email = pickString(payload, ["email", "Email", "user_email"]);
        const role = pickString(payload, ["role", "Role", "user_position"]) || "User";
        const name = [first, last].filter(Boolean).join(" ").trim() || email || "Operator";

        return { id, name, role };
    } catch {
        return { id: null, name: "Operator", role: "User" };
    }
}

export function handleBreakdownApiError(err: unknown) {
    if (err instanceof ZodError) {
        const details = err.issues.map((issue) => {
            const field = issue.path.length > 0 ? String(issue.path[issue.path.length - 1]) : "Field";
            return `${field}: ${issue.message}`;
        });
        return NextResponse.json(
            {
                error: "Please check the required fields.",
                details,
            },
            { status: 400 }
        );
    }

    if (err instanceof BreakdownServiceError) {
        return NextResponse.json(
            { error: err.message, code: err.code },
            { status: err.statusCode }
        );
    }

    console.error("[Machine Breakdown API] Unhandled error:", err);
    return NextResponse.json(
        { error: "Something went wrong while processing your request. Please try again." },
        { status: 500 }
    );
}
