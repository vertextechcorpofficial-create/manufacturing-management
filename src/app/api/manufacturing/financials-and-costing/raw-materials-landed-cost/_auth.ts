import { cookies } from "next/headers";

const ACCESS_TOKEN_COOKIE = "vos_mm_access_token";
export const MODULE_BASE_PATH = "/mm/financials-and-costing/raw-materials-landed-cost";
export const MODULE_SLUG = "raw-materials-landed-cost";

export class RawMaterialsLandedCostAuthError extends Error {
    constructor(
        public readonly status: 401 | 403 | 500 | 503,
        public readonly code: string,
        message: string
    ) {
        super(message);
        this.name = "RawMaterialsLandedCostAuthError";
    }
}

interface AuthenticatedUserResponse {
    id?: unknown;
    admin?: unknown;
    isAdmin?: unknown;
    firstName?: unknown;
    middleName?: unknown;
    lastName?: unknown;
    suffixName?: unknown;
    email?: unknown;
}

interface DirectusUserRecord {
    user_id?: unknown;
    role?: unknown;
    isAdmin?: unknown;
}

interface ModuleAccessRecord {
    module_id?: { base_path?: unknown; slug?: unknown } | number | null;
}

export interface AuthorizedModuleActor {
    userId: number;
    displayName: string;
    admin: boolean;
    roleLabel: string;
}

function positiveInt(value: unknown): number | null {
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function normalizePath(value: unknown): string {
    if (typeof value !== "string") return "";
    return value.trim().replace(/\/+$/, "");
}

function formatDisplayName(user: AuthenticatedUserResponse): string {
    const name = [user.firstName, user.middleName, user.lastName, user.suffixName]
        .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
        .map((part) => part.trim())
        .join(" ");
    if (name) return name;
    if (typeof user.email === "string" && user.email.trim()) return user.email.trim();
    return "User";
}

function formatRoleLabel(rawRole: unknown, admin: boolean): string {
    if (admin) return "Administrator";
    if (typeof rawRole === "string") {
        const trimmed = rawRole.trim();
        if (trimmed) {
            if (trimmed.toUpperCase() === "ADMIN") return "Administrator";
            return trimmed
                .replace(/[_-]+/g, " ")
                .toLowerCase()
                .replace(/\b\w/g, (char) => char.toUpperCase());
        }
    }
    return "User";
}

async function fetchDirectusAuthJson<T>(path: string, dependency: string): Promise<T> {
    const directusBase = (process.env.NEXT_PUBLIC_API_BASE_URL || "").replace(/\/$/, "");
    const staticToken = process.env.DIRECTUS_STATIC_TOKEN || "";
    if (!directusBase || !staticToken) {
        throw new RawMaterialsLandedCostAuthError(
            500,
            "DIRECTUS_NOT_CONFIGURED",
            "Directus configuration is missing on the server."
        );
    }

    let response: Response;
    try {
        response = await fetch(`${directusBase}${path}`, {
            headers: {
                Authorization: `Bearer ${staticToken}`,
                Accept: "application/json",
            },
            cache: "no-store",
            signal: AbortSignal.timeout(10000),
        });
    } catch {
        throw new RawMaterialsLandedCostAuthError(
            503,
            "AUTH_DEPENDENCY_UNAVAILABLE",
            `Unable to reach ${dependency}.`
        );
    }

    if (!response.ok) {
        throw new RawMaterialsLandedCostAuthError(
            503,
            "AUTH_DEPENDENCY_FAILED",
            `Failed to verify ${dependency} (HTTP ${response.status}).`
        );
    }

    const body = (await response.json()) as { data?: T };
    return body.data as T;
}

/**
 * Enforces the same global RBAC (`user_access_modules`) on the API route that
 * `src/middleware.ts` enforces on page routes. Returns 401 if unauthenticated
 * and 403 if the user is not authorized for this module. Actor IDs come only
 * from the verified `/auth/me` session, never from request bodies.
 */
export async function requireModuleAccess(): Promise<AuthorizedModuleActor> {
    const token = (await cookies()).get(ACCESS_TOKEN_COOKIE)?.value;
    if (!token) {
        throw new RawMaterialsLandedCostAuthError(
            401,
            "UNAUTHENTICATED",
            "Please sign in to access Raw Materials Landed Cost."
        );
    }

    const springBase = (process.env.SPRING_API_BASE_URL || "").replace(/\/$/, "");
    if (!springBase) {
        throw new RawMaterialsLandedCostAuthError(
            500,
            "AUTH_SERVICE_UNCONFIGURED",
            "Authentication service is not configured."
        );
    }

    let authResponse: Response;
    try {
        authResponse = await fetch(`${springBase}/auth/me`, {
            headers: {
                Authorization: `Bearer ${token}`,
                Accept: "application/json",
            },
            cache: "no-store",
            signal: AbortSignal.timeout(10000),
        });
    } catch {
        throw new RawMaterialsLandedCostAuthError(
            503,
            "AUTH_SERVICE_UNAVAILABLE",
            "Authentication service is currently unavailable."
        );
    }

    if (authResponse.status === 401 || authResponse.status === 403) {
        throw new RawMaterialsLandedCostAuthError(
            401,
            "SESSION_EXPIRED",
            "Your session is invalid or has expired. Please sign in again."
        );
    }
    if (!authResponse.ok) {
        throw new RawMaterialsLandedCostAuthError(
            503,
            "AUTH_SERVICE_ERROR",
            "Authentication service returned an unexpected error."
        );
    }

    const authenticated = (await authResponse.json()) as AuthenticatedUserResponse;
    const userId = positiveInt(authenticated?.id);
    if (!userId) {
        throw new RawMaterialsLandedCostAuthError(
            401,
            "USER_IDENTITY_INVALID",
            "Unable to verify your user identity."
        );
    }

    const accessParams = new URLSearchParams({
        "filter[user_id][_eq]": String(userId),
        fields: "module_id.base_path,module_id.slug",
        limit: "-1",
    });

    const [userRecord, accessRows] = await Promise.all([
        fetchDirectusAuthJson<DirectusUserRecord | null>(
            `/items/user/${userId}?fields=user_id,role,isAdmin`,
            "user profile"
        ),
        fetchDirectusAuthJson<ModuleAccessRecord[] | null>(
            `/items/user_access_modules?${accessParams.toString()}`,
            "module access permissions"
        ),
    ]);

    const admin =
        authenticated?.admin === true ||
        authenticated?.isAdmin === true ||
        userRecord?.role === "ADMIN" ||
        userRecord?.isAdmin === true ||
        Number(userRecord?.isAdmin) === 1;

    const targetPath = normalizePath(MODULE_BASE_PATH);
    const hasAccess =
        admin ||
        (Array.isArray(accessRows) &&
            accessRows.some((row) => {
                if (!row.module_id || typeof row.module_id !== "object") return false;
                const rowSlug = typeof row.module_id.slug === "string" ? row.module_id.slug.trim() : "";
                const rowPath = normalizePath(row.module_id.base_path);
                if (rowSlug === MODULE_SLUG) return true;
                if (!rowPath) return false;
                return (
                    rowPath === targetPath ||
                    targetPath.startsWith(`${rowPath}/`) ||
                    rowPath.startsWith(`${targetPath}/`)
                );
            }));

    if (!hasAccess) {
        throw new RawMaterialsLandedCostAuthError(
            403,
            "MODULE_ACCESS_DENIED",
            "You do not have access to the Raw Materials Landed Cost module."
        );
    }

    return {
        userId,
        displayName: formatDisplayName(authenticated),
        admin,
        roleLabel: formatRoleLabel(userRecord?.role, admin),
    };
}
