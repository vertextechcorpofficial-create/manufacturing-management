/**
 * Global Server-Side AI Response & Chat Runner
 * Provides standardized JSON responses, user-readable error handling, and
 * conversational Copilot execution that any reporting API route can import directly.
 */

import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { redactPiiFromString } from "./guardrails";
import { recordAiTelemetry } from "./telemetry";
import { normalizeUserError, type UserErrorContext } from "./user-friendly-errors";

const PRIMARY_CHAT_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const FALLBACK_CHAT_MODEL = process.env.GEMINI_FALLBACK_MODEL || "gemini-2.5-flash-lite";

export interface GlobalAiChatMessageInput {
    role: "user" | "assistant";
    content: string;
}

export interface GlobalAiChatMessage {
    id: string;
    role: "assistant";
    content: string;
    timestamp: string;
    modelUsed: string;
}

export interface GlobalAiChatTierInfo {
    tierLevel: number;
    tierName?: string;
    tierSlug?: string;
}

export interface GlobalAiChatOptions {
    /** Calling report module identifier for telemetry and server logs */
    moduleName: string;
    /** Grounded system instruction for the report domain */
    systemInstruction: string;
    /** Conversation history ending with the latest user message */
    messages: GlobalAiChatMessageInput[];
    /** Optional resolved AI tier; enforces Executive Tier (level >= minTierLevel) when provided */
    tierInfo?: GlobalAiChatTierInfo;
    /** Minimum tier level required for interactive chat (defaults to 3) */
    minTierLevel?: number;
    /** Optional fallback prompt if messages array is empty */
    defaultQuestion?: string;
    /** Optional extra formatting/answering instructions appended to the prompt */
    promptInstructions?: string;
    /** Optional offline deterministic answer generator used ONLY when GEMINI_API_KEY is unset */
    offlineFallback?: (sanitizedQuestion: string) => string;
    /** Optional model override (defaults to GEMINI_MODEL env var) */
    model?: string;
    /** Sampling temperature (defaults to 0.2) */
    temperature?: number;
    /** Max output tokens (defaults to 800) */
    maxOutputTokens?: number;
    /** Number of prior conversation turns to include (defaults to 4) */
    historyWindow?: number;
    /** Optional server-side debug trace callback */
    onDebugTrace?: (engineName: string, responseText: string, sanitizedQuestion: string) => void;
}

export interface GlobalAiErrorResponseOptions {
    moduleName?: string;
    context?: UserErrorContext;
}

/**
 * Standardized JSON success response for AI and reporting endpoints.
 */
export function aiJsonSuccess<T>(payload: T, init?: ResponseInit): NextResponse {
    return NextResponse.json(payload, init);
}

/**
 * Standardized JSON error response that logs the full technical error server-side
 * and returns ONLY a plain, user-readable message + appropriate HTTP status to clients.
 */
export function aiJsonError(
    error: unknown,
    options: GlobalAiErrorResponseOptions = {}
): NextResponse {
    const { moduleName = "ai-report", context = "ai" } = options;
    console.error(`[${moduleName}] Error (${context}):`, error);
    const normalized = normalizeUserError(error, context);
    return NextResponse.json(
        {
            error: normalized.message,
            code: normalized.code
        },
        { status: normalized.httpStatus }
    );
}

/**
 * Executes a conversational AI Copilot request with:
 * - Optional Executive Tier enforcement
 * - PII redaction on user prompt and recent chat history
 * - Primary model + single fallback model retry on transient 503/unavailable spikes
 * - Telemetry recording
 * - Standardized payload containing both `message` and `reply` for all report UIs
 * - Plain, user-readable error response if remote models are unavailable
 */
export async function runGlobalAiChat(options: GlobalAiChatOptions): Promise<NextResponse> {
    const startTime = Date.now();
    const {
        moduleName,
        systemInstruction,
        messages,
        tierInfo,
        minTierLevel = 3,
        defaultQuestion = "Summarize this report.",
        promptInstructions = "Provide an articulate, executive-level response answering the inquiry using the provided report context.\nKeep response strictly to 1-3 concise paragraphs or bullet points.\nHighlight key numbers in bold.\nDo not use LaTeX equations or LaTeX symbols.",
        offlineFallback,
        model = PRIMARY_CHAT_MODEL,
        temperature = 0.2,
        maxOutputTokens = 800,
        historyWindow = 4,
        onDebugTrace
    } = options;

    try {
        if (tierInfo && tierInfo.tierLevel < minTierLevel) {
            return NextResponse.json(
                {
                    error: "The interactive AI assistant requires the Executive AI plan. Please contact your system administrator to upgrade this report.",
                    code: "EXECUTIVE_TIER_REQUIRED"
                },
                { status: 403 }
            );
        }

        const safeMessages = Array.isArray(messages) ? messages : [];
        const rawQuestion = safeMessages[safeMessages.length - 1]?.content || defaultQuestion;
        const sanitizedQuestion = redactPiiFromString(rawQuestion);
        const tierLabel = tierInfo?.tierSlug || tierInfo?.tierName || "executive";

        const apiKey = process.env.GEMINI_API_KEY;
        if (!apiKey) {
            if (!offlineFallback) {
                return aiJsonError(new Error("API_KEY_INVALID"), { moduleName, context: "ai" });
            }

            const fallbackText = offlineFallback(sanitizedQuestion);
            const engineLabel = tierInfo?.tierName
                ? `${tierInfo.tierName} Deterministic Engine`
                : "Deterministic Engine";

            onDebugTrace?.("DETERMINISTIC_FALLBACK", fallbackText, sanitizedQuestion);
            recordAiTelemetry({
                moduleName,
                tier: tierLabel,
                model: engineLabel,
                isFallback: true,
                durationMs: Date.now() - startTime,
                success: true
            });

            const responseMessage: GlobalAiChatMessage = {
                id: `chat-${Date.now()}`,
                role: "assistant",
                content: fallbackText,
                timestamp: new Date().toISOString(),
                modelUsed: engineLabel
            };

            return aiJsonSuccess({
                message: responseMessage,
                reply: fallbackText,
                modelUsed: engineLabel,
                isFallback: true
            });
        }

        const recentHistory = safeMessages
            .slice(-(historyWindow + 1), -1)
            .map(
                (m) =>
                    `${m.role === "user" ? "Executive" : "Assistant"}: ${redactPiiFromString(m.content)}`
            )
            .join("\n");

        const chatPrompt = [
            `Executive Inquiry: "${sanitizedQuestion}"`,
            recentHistory ? `\nRecent Conversation History:\n${recentHistory}` : "",
            `\nInstructions:\n${promptInstructions}`
        ]
            .filter(Boolean)
            .join("\n")
            .trim();

        const ai = new GoogleGenAI({ apiKey });
        const cleanSystemInstruction = redactPiiFromString(systemInstruction);

        let replyText = "";
        let usedModel = model;
        let isFallback = false;

        try {
            const result = await ai.models.generateContent({
                model,
                contents: chatPrompt,
                config: {
                    systemInstruction: cleanSystemInstruction,
                    temperature,
                    maxOutputTokens
                }
            });
            replyText = result.text?.trim() || "";
        } catch (primaryErr: unknown) {
            const normalizedPrimary = normalizeUserError(primaryErr, "ai");
            const canRetryFallback =
                FALLBACK_CHAT_MODEL &&
                FALLBACK_CHAT_MODEL !== model &&
                (normalizedPrimary.code === "AI_UNAVAILABLE" ||
                    normalizedPrimary.code === "AI_RATE_LIMITED");

            if (!canRetryFallback) {
                throw primaryErr;
            }

            console.warn(
                `[${moduleName}] Primary chat model ${model} unavailable; retrying with ${FALLBACK_CHAT_MODEL}.`
            );
            await new Promise((resolve) => setTimeout(resolve, 600));

            usedModel = FALLBACK_CHAT_MODEL;
            isFallback = true;
            const fallbackResult = await ai.models.generateContent({
                model: FALLBACK_CHAT_MODEL,
                contents: chatPrompt,
                config: {
                    systemInstruction: cleanSystemInstruction,
                    temperature,
                    maxOutputTokens
                }
            });
            replyText = fallbackResult.text?.trim() || "";
        }

        if (!replyText) {
            throw new Error("Empty response returned by AI model.");
        }

        onDebugTrace?.(usedModel, replyText, sanitizedQuestion);
        recordAiTelemetry({
            moduleName,
            tier: tierLabel,
            model: usedModel,
            isFallback,
            durationMs: Date.now() - startTime,
            success: true
        });

        const responseMessage: GlobalAiChatMessage = {
            id: `chat-${Date.now()}`,
            role: "assistant",
            content: replyText,
            timestamp: new Date().toISOString(),
            modelUsed: usedModel
        };

        return aiJsonSuccess({
            message: responseMessage,
            reply: replyText,
            modelUsed: usedModel,
            isFallback
        });
    } catch (err: unknown) {
        recordAiTelemetry({
            moduleName,
            tier: tierInfo?.tierSlug || "executive",
            model,
            isFallback: false,
            durationMs: Date.now() - startTime,
            success: false,
            error: err instanceof Error ? err.message : String(err)
        });
        return aiJsonError(err, { moduleName, context: "ai" });
    }
}
