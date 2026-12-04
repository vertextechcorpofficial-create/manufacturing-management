"use client";

import React, { useId, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Check, ChevronDown, Loader2, Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from "@/components/ui/command";
import type { ProductionLineRecord } from "../types";

interface FilterComboboxProps {
    mode: "filter";
    productionLines: ProductionLineRecord[];
    value: "ALL" | number;
    onChange: (value: "ALL" | number) => void;
    disabled?: boolean;
    className?: string;
}

interface SelectComboboxProps {
    mode: "select";
    productionLines: ProductionLineRecord[];
    value: number | null;
    onChange: (value: number | null) => void;
    onCreateLine: (lineName: string) => Promise<ProductionLineRecord | null>;
    disabled?: boolean;
    className?: string;
    placeholder?: string;
}

export type ProductionLineComboboxProps = FilterComboboxProps | SelectComboboxProps;

export function ProductionLineCombobox(props: ProductionLineComboboxProps) {
    const { mode, productionLines, disabled = false, className } = props;
    const listboxId = useId();
    const [open, setOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState("");
    const [creating, setCreating] = useState(false);

    const trimmedQuery = searchQuery.trim();

    const filteredLines = useMemo(() => {
        if (!trimmedQuery) return productionLines;
        const lower = trimmedQuery.toLowerCase();
        return productionLines.filter((line) =>
            line.line_name.toLowerCase().includes(lower)
        );
    }, [productionLines, trimmedQuery]);

    const hasExactMatch = useMemo(() => {
        if (!trimmedQuery) return false;
        const lower = trimmedQuery.toLowerCase();
        return productionLines.some(
            (line) => line.line_name.trim().toLowerCase() === lower
        );
    }, [productionLines, trimmedQuery]);

    const selectedLine = useMemo(() => {
        if (mode === "filter") {
            if (props.value === "ALL") return null;
            return (
                productionLines.find(
                    (line) => Number(line.production_line_id) === Number(props.value)
                ) ?? null
            );
        }
        if (props.value == null) return null;
        return (
            productionLines.find(
                (line) => Number(line.production_line_id) === Number(props.value)
            ) ?? null
        );
    }, [mode, productionLines, props.value]);

    const handleOpenChange = (nextOpen: boolean) => {
        setOpen(nextOpen);
        if (!nextOpen) {
            setSearchQuery("");
        }
    };

    const handleCreate = async () => {
        if (mode !== "select" || !trimmedQuery || creating || hasExactMatch) return;
        setCreating(true);
        try {
            const created = await props.onCreateLine(trimmedQuery);
            if (created) {
                props.onChange(created.production_line_id);
                setSearchQuery("");
                setOpen(false);
            }
        } finally {
            setCreating(false);
        }
    };

    const triggerLabel =
        mode === "filter"
            ? props.value === "ALL"
                ? "All Production Lines"
                : selectedLine?.line_name || "-"
            : selectedLine?.line_name || props.placeholder || "Select or add production line...";

    const isPlaceholder = mode === "select" && !selectedLine;

    return (
        <Popover open={open} onOpenChange={handleOpenChange}>
            <div className={cn("relative w-full", className)}>
                <PopoverTrigger asChild>
                    <button
                        type="button"
                        role="combobox"
                        aria-expanded={open}
                        aria-controls={listboxId}
                        disabled={disabled}
                        className={cn(
                            "w-full flex items-center justify-between rounded-lg border border-border bg-background text-left transition-colors focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50 disabled:cursor-not-allowed",
                            mode === "filter"
                                ? "h-9 px-3 text-xs font-normal text-foreground"
                                : "min-h-[38px] px-3 py-2 text-sm text-foreground",
                            mode === "select" && selectedLine && "pr-14"
                        )}
                    >
                        <span
                            className={cn(
                                "truncate",
                                isPlaceholder && "text-muted-foreground"
                            )}
                        >
                            {triggerLabel}
                        </span>
                        <ChevronDown className="h-3.5 w-3.5 opacity-50 shrink-0 ml-2" />
                    </button>
                </PopoverTrigger>

                {mode === "select" && props.value != null && !disabled && (
                    <button
                        type="button"
                        aria-label="Clear production line"
                        onClick={(e) => {
                            e.stopPropagation();
                            props.onChange(null);
                        }}
                        className="absolute right-8 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground rounded transition-colors"
                    >
                        <X className="h-3.5 w-3.5" />
                    </button>
                )}
            </div>

            <PopoverContent
                align={mode === "filter" ? "end" : "start"}
                sideOffset={4}
                className={cn(
                    "z-[60] p-0 shadow-xl border border-border bg-popover",
                    mode === "filter"
                        ? "w-60"
                        : "w-[var(--radix-popover-trigger-width)] min-w-[240px]"
                )}
            >
                <Command shouldFilter={false}>
                    <CommandInput
                        placeholder={
                            mode === "filter"
                                ? "Search production line..."
                                : "Search or type new production line..."
                        }
                        value={searchQuery}
                        onValueChange={setSearchQuery}
                        className="text-xs"
                    />
                    <CommandList id={listboxId} className="max-h-56">
                        <motion.div
                            initial={{ opacity: 0, y: -4 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.14 }}
                        >
                            <CommandGroup>
                                {mode === "filter" && (
                                    <CommandItem
                                        value="ALL"
                                        onSelect={() => {
                                            props.onChange("ALL");
                                            handleOpenChange(false);
                                        }}
                                        className={cn(
                                            "flex items-center justify-between text-xs py-2 px-2.5 cursor-pointer",
                                            props.value === "ALL" && "bg-accent font-semibold"
                                        )}
                                    >
                                        <span className="truncate">All Production Lines</span>
                                        {props.value === "ALL" && (
                                            <Check className="h-3.5 w-3.5 text-primary shrink-0" />
                                        )}
                                    </CommandItem>
                                )}

                                {filteredLines.map((line) => {
                                    const isSelected =
                                        mode === "filter"
                                            ? props.value !== "ALL" &&
                                              Number(props.value) === Number(line.production_line_id)
                                            : props.value != null &&
                                              Number(props.value) === Number(line.production_line_id);

                                    return (
                                        <CommandItem
                                            key={line.production_line_id}
                                            value={String(line.production_line_id)}
                                            onSelect={() => {
                                                if (mode === "filter") {
                                                    props.onChange(line.production_line_id);
                                                } else {
                                                    props.onChange(line.production_line_id);
                                                }
                                                handleOpenChange(false);
                                            }}
                                            className={cn(
                                                "flex items-center justify-between text-xs py-2 px-2.5 cursor-pointer",
                                                isSelected && "bg-accent font-semibold"
                                            )}
                                        >
                                            <span className="truncate">{line.line_name}</span>
                                            {isSelected && (
                                                <Check className="h-3.5 w-3.5 text-primary shrink-0" />
                                            )}
                                        </CommandItem>
                                    );
                                })}

                                {mode === "select" && trimmedQuery && !hasExactMatch && (
                                    <CommandItem
                                        value={`__create__:${trimmedQuery}`}
                                        disabled={creating}
                                        onSelect={() => {
                                            void handleCreate();
                                        }}
                                        className="flex items-center gap-2 text-xs py-2 px-2.5 cursor-pointer text-primary font-semibold border-t border-border/50 mt-1"
                                    >
                                        {creating ? (
                                            <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                                        ) : (
                                            <Plus className="h-3.5 w-3.5 shrink-0" />
                                        )}
                                        <span className="truncate">
                                            {creating
                                                ? `Adding "${trimmedQuery}"...`
                                                : `Add "${trimmedQuery}"`}
                                        </span>
                                    </CommandItem>
                                )}
                            </CommandGroup>

                            {filteredLines.length === 0 && (mode === "filter" || !trimmedQuery) && (
                                <div className="py-4 text-center text-xs text-muted-foreground">
                                    No production lines found.
                                </div>
                            )}
                            <CommandEmpty className="hidden" />
                        </motion.div>
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    );
}
