"use client";

import React, { useMemo, useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { cn } from "@/lib/utils";

export interface ComboboxOption {
    value: string;
    label: string;
    sublabel?: string;
    keywords?: string;
    disabled?: boolean;
}

interface SearchableComboboxProps {
    options: ComboboxOption[];
    value: string;
    onValueChange: (value: string) => void;
    placeholder?: string;
    searchPlaceholder?: string;
    emptyText?: string;
    disabled?: boolean;
    className?: string;
    popoverClassName?: string;
    validationState?: "error" | "warning" | null;
    ariaLabel?: string;
}

export function SearchableCombobox({
    options,
    value,
    onValueChange,
    placeholder = "Select an option...",
    searchPlaceholder = "Search...",
    emptyText = "No matching options found.",
    disabled = false,
    className,
    popoverClassName,
    validationState = null,
    ariaLabel,
}: SearchableComboboxProps) {
    const [open, setOpen] = useState(false);

    const selected = useMemo(
        () => options.find((opt) => opt.value === value) || null,
        [options, value]
    );

    const borderClass =
        validationState === "error"
            ? "border-destructive ring-2 ring-destructive/20 focus-visible:ring-destructive"
            : validationState === "warning"
                ? "border-amber-500 ring-2 ring-amber-500/20 focus-visible:ring-amber-500"
                : "";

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
                        "min-h-11 w-full justify-between gap-2 px-3 text-left text-sm font-normal focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                        !selected && "text-muted-foreground",
                        borderClass,
                        className
                    )}
                >
                    <span className="min-w-0 flex-1 truncate">
                        {selected ? selected.label : placeholder}
                    </span>
                    <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-60" aria-hidden="true" />
                </Button>
            </PopoverTrigger>
            <PopoverContent
                align="start"
                className={cn("w-[var(--radix-popover-trigger-width)] min-w-[260px] p-0", popoverClassName)}
            >
                <Command>
                    <CommandInput placeholder={searchPlaceholder} className="h-10 text-sm" />
                    <CommandList>
                        <CommandEmpty className="py-6 text-center text-xs text-muted-foreground">
                            {emptyText}
                        </CommandEmpty>
                        <CommandGroup>
                            {options.map((opt) => {
                                const isSelected = opt.value === value;
                                const searchValue = `${opt.label} ${opt.sublabel || ""} ${opt.keywords || ""}`.trim();
                                return (
                                    <CommandItem
                                        key={opt.value}
                                        value={searchValue}
                                        disabled={opt.disabled}
                                        onSelect={() => {
                                            if (opt.disabled) return;
                                            onValueChange(opt.value);
                                            setOpen(false);
                                        }}
                                        className="min-h-10 cursor-pointer items-center gap-2 py-2"
                                    >
                                        <Check
                                            className={cn(
                                                "h-4 w-4 shrink-0 text-primary transition-opacity",
                                                isSelected ? "opacity-100" : "opacity-0"
                                            )}
                                        />
                                        <div className="min-w-0 flex-1">
                                            <div className="truncate text-sm font-medium text-foreground">
                                                {opt.label}
                                            </div>
                                            {opt.sublabel ? (
                                                <div className="truncate text-xs text-muted-foreground">
                                                    {opt.sublabel}
                                                </div>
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
