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

interface FilterComboboxProps {
    value: string;
    onValueChange: (value: string) => void;
    options: readonly ComboboxOption[];
    placeholder: string;
    searchPlaceholder?: string;
    emptyText?: string;
    className?: string;
    disabled?: boolean;
    ariaLabel?: string;
}

/**
 * Searchable Select / Combobox built with Shadcn Popover + Command
 * (CommandInput, CommandList, CommandItem) per project UI guide.
 */
export function FilterCombobox({
    value,
    onValueChange,
    options,
    placeholder,
    searchPlaceholder = "Search...",
    emptyText = "No matching option.",
    className,
    disabled = false,
    ariaLabel,
}: FilterComboboxProps) {
    const [open, setOpen] = useState(false);
    const selected = options.find((opt) => opt.value === value);

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button
                    type="button"
                    variant="outline"
                    role="combobox"
                    aria-expanded={open}
                    aria-label={ariaLabel || placeholder}
                    disabled={disabled}
                    className={cn(
                        "h-9 justify-between font-normal text-sm",
                        !selected && "text-muted-foreground",
                        className
                    )}
                >
                    <span className="truncate">{selected ? selected.label : placeholder}</span>
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
            </PopoverTrigger>
            <PopoverContent
                className="w-[var(--radix-popover-trigger-width)] min-w-[260px] p-0"
                align="start"
            >
                <Command>
                    <CommandInput placeholder={searchPlaceholder} />
                    <CommandList>
                        <CommandEmpty>{emptyText}</CommandEmpty>
                        <CommandGroup>
                            {options.map((opt) => {
                                const isSelected = opt.value === value;
                                return (
                                    <CommandItem
                                        key={opt.value}
                                        value={`${opt.label} ${opt.hint || ""}`.trim()}
                                        onSelect={() => {
                                            onValueChange(opt.value);
                                            setOpen(false);
                                        }}
                                    >
                                        <Check
                                            className={cn(
                                                "mr-2 h-4 w-4 shrink-0",
                                                isSelected ? "opacity-100" : "opacity-0"
                                            )}
                                        />
                                        <div className="flex min-w-0 flex-col">
                                            <span className="truncate">{opt.label}</span>
                                            {opt.hint ? (
                                                <span className="truncate text-xs text-muted-foreground">
                                                    {opt.hint}
                                                </span>
                                            ) : null}
                                        </div>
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
