"use client";

import React from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface NumericQuantityInputProps {
    id?: string;
    value: string;
    onChange: (nextValue: string) => void;
    min?: number;
    max?: number;
    step?: string;
    placeholder?: string;
    disabled?: boolean;
    readOnly?: boolean;
    validationState?: "error" | "warning" | null;
    className?: string;
    ariaLabel?: string;
    allowEmptyOnBlur?: boolean;
}

/**
 * Shop-floor numeric input complying with manufacturing_guide.md:
 * - Auto-selects text or clears initial "0" on focus/click so typing replaces immediately.
 * - Allows empty string while typing/backspacing without snapping back per keystroke.
 * - On blur, clamps invalid/empty input safely to `min` (unless allowEmptyOnBlur is set).
 * - Displays red or amber validation borders.
 */
export function NumericQuantityInput({
    id,
    value,
    onChange,
    min = 0,
    max,
    step = "any",
    placeholder = "0",
    disabled = false,
    readOnly = false,
    validationState = null,
    className,
    ariaLabel,
    allowEmptyOnBlur = false,
}: NumericQuantityInputProps) {
    const borderClass =
        validationState === "error"
            ? "border-destructive ring-2 ring-destructive/20 focus-visible:ring-destructive"
            : validationState === "warning"
                ? "border-amber-500 ring-2 ring-amber-500/20 focus-visible:ring-amber-500"
                : "";

    const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
        if (disabled || readOnly) return;
        if (value.trim() === "0") {
            onChange("");
        } else {
            e.currentTarget.select();
        }
    };

    const handleClick = (e: React.MouseEvent<HTMLInputElement>) => {
        if (disabled || readOnly) return;
        if (value.trim() === "0") {
            onChange("");
        } else {
            e.currentTarget.select();
        }
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const raw = e.target.value;
        // Allow temporarily empty string or partial decimal while typing
        if (raw === "" || /^\d*\.?\d*$/.test(raw)) {
            onChange(raw);
        }
    };

    const handleBlur = () => {
        if (disabled || readOnly) return;
        const trimmed = value.trim();
        if (trimmed === "") {
            if (!allowEmptyOnBlur) {
                onChange(String(min));
            }
            return;
        }
        const parsed = Number(trimmed);
        if (!Number.isFinite(parsed) || parsed < min) {
            onChange(String(min));
            return;
        }
        if (max !== undefined && parsed > max) {
            // Keep value so validation border + Sonner error stay visible if caller checks max
            return;
        }
        onChange(String(parsed));
    };

    return (
        <Input
            id={id}
            type="text"
            inputMode="decimal"
            step={step}
            value={value}
            placeholder={placeholder}
            disabled={disabled}
            readOnly={readOnly}
            aria-label={ariaLabel}
            aria-invalid={validationState === "error"}
            onFocus={handleFocus}
            onClick={handleClick}
            onChange={handleChange}
            onBlur={handleBlur}
            className={cn(
                "min-h-11 text-right font-mono text-sm tabular-nums focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
                borderClass,
                className
            )}
        />
    );
}
