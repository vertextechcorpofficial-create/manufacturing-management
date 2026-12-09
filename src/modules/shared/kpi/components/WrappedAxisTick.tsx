"use client";

/**
 * Shared x-axis tick for KPI charts.
 *
 * Automatically chooses between clean wrapped lines and staggered multi-row labels
 * based on both tick count and actual horizontal slot width (so long hyphenated IDs
 * like JO-BUF-475568 or MM-PLANNING-... never overlap even in half-width cards).
 *
 * Pass `height={getAxisHeight(data.length)}` to `<XAxis />`.
 */

import React from "react";

const TICK_WRAP_CHARS = 16;
const TICK_MAX_LINES = 3;

const DENSE_TICK_COUNT = 12;
const CHAR_PX = 5.6;
const LABEL_GAP_PX = 8;
const MAX_STAGGER_ROWS = 3;
const ROW_HEIGHT = 13;

export function getAxisHeight(tickCount: number): number {
    return tickCount > 6 ? 12 + MAX_STAGGER_ROWS * ROW_HEIGHT + 4 : 46;
}

function splitTokens(text: string): string[] {
    // Split on whitespace, or keep trailing delimiter (-, _, /) attached when breaking long codes
    const raw = text.trim();
    if (!raw) return [""];
    const parts = raw.split(/\s+/);
    const tokens: string[] = [];
    for (const part of parts) {
        if (part.length <= TICK_WRAP_CHARS) {
            tokens.push(part);
        } else {
            const sub = part.split(/(?<=[-_/])/);
            for (const s of sub) {
                if (s) tokens.push(s);
            }
        }
    }
    return tokens;
}

function wrapLabel(text: string, maxCharsPerLine: number): string[] {
    const limit = Math.max(8, maxCharsPerLine);
    const lines: string[] = [];
    let current = "";

    for (const token of splitTokens(text)) {
        const needsSpace = current !== "" && !/[-_/]$/.test(current);
        const next = current ? (needsSpace ? `${current} ${token}` : `${current}${token}`) : token;
        if (next.length <= limit || !current) {
            current = next;
        } else {
            lines.push(current);
            current = token;
        }
    }
    if (current) lines.push(current);

    const clamped = lines.slice(0, TICK_MAX_LINES);
    if (lines.length > TICK_MAX_LINES) {
        const last = clamped[TICK_MAX_LINES - 1];
        clamped[TICK_MAX_LINES - 1] =
            last.length >= limit ? `${last.slice(0, limit - 1)}…` : `${last}…`;
    }
    return clamped.map((l) => (l.length > limit + 1 ? `${l.slice(0, limit - 1)}…` : l));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function WrappedAxisTick({ x = 0, y = 0, payload, index = 0, visibleTicksCount = 0, width = 0 }: any) {
    const full = String(payload?.value ?? "");
    const slotPx = width > 0 && visibleTicksCount > 0 ? width / visibleTicksCount : 0;
    const singleLinePx = full.length * CHAR_PX + LABEL_GAP_PX;

    // Switch to stagger mode when tick count is dense OR when narrow slots cannot fit wrapped labels cleanly
    const needsStagger =
        visibleTicksCount > DENSE_TICK_COUNT ||
        (slotPx > 0 && visibleTicksCount >= 6 && slotPx < 76 && singleLinePx > slotPx);

    if (!needsStagger) {
        const maxChars =
            slotPx > 0
                ? Math.min(TICK_WRAP_CHARS, Math.max(8, Math.floor((slotPx - LABEL_GAP_PX) / CHAR_PX)))
                : TICK_WRAP_CHARS;
        const lines = wrapLabel(full, maxChars);

        return (
            <g transform={`translate(${x},${y})`}>
                <text
                    textAnchor="middle"
                    fill="currentColor"
                    fontSize={10}
                    className="text-muted-foreground fill-muted-foreground"
                >
                    <title>{full}</title>
                    {lines.map((line, i) => (
                        <tspan key={i} x={0} dy={i === 0 ? 11 : 12}>
                            {line}
                        </tspan>
                    ))}
                </text>
            </g>
        );
    }

    const rows =
        slotPx > 0
            ? Math.min(MAX_STAGGER_ROWS, Math.max(2, Math.ceil(singleLinePx / slotPx)))
            : 2;
    const row = index % rows;
    const availableRowPx = slotPx > 0 ? slotPx * rows - LABEL_GAP_PX : TICK_WRAP_CHARS * CHAR_PX;
    const maxCharsForRow = Math.min(
        TICK_WRAP_CHARS + 2,
        Math.max(7, Math.floor(availableRowPx / CHAR_PX))
    );
    const shown =
        full.length > maxCharsForRow ? `${full.slice(0, maxCharsForRow - 1)}…` : full;

    return (
        <g transform={`translate(${x},${y})`}>
            <text
                x={0}
                y={11 + row * ROW_HEIGHT}
                textAnchor="middle"
                fill="currentColor"
                fontSize={10}
                className="text-muted-foreground fill-muted-foreground"
            >
                <title>{full}</title>
                {shown}
            </text>
        </g>
    );
}

export const WrappedTick = WrappedAxisTick;
export default WrappedAxisTick;
