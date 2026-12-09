"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, X } from "lucide-react";

export interface ComboboxOption {
    value: string;
    label: string;
    sub?: string;
    searchText?: string;
    dotClass?: string;
    badge?: string;
}

interface SearchableComboboxProps {
    options: ComboboxOption[];
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
    searchPlaceholder?: string;
    emptyText?: string;
    clearable?: boolean;
    disabled?: boolean;
    size?: "xs" | "sm" | "md";
    className?: string;
}

interface MenuPosition {
    top: number;
    left: number;
    width: number;
    openUp: boolean;
}

const ESTIMATED_MENU_HEIGHT = 300;
const MIN_MENU_WIDTH = 210;

const SIZE_CLASSES: Record<"xs" | "sm" | "md", string> = {
    xs: "h-8 px-2.5 py-1 text-xs",
    sm: "h-9 px-2.5 py-1.5 text-sm",
    md: "min-h-[40px] px-3 py-2 text-sm",
};

export function SearchableCombobox({
    options,
    value,
    onChange,
    placeholder = "Select...",
    searchPlaceholder = "Search...",
    emptyText = "No matches found.",
    clearable = false,
    disabled = false,
    size = "md",
    className = "",
}: SearchableComboboxProps) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [menuPos, setMenuPos] = useState<MenuPosition | null>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    const selected = useMemo(
        () => options.find((o) => o.value === value) ?? null,
        [options, value]
    );

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return options;
        return options.filter((o) => {
            const hay = `${o.label} ${o.sub ?? ""} ${o.searchText ?? ""}`.toLowerCase();
            return hay.includes(q);
        });
    }, [options, query]);

    const computePosition = useCallback((): MenuPosition | null => {
        const rect = triggerRef.current?.getBoundingClientRect();
        if (!rect) return null;
        const spaceBelow = window.innerHeight - rect.bottom;
        const spaceAbove = rect.top;
        const openUp = spaceBelow < ESTIMATED_MENU_HEIGHT && spaceAbove > spaceBelow;
        const width = Math.min(Math.max(rect.width, MIN_MENU_WIDTH), window.innerWidth - 16);
        const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
        return {
            top: openUp ? rect.top - 4 : rect.bottom + 4,
            left,
            width,
            openUp,
        };
    }, []);

    useEffect(() => {
        if (!open) return;
        function handleClickOutside(e: MouseEvent) {
            const target = e.target as Node;
            const inTrigger = containerRef.current?.contains(target);
            const inMenu = menuRef.current?.contains(target);
            if (!inTrigger && !inMenu) {
                setOpen(false);
            }
        }
        function handleReposition() {
            const next = computePosition();
            if (next) setMenuPos(next);
        }
        document.addEventListener("mousedown", handleClickOutside);
        window.addEventListener("resize", handleReposition);
        window.addEventListener("scroll", handleReposition, true);
        return () => {
            document.removeEventListener("mousedown", handleClickOutside);
            window.removeEventListener("resize", handleReposition);
            window.removeEventListener("scroll", handleReposition, true);
        };
    }, [open, computePosition]);

    useEffect(() => {
        if (open) {
            const timer = setTimeout(() => inputRef.current?.focus(), 0);
            return () => clearTimeout(timer);
        }
    }, [open]);

    const toggleOpen = () => {
        if (disabled) return;
        setOpen((prev) => {
            if (!prev) {
                setQuery("");
                setMenuPos(computePosition());
            }
            return !prev;
        });
    };

    const menuNode =
        open && menuPos && typeof document !== "undefined"
            ? createPortal(
                  <div
                      ref={menuRef}
                      style={{
                          position: "fixed",
                          left: menuPos.left,
                          top: menuPos.top,
                          width: menuPos.width,
                          transform: menuPos.openUp ? "translateY(-100%)" : undefined,
                      }}
                      className="z-[60] rounded-md border border-border bg-popover text-popover-foreground shadow-xl"
                  >
                      <div className="flex items-center gap-2 border-b px-2.5 py-2">
                          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
                          <input
                              ref={inputRef}
                              value={query}
                              onChange={(e) => setQuery(e.target.value)}
                              onKeyDown={(e) => {
                                  if (e.key === "Escape") setOpen(false);
                                  if (e.key === "Enter" && filtered[0]) {
                                      e.preventDefault();
                                      onChange(filtered[0].value);
                                      setOpen(false);
                                  }
                              }}
                              placeholder={searchPlaceholder}
                              className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                          />
                      </div>
                      <ul className="max-h-60 overflow-y-auto py-1 text-sm">
                          {filtered.length === 0 ? (
                              <li className="px-3 py-3 text-center text-xs text-muted-foreground">
                                  {emptyText}
                              </li>
                          ) : (
                              filtered.map((opt) => {
                                  const isSel = opt.value === value;
                                  return (
                                      <li key={opt.value}>
                                          <button
                                              type="button"
                                              onClick={() => {
                                                  onChange(opt.value);
                                                  setOpen(false);
                                              }}
                                              className={`flex w-full items-center gap-2 px-3 py-2 text-left transition ${
                                                  isSel
                                                      ? "bg-accent font-medium"
                                                      : "hover:bg-accent/60"
                                              }`}
                                          >
                                              {opt.dotClass ? (
                                                  <span
                                                      className={`h-2 w-2 shrink-0 rounded-full ${opt.dotClass}`}
                                                  />
                                              ) : (
                                                  <Check
                                                      className={`h-3.5 w-3.5 shrink-0 ${
                                                          isSel ? "opacity-100" : "opacity-0"
                                                      }`}
                                                  />
                                              )}
                                              <span className="min-w-0 flex-1 truncate">
                                                  <span className="font-medium">{opt.label}</span>
                                                  {opt.sub && (
                                                      <span className="ml-1.5 text-xs text-muted-foreground">
                                                          {opt.sub}
                                                      </span>
                                                  )}
                                              </span>
                                              {opt.badge && (
                                                  <span className="shrink-0 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                                                      {opt.badge}
                                                  </span>
                                              )}
                                          </button>
                                      </li>
                                  );
                              })
                          )}
                      </ul>
                  </div>,
                  document.body
              )
            : null;

    return (
        <div ref={containerRef} className={`relative ${className}`}>
            <button
                ref={triggerRef}
                type="button"
                disabled={disabled}
                onClick={toggleOpen}
                className={`flex w-full items-center justify-between gap-1.5 rounded-md border border-input bg-background text-left ring-offset-background transition hover:bg-muted/30 focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50 ${SIZE_CLASSES[size]}`}
            >
                <span className="flex min-w-0 flex-1 items-center gap-2 truncate">
                    {selected ? (
                        <>
                            {selected.dotClass && (
                                <span
                                    className={`h-2 w-2 shrink-0 rounded-full ${selected.dotClass}`}
                                />
                            )}
                            <span className="truncate font-medium">{selected.label}</span>
                            {selected.sub && (
                                <span className="truncate text-xs text-muted-foreground">
                                    {selected.sub}
                                </span>
                            )}
                        </>
                    ) : (
                        <span className="text-muted-foreground">{placeholder}</span>
                    )}
                </span>

                <span className="flex shrink-0 items-center gap-1">
                    {clearable && selected && !disabled && (
                        <span
                            role="button"
                            tabIndex={0}
                            aria-label="Clear selection"
                            onClick={(e) => {
                                e.stopPropagation();
                                onChange("");
                                setOpen(false);
                            }}
                            onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                    e.stopPropagation();
                                    onChange("");
                                    setOpen(false);
                                }
                            }}
                            className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                            <X className="h-3.5 w-3.5" />
                        </span>
                    )}
                    <ChevronDown className="h-4 w-4 text-muted-foreground" />
                </span>
            </button>

            {menuNode}
        </div>
    );
}
