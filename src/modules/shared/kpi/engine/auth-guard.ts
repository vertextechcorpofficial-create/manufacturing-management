import { cookies } from "next/headers";
import { COOKIE_NAME, SPRING_COOKIE_NAME, decodeJwtPayload } from "@/lib/auth-utils";

export type KpiActionPermission = "view" | "configure" | "submit" | "approve";

export type KpiAuthResult =
    | {
          ok: true;
          userId: number | null;
          isAdmin: boolean;
          canConfigure: boolean;
          canSubmit: boolean;
          canApprove: boolean;
          accessToken: string;
      }
    | { ok: false; status: number; error: string };

function positiveId(value: unknown): number | null {
    const n = Number(value);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/**
 * Lightweight session check relying on the app's global RBAC (src/middleware.ts).
 * Any authenticated user permitted by global RBAC to access the module can view,
 * configure, submit, approve, and reject KPI targets. Extracts userId from the
 * session JWT purely for audit attribution (created_by / requested_by / approved_by).
 */
export async function authorizeKpiAccess(
    _allowedPaths: readonly string[] = [],
    _requiredAction: KpiActionPermission = "view",
    _signal?: AbortSignal
): Promise<KpiAuthResult> {
    void _allowedPaths;
    void _requiredAction;
    void _signal;

    const cookieStore = await cookies();
    const token =
        cookieStore.get(COOKIE_NAME)?.value ||
        cookieStore.get(SPRING_COOKIE_NAME)?.value ||
        cookieStore.get("token")?.value;

    if (!token) {
        return { ok: false, status: 401, error: "Authentication is required." };
    }

    const payload = decodeJwtPayload(token);
    const userId = positiveId(
        payload?.id ?? payload?.user_id ?? payload?.userId ?? payload?.sub
    );
    const isAdmin =
        payload?.admin === true ||
        payload?.isAdmin === true ||
        String(payload?.role ?? "").toUpperCase() === "ADMIN";

    return {
        ok: true,
        userId,
        isAdmin,
        canConfigure: true,
        canSubmit: true,
        canApprove: true,
        accessToken: token,
    };
}
