/**
 * Global User-Friendly Error Normalizer & AI Toast Feedback Helper
 * Safe to import from BOTH Next.js API routes and "use client" components
 * (contains zero server-only dependencies).
 *
 * Converts all technical, upstream, AI SDK, network, auth, validation, and runtime
 * errors into plain, user-readable English suitable for end users.
 */

export type UserErrorContext = "ai" | "report" | "filters" | "export" | "detail" | "general";

export type NormalizedErrorCode =
    | "AI_UNAVAILABLE"
    | "AI_RATE_LIMITED"
    | "AI_CONTENT_BLOCKED"
    | "AI_CONTEXT_TOO_LARGE"
    | "AI_CONFIGURATION_ERROR"
    | "SESSION_EXPIRED"
    | "FORBIDDEN"
    | "EXECUTIVE_TIER_REQUIRED"
    | "VALIDATION_ERROR"
    | "NOT_FOUND"
    | "CONFLICT"
    | "REQUEST_TIMEOUT"
    | "SERVICE_UNAVAILABLE"
    | "INVALID_RESPONSE"
    | "UNEXPECTED_ERROR";

export interface NormalizedUserError {
    message: string;
    httpStatus: number;
    code: NormalizedErrorCode;
}

export interface AiToastFeedback {
    level: "success" | "warning";
    message: string;
}

interface NestedErrorPayload {
    error?:
        | string
        | {
              code?: number | string;
              message?: string;
              status?: string;
          };
    code?: number | string;
    message?: string;
    status?: string | number;
    name?: string;
}

interface ExtractedErrorDetails {
    text: string;
    httpStatus: number | null;
    statusToken: string;
    errorName: string;
    explicitCode: string;
}

function parseHttpCode(val: unknown): number | null {
    const n = Number(val);
    return Number.isInteger(n) && n >= 100 && n < 600 ? n : null;
}

function extractErrorDetails(err: unknown): ExtractedErrorDetails {
    let text = "";
    let httpStatus: number | null = null;
    let statusToken = "";
    let errorName = "";
    let explicitCode = "";

    if (typeof err === "string") {
        text = err;
    } else if (err instanceof Error) {
        text = err.message || "";
        errorName = err.name || "";
        const rec = err as unknown as Record<string, unknown>;
        httpStatus = parseHttpCode(rec.status) ?? parseHttpCode(rec.statusCode) ?? parseHttpCode(rec.code);
        if (typeof rec.code === "string") explicitCode = rec.code;
        if (typeof rec.status === "string") statusToken = rec.status;
    } else if (err && typeof err === "object") {
        const obj = err as NestedErrorPayload;
        errorName = typeof obj.name === "string" ? obj.name : "";
        httpStatus = parseHttpCode(obj.status) ?? parseHttpCode(obj.code);
        if (typeof obj.code === "string") explicitCode = obj.code;
        if (typeof obj.status === "string") statusToken = obj.status;

        if (typeof obj.error === "string") {
            text = obj.error;
        } else if (obj.error && typeof obj.error === "object") {
            httpStatus = httpStatus ?? parseHttpCode(obj.error.code);
            if (typeof obj.error.code === "string") explicitCode = explicitCode || obj.error.code;
            if (typeof obj.error.status === "string") statusToken = statusToken || obj.error.status;
            text = String(obj.error.message || obj.message || "");
        } else {
            text = String(obj.message || "");
        }
    }

    // Unwrap serialized JSON error payloads (e.g. Gemini SDK 503 UNAVAILABLE string)
    const trimmed = text.trim();
    const jsonStart = trimmed.indexOf("{");
    const jsonEnd = trimmed.lastIndexOf("}");
    if (jsonStart !== -1 && jsonEnd > jsonStart) {
        const candidate = trimmed.slice(jsonStart, jsonEnd + 1);
        try {
            const parsed = JSON.parse(candidate) as NestedErrorPayload;
            if (parsed && typeof parsed === "object") {
                const nestedErr = typeof parsed.error === "object" && parsed.error !== null ? parsed.error : null;
                httpStatus =
                    parseHttpCode(nestedErr?.code) ??
                    parseHttpCode(parsed.code) ??
                    parseHttpCode(parsed.status) ??
                    httpStatus;
                if (typeof nestedErr?.status === "string") statusToken = nestedErr.status;
                else if (typeof parsed.status === "string") statusToken = parsed.status;
                if (typeof nestedErr?.code === "string") explicitCode = nestedErr.code;
                else if (typeof parsed.code === "string") explicitCode = parsed.code;

                const extractedMsg =
                    nestedErr?.message ??
                    (typeof parsed.error === "string" ? parsed.error : undefined) ??
                    parsed.message;
                if (extractedMsg) {
                    text = String(extractedMsg);
                }
            }
        } catch {
            // Keep raw text for pattern detection below
        }
    }

    return { text, httpStatus, statusToken, errorName, explicitCode };
}

function isTechnicalText(text: string): boolean {
    const trimmed = text.trim();
    if (!trimmed) return true;
    return (
        trimmed.startsWith("{") ||
        trimmed.includes('{"error"') ||
        /\bhttp\s*\d{3}\b/i.test(trimmed) ||
        /\bat\s+\S+\s*\(.+:\d+:\d+\)/i.test(trimmed) ||
        /\b(directus|prisma|mysql|postgres|sql|econnrefused|econnreset|etimedout|enotfound|fetch failed|unavailable|resource_exhausted|deadline_exceeded|internal server error|bad gateway|service unavailable|typeerror|syntaxerror|referenceerror|unexpected token|json)\b/i.test(
            trimmed
        )
    );
}

function getContextFallbackMessage(context: UserErrorContext): string {
    switch (context) {
        case "ai":
            return "We couldn't generate an AI response right now. Please try again in a moment.";
        case "filters":
            return "We couldn't load the filter options right now. Please refresh or try again shortly.";
        case "export":
            return "We couldn't generate the export file right now. Please try again in a moment.";
        case "detail":
            return "We couldn't load the record details right now. Please close and try again.";
        case "report":
            return "We couldn't load the report right now. Please try again shortly.";
        default:
            return "Something went wrong while completing your request. Please try again shortly.";
    }
}

function getContextConnectivityMessage(context: UserErrorContext): string {
    switch (context) {
        case "ai":
            return "We couldn't reach the AI assistant right now. Please check your connection and try again.";
        case "filters":
            return "We couldn't connect to load the filter options. Please try again shortly.";
        case "export":
            return "We couldn't connect to generate the export file. Please try again shortly.";
        case "detail":
            return "We couldn't connect to load the record details. Please try again shortly.";
        default:
            return "We couldn't connect to the server right now. Please try again shortly.";
    }
}

/**
 * Maps any error (AI SDK, HTTP, DB/Directus, validation, auth, timeout, network, parse, unknown)
 * into a clean, user-readable message with an appropriate HTTP status and error code.
 */
export function normalizeUserError(
    err: unknown,
    context: UserErrorContext = "general"
): NormalizedUserError {
    const { text, httpStatus, statusToken, errorName, explicitCode } = extractErrorDetails(err);
    const haystack = `${text} ${statusToken} ${errorName} ${explicitCode}`.toLowerCase();

    // 1. Explicit Executive Tier Guard
    if (
        explicitCode === "EXECUTIVE_TIER_REQUIRED" ||
        haystack.includes("executive_tier_required") ||
        haystack.includes("exclusive to executive tier")
    ) {
        return {
            message:
                "The interactive AI assistant requires the Executive AI plan. Please contact your system administrator to upgrade this report.",
            httpStatus: 403,
            code: "EXECUTIVE_TIER_REQUIRED"
        };
    }

    // 2. Authentication / Session Expired (401)
    if (
        httpStatus === 401 ||
        haystack.includes("jwt expired") ||
        haystack.includes("token expired") ||
        haystack.includes("session expired") ||
        haystack.includes("unauthorized") ||
        haystack.includes("unauthenticated")
    ) {
        return {
            message: "Your session has expired. Please sign in again to continue.",
            httpStatus: 401,
            code: "SESSION_EXPIRED"
        };
    }

    // 3. AI-specific errors (overload, rate limit, safety, context size, config)
    if (
        context === "ai" ||
        haystack.includes("gemini") ||
        haystack.includes("resource_exhausted") ||
        haystack.includes("high demand") ||
        haystack.includes("api_key_invalid")
    ) {
        if (
            httpStatus === 503 ||
            haystack.includes("503") ||
            haystack.includes("unavailable") ||
            haystack.includes("high demand") ||
            haystack.includes("overloaded") ||
            haystack.includes("temporarily unavailable")
        ) {
            return {
                message:
                    "The AI assistant is temporarily busy due to high demand. Please try again in a moment.",
                httpStatus: 503,
                code: "AI_UNAVAILABLE"
            };
        }

        if (
            httpStatus === 429 ||
            haystack.includes("429") ||
            haystack.includes("resource_exhausted") ||
            haystack.includes("rate limit") ||
            haystack.includes("too many requests") ||
            haystack.includes("quota")
        ) {
            return {
                message:
                    "The AI assistant has temporarily reached its usage limit. Please wait a moment and try again.",
                httpStatus: 429,
                code: "AI_RATE_LIMITED"
            };
        }

        if (
            haystack.includes("safety") ||
            haystack.includes("recitation") ||
            haystack.includes("content blocked") ||
            haystack.includes("blocked by safety")
        ) {
            return {
                message:
                    "The AI assistant couldn't answer that request. Please rephrase your question and try again.",
                httpStatus: 422,
                code: "AI_CONTENT_BLOCKED"
            };
        }

        if (
            httpStatus === 413 ||
            haystack.includes("context length") ||
            haystack.includes("max_tokens") ||
            haystack.includes("token limit") ||
            haystack.includes("too many tokens") ||
            haystack.includes("request payload size exceeds")
        ) {
            return {
                message:
                    "This report has too much data for a single AI request. Please narrow your date range or filters and try again.",
                httpStatus: 413,
                code: "AI_CONTEXT_TOO_LARGE"
            };
        }

        if (
            haystack.includes("api_key_invalid") ||
            haystack.includes("api key") ||
            haystack.includes("model not found") ||
            haystack.includes("models/")
        ) {
            return {
                message:
                    "The AI service is temporarily unavailable due to a configuration issue. Please contact your system administrator.",
                httpStatus: 503,
                code: "AI_CONFIGURATION_ERROR"
            };
        }
    }

    // 4. Permission / Access Denied (403)
    if (
        httpStatus === 403 ||
        haystack.includes("forbidden") ||
        haystack.includes("permission_denied") ||
        haystack.includes("access denied") ||
        haystack.includes("not authorized")
    ) {
        return {
            message: "You do not have permission to access this report or feature.",
            httpStatus: 403,
            code: "FORBIDDEN"
        };
    }

    // 5. Validation / Bad Input (400)
    if (
        haystack.includes("start date must be on or before end date") ||
        haystack.includes("from date must be on or before to date")
    ) {
        return {
            message: "From Date must be on or before To Date.",
            httpStatus: 400,
            code: "VALIDATION_ERROR"
        };
    }

    if (
        httpStatus === 400 ||
        errorName === "ZodError" ||
        haystack.includes("validation_failed") ||
        haystack.includes("validation_error") ||
        haystack.includes("invalid_argument")
    ) {
        const safeUserMsg = text.trim() && !isTechnicalText(text) ? text.trim() : null;
        return {
            message:
                safeUserMsg ||
                "Some of the selected inputs or filters are invalid. Please review them and try again.",
            httpStatus: 400,
            code: "VALIDATION_ERROR"
        };
    }

    // 6. Not Found (404)
    if (
        httpStatus === 404 ||
        haystack.includes("db_not_found") ||
        haystack.includes("not_found") ||
        haystack.includes("not found")
    ) {
        return {
            message: "The requested record could not be found.",
            httpStatus: 404,
            code: "NOT_FOUND"
        };
    }

    // 7. Conflict / Duplicate (409)
    if (
        httpStatus === 409 ||
        haystack.includes("already_exists") ||
        haystack.includes("conflict") ||
        haystack.includes("duplicate entry")
    ) {
        return {
            message: "This record was recently updated or already exists. Please refresh and try again.",
            httpStatus: 409,
            code: "CONFLICT"
        };
    }

    // 8. Rate Limit (generic 429)
    if (
        httpStatus === 429 ||
        haystack.includes("429") ||
        haystack.includes("too many requests") ||
        haystack.includes("rate limit")
    ) {
        return {
            message: "Too many requests were sent in a short time. Please wait a moment and try again.",
            httpStatus: 429,
            code: "AI_RATE_LIMITED"
        };
    }

    // 9. Timeout / Deadline Exceeded (408 / 504)
    if (
        httpStatus === 408 ||
        httpStatus === 504 ||
        errorName === "TimeoutError" ||
        haystack.includes("deadline_exceeded") ||
        haystack.includes("etimedout") ||
        haystack.includes("timed out") ||
        haystack.includes("timeout")
    ) {
        return {
            message:
                "The request took too long to finish. Try narrowing your date range or filters and try again.",
            httpStatus: 504,
            code: "REQUEST_TIMEOUT"
        };
    }

    // 10. Malformed / Incomplete Response (SyntaxError / JSON parse)
    if (
        errorName === "SyntaxError" ||
        haystack.includes("unexpected token") ||
        haystack.includes("unexpected end of json") ||
        haystack.includes("json.parse")
    ) {
        return {
            message: "We received an incomplete response from the server. Please try again.",
            httpStatus: 502,
            code: "INVALID_RESPONSE"
        };
    }

    // 11. Network / Connectivity / Upstream Service Outage (502 / 503)
    if (
        httpStatus === 502 ||
        httpStatus === 503 ||
        haystack.includes("econnrefused") ||
        haystack.includes("econnreset") ||
        haystack.includes("enotfound") ||
        haystack.includes("fetch failed") ||
        haystack.includes("network") ||
        haystack.includes("directus") ||
        haystack.includes("bad gateway") ||
        haystack.includes("service unavailable")
    ) {
        return {
            message: getContextConnectivityMessage(context),
            httpStatus: 503,
            code: "SERVICE_UNAVAILABLE"
        };
    }

    // 12. Catch-all fallback — never leak raw JSON, HTTP codes, stack traces, or dev jargon
    return {
        message: getContextFallbackMessage(context),
        httpStatus: httpStatus && httpStatus >= 400 && httpStatus < 600 ? httpStatus : 500,
        code: "UNEXPECTED_ERROR"
    };
}

/**
 * Client-side safety net ensuring any error message shown in UI banners or Sonner toasts
 * is plain, user-readable English with no raw JSON, HTTP status codes, or developer terms.
 */
export function sanitizeUserErrorMessage(
    raw: unknown,
    context: UserErrorContext = "general"
): string {
    const rawStr = raw instanceof Error ? raw.message : typeof raw === "string" ? raw : "";
    const trimmed = rawStr.trim();

    if (!trimmed || isTechnicalText(trimmed)) {
        return normalizeUserError(raw, context).message;
    }

    return trimmed;
}

/**
 * Resolves the appropriate toast notification for AI analysis responses so UI modules
 * never display a green success toast when the live AI failed over to a rule-based summary.
 */
export function resolveAiToastFeedback(
    meta?: { isFallback?: boolean } | null,
    successMessage: string = "AI insights generated."
): AiToastFeedback {
    if (meta?.isFallback) {
        return {
            level: "warning",
            message:
                "The AI assistant is temporarily busy. Showing a standard summary from your current report data instead."
        };
    }
    return {
        level: "success",
        message: successMessage
    };
}
