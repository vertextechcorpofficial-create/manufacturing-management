"use client";

import React, { useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { ComboboxOption } from "../types";

interface SearchableComboboxProps {
    value: string;
    onValueChange: (value: string) => void;
    options: readonly ComboboxOption[];
    placeholder: string;
    searchPlaceholder?: string;
    emptyText?: string;
    className?: string;
    popoverClassName?: string;
    disabled?: boolean;
    ariaLabel?: string;
    compact?: boolean;
}

/**
 * Reusable searchable select dropdown built with Shadcn Popover + Command
 * (CommandInput, CommandList, CommandItem) matching the project UI design guide.
 */
export function SearchableCombobox({
    value,
    onValueChange,
    options,
    placeholder,
    searchPlaceholder = "Search...",
    emptyText = "No matching options.",
    className,
    popoverClassName,
    disabled = false,
    ariaLabel,
    compact = false,
}: SearchableComboboxProps) {
    const [open, setOpen] = useState(false);
    const selected = options.find((opt) => opt.value === value);

    return (
        <Popover open={open} onOpenChange={setOpen} modal>
            <PopoverTrigger asChild>
                <Button
                    type="button"
                    variant="outline"
                    role="combobox"
                    aria-expanded={open}
                    aria-label={ariaLabel || placeholder}
                    disabled={disabled}
                    className={cn(
                        compact ? "h-8 px-2.5 text-xs" : "h-9 px-3 text-sm",
                        "justify-between bg-background font-normal hover:bg-accent/40",
                        !selected && !value && "text-muted-foreground",
                        className
                    )}
                >
                    <span className="truncate">{selected ? selected.label : value || placeholder}</span>
                    <ChevronsUpDown className="ml-1.5 h-3.5 w-3.5 shrink-0 opacity-50" />
                </Button>
            </PopoverTrigger>
            <PopoverContent
                className={cn(
                    "z-50 w-[var(--radix-popover-trigger-width)] min-w-[230px] p-0",
                    popoverClassName
                )}
                align="start"
            >
                <Command>
                    <CommandInput placeholder={searchPlaceholder} />
                    <CommandList>
                        <CommandEmpty>{emptyText}</CommandEmpty>
                        <CommandGroup>
                            {options.map((opt) => {
                                const isSelected = opt.value === value;
                                const searchText =
                                    `${opt.label} ${opt.hint || ""} ${opt.badge || ""} ${opt.keywords || ""} __id:${opt.value}`.trim();
                                return (
                                    <CommandItem
                                        key={opt.value}
                                        value={searchText}
                                        onSelect={() => {
                                            onValueChange(opt.value);
                                            setOpen(false);
                                        }}
                                        className="flex items-center justify-between gap-2"
                                    >
                                        <div className="flex min-w-0 items-center gap-2">
                                            <Check
                                                className={cn(
                                                    "h-4 w-4 shrink-0 text-primary",
                                                    isSelected ? "opacity-100" : "opacity-0"
                                                )}
                                            />
                                            <div className="flex min-w-0 flex-col">
                                                <span className="truncate text-sm">{opt.label}</span>
                                                {opt.hint ? (
                                                    <span className="truncate text-[11px] text-muted-foreground">
                                                        {opt.hint}
                                                    </span>
                                                ) : null}
                                            </div>
                                        </div>
                                        {opt.badge ? (
                                            <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                                                {opt.badge}
                                            </span>
                                        ) : null}
                                    </CommandItem>
                                );
                            })}
                        </CommandGroup>
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    );
}
