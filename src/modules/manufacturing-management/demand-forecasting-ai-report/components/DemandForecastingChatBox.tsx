"use client";

import React, { useState, useRef, useEffect } from "react";
import { Send, Bot, AlertCircle, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { sanitizeUserErrorMessage } from "@/lib/ai/user-friendly-errors";
import { nowUtcSql } from "@/lib/datetime";
import { useTimeZone } from "@/providers/TimeZoneProvider";
import type { DemandForecastReportPayload, ChatMessage, ScenarioAssumptions } from "../types";

interface Props {
    payload: DemandForecastReportPayload;
    assumptions: ScenarioAssumptions;
}

const renderFormattedText = (rawText: string) => {
    const lines = rawText.split("\n");
    return lines.map((line, lineIdx) => {
        const trimmed = line.trim();
        if (!trimmed) {
            return <div key={`empty-${lineIdx}`} className="h-2" />;
        }

        // Bullet point detection
        const isBullet =
            trimmed.startsWith("• ") || trimmed.startsWith("- ") || trimmed.startsWith("* ");
        const cleanLine = isBullet ? trimmed.replace(/^[•\-\*]\s*/, "") : line;

        // Process bold syntax (**text**)
        const parts = cleanLine.split(/(\*\*[^*]+\*\*)/g);
        const formattedLine = parts.map((part, partIdx) => {
            if (part.startsWith("**") && part.endsWith("**")) {
                return (
                    <strong key={`part-${partIdx}`} className="font-bold text-foreground">
                        {part.slice(2, -2)}
                    </strong>
                );
            }
            return part;
        });

        if (isBullet) {
            return (
                <div key={`bullet-${lineIdx}`} className="flex items-start gap-2 my-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-violet-500 mt-1.5 shrink-0" />
                    <span className="leading-relaxed">{formattedLine}</span>
                </div>
            );
        }

        return (
            <p key={`p-${lineIdx}`} className="leading-relaxed my-1">
                {formattedLine}
            </p>
        );
    });
};

const QUICK_PROMPTS = [
    "Which SKU has highest stockout risk?",
    "Explain the WAPE and forecast bias",
    "What are the top demand regions?",
    "What production runs are needed?",
    "How many labor hours are required?"
];

export const DemandForecastingChatBox: React.FC<Props> = ({ payload, assumptions }) => {
    const { formatDateTime } = useTimeZone();
    const [messages, setMessages] = useState<ChatMessage[]>([
        {
            id: "initial-greeting",
            role: "assistant",
            content: `Good day. I am your Executive AI Copilot grounded in the demand forecast, accuracy backtest, and inventory planning data for **${payload.meta.branchLabel}** (${payload.meta.forecastHorizonLabel} outlook).\n\nWhat strategic demand or production planning question would you like to explore?`,
            timestamp: nowUtcSql(),
            modelUsed: payload.meta.aiTier?.tierName ? `${payload.meta.aiTier.tierName} Copilot` : "Executive Copilot"
        }
    ]);
    const [input, setInput] = useState("");
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
    const messagesEndRef = useRef<HTMLDivElement>(null);

    const scrollToBottom = () => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    };

    useEffect(() => {
        scrollToBottom();
    }, [messages, isLoading]);

    const handleSend = async (questionText?: string, isRetry: boolean = false) => {
        const textToSend = questionText || input.trim();
        if (!textToSend || isLoading) return;

        let updatedHistory = messages;
        if (!isRetry) {
            const userMsg: ChatMessage = {
                id: `usr-${Date.now()}`,
                role: "user",
                content: textToSend,
                timestamp: nowUtcSql()
            };
            updatedHistory = [...messages, userMsg];
            setMessages(updatedHistory);
            setInput("");
        }

        setIsLoading(true);
        setError(null);
        setLastFailedPrompt(null);

        try {
            const res = await fetch(
                "/api/manufacturing/reports/demand-forecasting-ai-report/copilot/chat",
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        messages: updatedHistory.map((m) => ({ role: m.role, content: m.content })),
                        reportPayload: payload,
                        assumptions
                    })
                }
            );

            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(sanitizeUserErrorMessage(data?.error, "ai"));
            }

            if (data.message) {
                setMessages((prev) => [...prev, data.message]);
            }
        } catch (err: unknown) {
            const msg = sanitizeUserErrorMessage(err, "ai");
            setError(msg);
            setLastFailedPrompt(textToSend);
            toast.error(msg);
        } finally {
            setIsLoading(false);
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void handleSend();
        }
    };

    return (
        <div className="flex flex-col flex-1 h-full min-h-0 bg-background overflow-hidden">
            {/* Quick Prompt Chips */}
            <div className="px-4 py-2.5 border-b border-border/80 bg-muted/20 flex items-center gap-1.5 overflow-x-auto scrollbar-none shrink-0">
                <span className="text-[10px] uppercase font-bold text-muted-foreground whitespace-nowrap">
                    Suggestions:
                </span>
                {QUICK_PROMPTS.map((prompt, idx) => (
                    <button
                        key={idx}
                        type="button"
                        onClick={() => handleSend(prompt)}
                        disabled={isLoading}
                        className="text-[11px] px-2.5 py-1 rounded-full bg-background border border-border/70 hover:border-violet-400 hover:bg-violet-50 dark:hover:bg-violet-950/20 text-muted-foreground hover:text-foreground transition-colors whitespace-nowrap cursor-pointer"
                    >
                        {prompt}
                    </button>
                ))}
            </div>

            {/* Error Banner */}
            {error && (
                <div className="mx-4 mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        <span className="leading-snug">{error}</span>
                    </div>
                    {lastFailedPrompt && (
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isLoading}
                            onClick={() => void handleSend(lastFailedPrompt, true)}
                            className="h-7 px-2.5 text-[11px] gap-1 shrink-0 border-rose-500/30 hover:bg-rose-500/10 cursor-pointer"
                        >
                            <RefreshCw className="h-3 w-3" />
                            Retry
                        </Button>
                    )}
                </div>
            )}

            {/* Message Stream */}
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
                {messages.map((m) => {
                    const isAssistant = m.role === "assistant";
                    return (
                        <div
                            key={m.id}
                            className={`flex gap-2.5 ${isAssistant ? "justify-start" : "justify-end"}`}
                        >
                            {isAssistant && (
                                <div className="h-7 w-7 rounded-xl bg-violet-500/15 text-violet-600 dark:text-violet-400 border border-violet-500/20 flex items-center justify-center shrink-0 shadow-xs mt-0.5">
                                    <Bot className="h-4 w-4" />
                                </div>
                            )}

                            <div
                                className={`rounded-2xl px-4 py-3 max-w-[85%] text-xs leading-relaxed shadow-xs ${
                                    isAssistant
                                        ? "bg-card text-foreground border border-border/70"
                                        : "bg-violet-600 text-white"
                                }`}
                            >
                                
                                <div className="space-y-0.5">{renderFormattedText(m.content)}</div>
                                <div
                                    className={`text-[9px] mt-1.5 text-right ${
                                        isAssistant ? "text-muted-foreground" : "text-violet-200"
                                    }`}
                                >
                                    {formatDateTime(m.timestamp)}
                                </div>
                            </div>
                        </div>
                    );
                })}

                {isLoading && (
                    <div className="flex gap-2.5 justify-start">
                        <div className="h-7 w-7 rounded-xl bg-violet-500/15 text-violet-600 dark:text-violet-400 border border-violet-500/20 flex items-center justify-center shrink-0 shadow-xs mt-0.5">
                            <Bot className="h-4 w-4" />
                        </div>
                        <div className="rounded-2xl px-4 py-3 bg-card text-foreground border border-border/70 text-xs flex items-center gap-2 shadow-xs text-muted-foreground">
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-600 dark:text-violet-400" />
                            <span>Thinking and consulting report context...</span>
                        </div>
                    </div>
                )}
                <div ref={messagesEndRef} />
            </div>

            {/* Input Bar */}
            <div className="p-3 border-t border-border/80 bg-background flex items-center gap-2 shrink-0">
                <Input
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={handleKeyDown}
                    disabled={isLoading}
                    placeholder="Ask about demand trends, stockout risks, WAPE accuracy, labor..."
                    className="text-xs h-9 rounded-xl flex-1 bg-muted/30 focus-visible:ring-violet-500"
                />
                <Button
                    type="button"
                    onClick={() => handleSend()}
                    disabled={!input.trim() || isLoading}
                    size="sm"
                    className="h-9 px-3 rounded-xl bg-violet-600 hover:bg-violet-700 text-white gap-1.5 text-xs shrink-0"
                >
                    <Send className="h-3.5 w-3.5" />
                    <span>Send</span>
                </Button>
            </div>
        </div>
    );
};
