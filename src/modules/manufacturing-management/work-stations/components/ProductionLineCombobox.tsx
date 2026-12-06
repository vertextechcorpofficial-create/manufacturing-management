"use client";

import React, { useEffect, useId, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, Check, ChevronDown, Loader2, Plus, X } from "lucide-react";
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
    const confirmInputId = useId();
    const [open, setOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState("");
    const [creating, setCreating] = useState(false);
    const [confirmOpen, setConfirmOpen] = useState(false);
    const [pendingLineName, setPendingLineName] = useState("");

    const trimmedQuery = searchQuery.trim();
    const trimmedPending = pendingLineName.trim();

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

    const pendingExactMatch = useMemo(() => {
        if (!trimmedPending) return null;
        const lower = trimmedPending.toLowerCase();
        return (
            productionLines.find(
                (line) => line.line_name.trim().toLowerCase() === lower
            ) ?? null
        );
    }, [productionLines, trimmedPending]);

    const similarExistingLines = useMemo(() => {
        if (!trimmedPending || pendingExactMatch) return [];
        const lower = trimmedPending.toLowerCase();
        const tokens = lower.split(/\s+/).filter((t) => t.length >= 2);

        return productionLines
            .filter((line) => {
                const candidate = line.line_name.trim().toLowerCase();
                if (!candidate || candidate === lower) return false;
                if (candidate.includes(lower) || lower.includes(candidate)) return true;
                return tokens.some((token) => candidate.includes(token));
            })
            .slice(0, 5);
    }, [productionLines, trimmedPending, pendingExactMatch]);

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

    useEffect(() => {
        if (!confirmOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape" && !creating) {
                setConfirmOpen(false);
                setPendingLineName("");
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [confirmOpen, creating]);

    const handleOpenChange = (nextOpen: boolean) => {
        setOpen(nextOpen);
        if (!nextOpen) {
            setSearchQuery("");
        }
    };

    const handleRequestCreate = () => {
        if (mode !== "select" || !trimmedQuery || creating || hasExactMatch) return;
        setPendingLineName(trimmedQuery);
        setOpen(false);
        setSearchQuery("");
        setConfirmOpen(true);
    };

    const handleCancelConfirm = () => {
        if (creating) return;
        setConfirmOpen(false);
        setPendingLineName("");
    };

    const handleSelectExistingFromConfirm = (line: ProductionLineRecord) => {
        if (mode !== "select" || creating) return;
        props.onChange(line.production_line_id);
        setConfirmOpen(false);
        setPendingLineName("");
    };

    const canConfirmCreate =
        mode === "select" &&
        !creating &&
        trimmedPending.length > 0 &&
        trimmedPending.length <= 255 &&
        !pendingExactMatch;

    const handleConfirmCreate = async () => {
        if (!canConfirmCreate || mode !== "select") return;
        setCreating(true);
        try {
            const created = await props.onCreateLine(trimmedPending);
            if (created) {
                props.onChange(created.production_line_id);
                setConfirmOpen(false);
                setPendingLineName("");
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

    const confirmationModal =
        mode === "select" && typeof document !== "undefined"
            ? createPortal(
                  <AnimatePresence>
                      {confirmOpen && (
                          <motion.div
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                              exit={{ opacity: 0 }}
                              transition={{ duration: 0.15 }}
                              onClick={handleCancelConfirm}
                              className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
                              role="dialog"
                              aria-modal="true"
                              aria-labelledby={`${confirmInputId}-title`}
                          >
                              <motion.div
                                  initial={{ opacity: 0, scale: 0.96, y: 8 }}
                                  animate={{ opacity: 1, scale: 1, y: 0 }}
                                  exit={{ opacity: 0, scale: 0.96, y: 8 }}
                                  transition={{ duration: 0.16 }}
                                  onClick={(e) => e.stopPropagation()}
                                  className="w-full max-w-md rounded-2xl border border-border bg-card text-card-foreground shadow-2xl overflow-hidden"
                              >
                                  <div className="flex items-start justify-between gap-3 px-5 py-4 border-b bg-muted/20">
                                      <div className="flex items-start gap-2.5">
                                          <div className="mt-0.5 rounded-lg bg-amber-500/10 border border-amber-500/20 p-1.5 text-amber-600 dark:text-amber-400 shrink-0">
                                              <AlertTriangle className="h-4 w-4" />
                                          </div>
                                          <div>
                                              <h4
                                                  id={`${confirmInputId}-title`}
                                                  className="text-sm font-bold text-foreground"
                                              >
                                                  Confirm New Production Line
                                              </h4>
                                              <p className="text-xs text-muted-foreground mt-0.5">
                                                  Review the spelling and wording before adding. Production lines are shared across work stations and cannot be deleted once created.
                                              </p>
                                          </div>
                                      </div>
                                      <button
                                          type="button"
                                          aria-label="Close confirmation dialog"
                                          disabled={creating}
                                          onClick={handleCancelConfirm}
                                          className="text-muted-foreground hover:text-foreground p-1 rounded transition-colors disabled:opacity-50"
                                      >
                                          <X className="h-4 w-4" />
                                      </button>
                                  </div>

                                  <div className="p-5 space-y-4 text-xs">
                                      <div className="space-y-1.5">
                                          <label
                                              htmlFor={confirmInputId}
                                              className="text-[11px] font-bold text-muted-foreground uppercase block"
                                          >
                                              Production Line Name <span className="text-destructive">*</span>
                                          </label>
                                          <input
                                              id={confirmInputId}
                                              type="text"
                                              autoFocus
                                              disabled={creating}
                                              value={pendingLineName}
                                              onChange={(e) => setPendingLineName(e.target.value)}
                                              onKeyDown={(e) => {
                                                  if (e.key === "Enter") {
                                                      e.preventDefault();
                                                      void handleConfirmCreate();
                                                  }
                                              }}
                                              placeholder="Enter production line name..."
                                              className={cn(
                                                  "w-full rounded-lg border bg-background px-3 py-2 text-sm text-foreground outline-none focus:ring-1 transition-all",
                                                  !trimmedPending || trimmedPending.length > 255 || pendingExactMatch
                                                      ? "border-destructive focus:ring-destructive"
                                                      : "border-border focus:ring-primary"
                                              )}
                                          />
                                          {trimmedPending.length > 255 && (
                                              <p className="text-[11px] font-medium text-destructive">
                                                  Production line name cannot exceed 255 characters.
                                              </p>
                                          )}
                                      </div>

                                      {pendingExactMatch && (
                                          <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 space-y-2">
                                              <p className="text-[11px] font-semibold text-destructive">
                                                  &quot;{pendingExactMatch.line_name}&quot; already exists. Please select it instead or enter a different name.
                                              </p>
                                              <button
                                                  type="button"
                                                  onClick={() => handleSelectExistingFromConfirm(pendingExactMatch)}
                                                  className="inline-flex items-center gap-1.5 rounded-md bg-background border border-border px-2.5 py-1 text-[11px] font-semibold text-foreground hover:bg-muted transition-colors"
                                              >
                                                  <Check className="h-3 w-3 text-primary" />
                                                  Use &quot;{pendingExactMatch.line_name}&quot;
                                              </button>
                                          </div>
                                      )}

                                      {similarExistingLines.length > 0 && (
                                          <div className="rounded-lg border border-border/70 bg-muted/20 p-3 space-y-2">
                                              <p className="text-[11px] font-semibold text-muted-foreground">
                                                  Similar existing production lines (click to reuse instead of creating a duplicate):
                                              </p>
                                              <div className="flex flex-wrap gap-1.5">
                                                  {similarExistingLines.map((line) => (
                                                      <button
                                                          key={line.production_line_id}
                                                          type="button"
                                                          disabled={creating}
                                                          onClick={() => handleSelectExistingFromConfirm(line)}
                                                          className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium text-foreground hover:border-primary/50 hover:bg-primary/5 transition-colors"
                                                      >
                                                          <span>{line.line_name}</span>
                                                      </button>
                                                  ))}
                                              </div>
                                          </div>
                                      )}
                                  </div>

                                  <div className="flex justify-end gap-2.5 px-5 py-3.5 border-t bg-muted/10">
                                      <button
                                          type="button"
                                          disabled={creating}
                                          onClick={handleCancelConfirm}
                                          className="px-4 py-2 border border-border rounded-lg text-xs font-semibold text-muted-foreground hover:bg-muted transition-colors disabled:opacity-50"
                                      >
                                          Cancel
                                      </button>
                                      <button
                                          type="button"
                                          disabled={!canConfirmCreate}
                                          onClick={() => {
                                              void handleConfirmCreate();
                                          }}
                                          className="px-4 py-2 bg-primary hover:bg-primary/95 text-primary-foreground font-semibold rounded-lg text-xs transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-sm flex items-center gap-1.5"
                                      >
                                          {creating && (
                                              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                                          )}
                                          {creating ? "Creating..." : "Confirm & Create"}
                                      </button>
                                  </div>
                              </motion.div>
                          </motion.div>
                      )}
                  </AnimatePresence>,
                  document.body
              )
            : null;

    return (
        <>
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
                                            onSelect={handleRequestCreate}
                                            className="flex items-center gap-2 text-xs py-2 px-2.5 cursor-pointer text-primary font-semibold border-t border-border/50 mt-1"
                                        >
                                            <Plus className="h-3.5 w-3.5 shrink-0" />
                                            <span className="truncate">
                                                Add &quot;{trimmedQuery}&quot;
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

            {confirmationModal}
        </>
    );
}
