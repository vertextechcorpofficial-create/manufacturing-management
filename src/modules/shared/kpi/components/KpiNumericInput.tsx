"use client";

import React, { useState } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface KpiNumericInputProps {
    value: number | null;
    onChange: (value: number | null) => void;
    placeholder?: string;
    disabled?: boolean;
    allowEmpty?: boolean;
    min?: number;
    max?: number;
    step?: string;
    className?: string;
    id?: string;
}

function formatNumericValue(value: number | null): string {
    return value !== null && Number.isFinite(value) ? String(value) : "";
}

/**
 * Numeric input obeying UX rules:
 * - Auto-selects text on focus/click so typing replaces the value immediately.
 * - Allows empty string while typing/backspacing without snapping on every keystroke.
 * - Normalizes cleanly on blur (or leaves null when allowEmpty is true).
 */
export function KpiNumericInput({
    value,
    onChange,
    placeholder = "Enter value",
    disabled = false,
    allowEmpty = true,
    min,
    max,
    step = "any",
    className,
    id,
}: KpiNumericInputProps) {
    const [isFocused, setIsFocused] = useState(false);
    const [draft, setDraft] = useState<string>(() => formatNumericValue(value));

    const displayValue = isFocused ? draft : formatNumericValue(value);

    const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
        setIsFocused(true);
        setDraft(formatNumericValue(value));
        e.currentTarget.select();
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const raw = e.target.value;
        setDraft(raw);
        if (raw.trim() === "") {
            onChange(null);
            return;
        }
        const parsed = Number(raw);
        if (Number.isFinite(parsed)) {
            onChange(parsed);
        }
    };

    const handleBlur = () => {
        setIsFocused(false);
        if (draft.trim() === "") {
            if (!allowEmpty) {
                const fallback = min !== undefined ? min : 0;
                setDraft(String(fallback));
                onChange(fallback);
            } else {
                setDraft("");
                onChange(null);
            }
            return;
        }

        const parsed = Number(draft);
        if (!Number.isFinite(parsed)) {
            if (!allowEmpty) {
                const fallback = min !== undefined ? min : 0;
                setDraft(String(fallback));
                onChange(fallback);
            } else {
                setDraft("");
                onChange(null);
            }
            return;
        }

        let clamped = parsed;
        if (min !== undefined && clamped < min) clamped = min;
        if (max !== undefined && clamped > max) clamped = max;
        setDraft(String(clamped));
        onChange(clamped);
    };

    return (
        <Input
            id={id}
            type="number"
            step={step}
            min={min}
            max={max}
            disabled={disabled}
            value={displayValue}
            placeholder={placeholder}
            onChange={handleChange}
            onBlur={handleBlur}
            onFocus={handleFocus}
            onClick={(e) => e.currentTarget.select()}
            className={cn("h-9 text-xs tabular-nums", className)}
        />
    );
}
