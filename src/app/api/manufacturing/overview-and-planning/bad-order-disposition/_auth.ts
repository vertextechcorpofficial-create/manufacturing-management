import { NextResponse } from "next/server";
import {
    JOB_ORDER_MODULE_PATHS,
    JobOrderModuleAccessError,
    requireJobOrderModuleAccess,
    type AuthorizedJobOrderUser,
} from "@/app/api/manufacturing/job-orders/_module-access";

export type AuthResult =
    | { ok: true; user: AuthorizedJobOrderUser }
    | { ok: false; response: NextResponse };

function handleAuthError(error: unknown, fallbackMessage: string, fallbackStatus = 503): AuthResult {
    if (error instanceof JobOrderModuleAccessError) {
        return {
            ok: false,
            response: NextResponse.json(
                { success: false, error: error.message, code: error.code },
                { status: error.status }
            ),
        };
    }
    return {
        ok: false,
        response: NextResponse.json(
            {
                success: false,
                error: fallbackMessage,
                code: fallbackStatus === 403 ? "MODULE_ACCESS_REQUIRED" : "MODULE_ACCESS_SERVICE_UNAVAILABLE",
            },
            { status: fallbackStatus }
        ),
    };
}

export async function authorizeDispositionView(): Promise<AuthResult> {
    try {
        const user = await requireJobOrderModuleAccess([
            JOB_ORDER_MODULE_PATHS.planning,
            JOB_ORDER_MODULE_PATHS.production,
            JOB_ORDER_MODULE_PATHS.qualityAssurance,
            JOB_ORDER_MODULE_PATHS.costVariance,
        ]);
        return { ok: true, user };
    } catch (error) {
        return handleAuthError(error, "Unable to authorize Bad Order Disposition access.");
    }
}

export async function authorizeDispositionCommit(): Promise<AuthResult> {
    try {
        const user = await requireJobOrderModuleAccess([
            JOB_ORDER_MODULE_PATHS.qualityAssurance,
            JOB_ORDER_MODULE_PATHS.planning,
            JOB_ORDER_MODULE_PATHS.production,
        ]);
        return { ok: true, user };
    } catch (error) {
        return handleAuthError(error, "Unauthorized to commit bad order dispositions.", 403);
    }
}
