"use client";

import React, { useId, useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "./local-popover";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "./local-command";

export interface ComboboxOption {
    value: string;
    label: string;
    description?: string;
    searchText?: string;
}

interface SearchableComboboxProps {
    id?: string;
    value: string;
    options: ComboboxOption[];
    placeholder?: string;
    searchPlaceholder?: string;
    emptyText?: string;
    clearable?: boolean;
    clearLabel?: string;
    disabled?: boolean;
    invalid?: boolean;
    highlighted?: boolean;
    className?: string;
    contentClassName?: string;
    align?: "start" | "center" | "end";
    onChange: (value: string) => void;
}

export const SearchableCombobox: React.FC<SearchableComboboxProps> = ({
    id,
    value,
    options,
    placeholder = "Select option...",
    searchPlaceholder = "Search...",
    emptyText = "No matching option found.",
    clearable = false,
    clearLabel = "None (clear selection)",
    disabled = false,
    invalid = false,
    highlighted = false,
    className,
    contentClassName,
    align = "start",
    onChange,
}) => {
    const [open, setOpen] = useState(false);
    const listId = useId();
    const selected = options.find((opt) => opt.value === value);

    return (
        <Popover open={open} onOpenChange={(next) => !disabled && setOpen(next)}>
            <PopoverTrigger asChild>
                <button
                    id={id}
                    type="button"
                    role="combobox"
                    aria-controls={listId}
                    aria-expanded={open}
                    disabled={disabled}
                    className={cn(
                        "inline-flex h-9 w-full items-center justify-between gap-2 rounded-lg border bg-background px-3 text-left text-xs font-medium transition hover:bg-muted/40 focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-85 disabled:bg-muted/35 cursor-pointer",
                        invalid && "border-destructive ring-1 ring-destructive",
                        highlighted && "border-destructive ring-2 ring-destructive bg-destructive/5",
                        className
                    )}
                >
                    <span className={cn("truncate", !selected && "text-muted-foreground font-normal")}>
                        {selected ? selected.label : placeholder}
                    </span>
                    <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                </button>
            </PopoverTrigger>
            <PopoverContent className={cn("w-64 p-0", contentClassName)} align={align}>
                <Command>
                    <CommandInput placeholder={searchPlaceholder} />
                    <CommandList id={listId}>
                        <CommandEmpty>{emptyText}</CommandEmpty>
                        {clearable && value !== "" && (
                            <CommandItem
                                key="__clear__"
                                value={`__clear__ ${clearLabel} none all reset`}
                                onSelect={() => {
                                    onChange("");
                                    setOpen(false);
                                }}
                                className="flex items-center justify-between gap-2 text-muted-foreground border-b mb-1 rounded-b-none"
                            >
                                <span className="truncate italic">{clearLabel}</span>
                            </CommandItem>
                        )}
                        {options.map((opt) => {
                            const isSelected = opt.value === value;
                            return (
                                <CommandItem
                                    key={opt.value}
                                    value={opt.searchText || `${opt.label} ${opt.description || ""}`}
                                    onSelect={() => {
                                        onChange(opt.value);
                                        setOpen(false);
                                    }}
                                    className="flex items-center justify-between gap-2"
                                >
                                    <div className="min-w-0 flex-1">
                                        <div className={cn("truncate", isSelected && "font-semibold")}>
                                            {opt.label}
                                        </div>
                                        {opt.description && (
                                            <div className="truncate text-[11px] text-muted-foreground">
                                                {opt.description}
                                            </div>
                                        )}
                                    </div>
                                    {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
                                </CommandItem>
                            );
                        })}
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    );
};
