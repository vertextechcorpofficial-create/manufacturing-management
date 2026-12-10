"use client";

import React, { useMemo, useState } from "react";
import { Check, ChevronsUpDown, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export interface SearchableSelectOption {
    value: string;
    label: string;
    sublabel?: string;
}

interface SearchableSelectProps {
    value: string;
    onValueChange: (value: string) => void;
    options: SearchableSelectOption[];
    placeholder?: string;
    searchPlaceholder?: string;
    emptyText?: string;
    className?: string;
    disabled?: boolean;
}

export function SearchableSelect({
    value,
    onValueChange,
    options,
    placeholder = "Select option...",
    searchPlaceholder = "Search...",
    emptyText = "No matching options.",
    className,
    disabled = false,
}: SearchableSelectProps) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");

    const selected = useMemo(
        () => options.find((opt) => opt.value === value) ?? null,
        [options, value]
    );

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return options;
        return options.filter(
            (opt) =>
                opt.label.toLowerCase().includes(q) ||
                (opt.sublabel && opt.sublabel.toLowerCase().includes(q))
        );
    }, [options, query]);

    return (
        <Popover
            modal={true}
            open={open}
            onOpenChange={(nextOpen) => {
                setOpen(nextOpen);
                if (!nextOpen) setQuery("");
            }}
        >
            <PopoverTrigger asChild>
                <Button
                    type="button"
                    variant="outline"
                    role="combobox"
                    aria-expanded={open}
                    disabled={disabled}
                    className={cn(
                        "w-full justify-between px-3 text-sm font-normal",
                        !selected && "text-muted-foreground",
                        className
                    )}
                >
                    <span className="truncate">{selected ? selected.label : placeholder}</span>
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
            </PopoverTrigger>
            <PopoverContent
                className="w-[var(--radix-popover-trigger-width)] min-w-[220px] p-0"
                align="start"
            >
                <div className="flex items-center border-b px-2.5 py-2">
                    <Search className="mr-2 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <Input
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder={searchPlaceholder}
                        className="h-7 border-0 bg-transparent p-0 text-xs shadow-none focus-visible:ring-0"
                        autoFocus
                    />
                </div>
                <div
                    className="max-h-60 overflow-y-auto overscroll-contain p-1"
                    onWheel={(e) => e.stopPropagation()}
                    onTouchMove={(e) => e.stopPropagation()}
                >
                    {filtered.length === 0 ? (
                        <div className="py-5 text-center text-xs text-muted-foreground">
                            {emptyText}
                        </div>
                    ) : (
                        filtered.map((opt) => {
                            const isSelected = opt.value === value;
                            return (
                                <button
                                    key={opt.value}
                                    type="button"
                                    onClick={() => {
                                        onValueChange(opt.value);
                                        setOpen(false);
                                        setQuery("");
                                    }}
                                    className={cn(
                                        "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent hover:text-accent-foreground",
                                        isSelected && "bg-accent/60 font-medium"
                                    )}
                                >
                                    <Check
                                        className={cn(
                                            "h-3.5 w-3.5 shrink-0",
                                            isSelected ? "opacity-100" : "opacity-0"
                                        )}
                                    />
                                    <div className="min-w-0 flex-1">
                                        <div className="truncate">{opt.label}</div>
                                        {opt.sublabel && (
                                            <div className="truncate text-[11px] text-muted-foreground">
                                                {opt.sublabel}
                                            </div>
                                        )}
                                    </div>
                                </button>
                            );
                        })
                    )}
                </div>
            </PopoverContent>
        </Popover>
    );
}
