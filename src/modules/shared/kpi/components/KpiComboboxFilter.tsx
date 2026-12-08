"use client";

import React, { useMemo, useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from "@/components/ui/command";
import { cn } from "@/lib/utils";
import type { ComboboxOption } from "../types";

interface KpiComboboxFilterProps {
    label?: string;
    value: string;
    onChange: (value: string) => void;
    options: readonly ComboboxOption[];
    placeholder?: string;
    searchPlaceholder?: string;
    emptyText?: string;
    disabled?: boolean;
    className?: string;
    popoverWidthClass?: string;
}

export function KpiComboboxFilter({
    label,
    value,
    onChange,
    options,
    placeholder = "Select option...",
    searchPlaceholder = "Search...",
    emptyText = "No matching option found.",
    disabled = false,
    className,
    popoverWidthClass = "w-[260px]",
}: KpiComboboxFilterProps) {
    const [open, setOpen] = useState(false);

    const selected = useMemo(
        () => options.find((opt) => opt.value === value) ?? null,
        [options, value]
    );

    return (
        <div className={cn("flex flex-col gap-1", className)}>
            {label && (
                <span className="text-[11px] font-medium text-muted-foreground leading-none">
                    {label}
                </span>
            )}
            <Popover open={open} onOpenChange={setOpen}>
                <PopoverTrigger asChild>
                    <Button
                        type="button"
                        variant="outline"
                        role="combobox"
                        aria-expanded={open}
                        disabled={disabled}
                        className="h-9 w-full justify-between px-3 text-xs font-medium bg-background hover:bg-muted/40"
                    >
                        <span className="truncate text-left">
                            {selected ? selected.label : placeholder}
                        </span>
                        <ChevronsUpDown className="ml-2 h-3.5 w-3.5 shrink-0 opacity-60" />
                    </Button>
                </PopoverTrigger>
                <PopoverContent align="start" className={cn("p-0", popoverWidthClass)}>
                    <Command>
                        <CommandInput placeholder={searchPlaceholder} className="h-9 text-xs" />
                        <CommandList>
                            <CommandEmpty className="py-4 text-center text-xs text-muted-foreground">
                                {emptyText}
                            </CommandEmpty>
                            <CommandGroup>
                                {options.map((opt) => {
                                    const isSelected = opt.value === value;
                                    return (
                                        <CommandItem
                                            key={opt.value}
                                            value={`${opt.label} ${opt.subtitle ?? ""} ${opt.value}`}
                                            onSelect={() => {
                                                onChange(opt.value);
                                                setOpen(false);
                                            }}
                                            className="text-xs cursor-pointer"
                                        >
                                            <Check
                                                className={cn(
                                                    "mr-2 h-3.5 w-3.5 shrink-0 text-primary",
                                                    isSelected ? "opacity-100" : "opacity-0"
                                                )}
                                            />
                                            <div className="flex flex-col min-w-0">
                                                <span className="truncate font-medium">{opt.label}</span>
                                                {opt.subtitle && (
                                                    <span className="truncate text-[10px] text-muted-foreground">
                                                        {opt.subtitle}
                                                    </span>
                                                )}
                                            </div>
                                        </CommandItem>
                                    );
                                })}
                            </CommandGroup>
                        </CommandList>
                    </Command>
                </PopoverContent>
            </Popover>
        </div>
    );
}
