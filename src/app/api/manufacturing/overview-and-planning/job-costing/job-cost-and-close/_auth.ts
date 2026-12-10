import { NextResponse } from "next/server";
import {
    JOB_ORDER_MODULE_PATHS,
    JobOrderModuleAccessError,
    requireJobOrderModuleAccess,
    type AuthorizedJobOrderUser,
} from "@/app/api/manufacturing/job-orders/_module-access";

export async function authorizeJobCostView(): Promise<
    { ok: true; user: AuthorizedJobOrderUser } | { ok: false; response: NextResponse }
> {
    try {
        const user = await requireJobOrderModuleAccess([
            JOB_ORDER_MODULE_PATHS.costVariance,
            JOB_ORDER_MODULE_PATHS.qualityAssurance,
            JOB_ORDER_MODULE_PATHS.planning,
            JOB_ORDER_MODULE_PATHS.production,
        ]);
        return { ok: true, user };
    } catch (error) {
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
                    error: "Unable to authorize Job Cost & Close access.",
                    code: "MODULE_ACCESS_SERVICE_UNAVAILABLE",
                },
                { status: 503 }
            ),
        };
    }
}

export async function authorizeJobCostClose(): Promise<
    { ok: true; user: AuthorizedJobOrderUser } | { ok: false; response: NextResponse }
> {
    try {
        const user = await requireJobOrderModuleAccess([
            JOB_ORDER_MODULE_PATHS.qualityAssurance,
            JOB_ORDER_MODULE_PATHS.costVariance,
        ]);
        return { ok: true, user };
    } catch (error) {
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
                    error: "Unauthorized to close job order.",
                    code: "MODULE_ACCESS_REQUIRED",
                },
                { status: 403 }
            ),
        };
    }
}
