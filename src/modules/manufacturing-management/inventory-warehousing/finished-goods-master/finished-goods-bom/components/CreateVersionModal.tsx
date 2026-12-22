"use client";

import React, { useState, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
    Copy,
    FilePlus2,
    X,
    Loader2,
    Check,
    ChevronsUpDown,
    Sparkles,
    Star,
    GitFork
} from "lucide-react";
import { Popover, PopoverTrigger, PopoverContent } from "./ui/local-popover";
import {
    Command,
    CommandInput,
    CommandList,
    CommandEmpty,
    CommandItem
} from "./ui/local-command";
import type { DraftSummaryInfo, ActiveVersionInfo } from "./DraftContextHeader";

export interface VersionSourceChoice {
    kind: "version" | "draft";
    id: number;
    name: string;
    status: string;
    isPrimary?: boolean;
    baseQty?: number | null;
    expectedYield?: number | null;
}

export interface CreateVersionPayload {
    mode: "blank" | "duplicate";
    versionName: string;
    sourceVersionId?: number | null;
    sourceDraftId?: number | null;
    baseQuantity?: number;
    expectedYieldPercentage?: number;
}

interface CreateVersionModalProps {
    isOpen: boolean;
    initialMode: "blank" | "duplicate";
    initialSource?: { kind: "version" | "draft"; id: number } | null;
    productSku: string;
    productName: string;
    baseUom: string;
    versions: ActiveVersionInfo[];
    drafts: DraftSummaryInfo[];
    creating?: boolean;
    onClose: () => void;
    onSubmit: (payload: CreateVersionPayload) => Promise<void>;
}

function parseMajorMinor(name: string): { major: number; minor: number } | null {
    const clean = (name || "").trim();
    const sem = clean.match(/\bv(\d+)(?:\.(\d+))?\b/i);
    if (sem) {
        return {
            major: parseInt(sem[1], 10) || 1,
            minor: sem[2] !== undefined ? parseInt(sem[2], 10) : 0
        };
    }
    const rev = clean.match(/\brev\s*(\d+)(?:\.(\d+))?\b/i);
    if (rev) {
        return {
            major: parseInt(rev[1], 10) || 1,
            minor: rev[2] !== undefined ? parseInt(rev[2], 10) : 0
        };
    }
    return null;
}

function computeSemanticSuggestion(
    mode: "blank" | "duplicate",
    sku: string,
    allNames: string[],
    sourceName?: string | null
): string {
    const cleanSku = (sku || "FG").trim();
    const lowerSet = new Set(allNames.map(n => n.trim().toLowerCase()));

    if (mode === "duplicate" && sourceName) {
        const parsedSrc = parseMajorMinor(sourceName);
        const targetMajor = parsedSrc ? parsedSrc.major : 1;
        let maxMinor = parsedSrc ? parsedSrc.minor : 0;

        for (const n of allNames) {
            const p = parseMajorMinor(n);
            if (p && p.major === targetMajor && p.minor > maxMinor) {
                maxMinor = p.minor;
            }
        }
        let nextMinor = maxMinor + 1;
        let candidate = `${cleanSku} - v${targetMajor}.${nextMinor}`;
        while (lowerSet.has(candidate.toLowerCase())) {
            nextMinor += 1;
            candidate = `${cleanSku} - v${targetMajor}.${nextMinor}`;
        }
        return candidate;
    }

    let maxMajor = 0;
    for (const n of allNames) {
        const p = parseMajorMinor(n);
        if (p && p.major > maxMajor) maxMajor = p.major;
    }
    let nextMajor = maxMajor + 1;
    let candidate = `${cleanSku} - v${nextMajor}.0`;
    while (lowerSet.has(candidate.toLowerCase())) {
        nextMajor += 1;
        candidate = `${cleanSku} - v${nextMajor}.0`;
    }
    return candidate;
}

const CreateVersionModalBody: React.FC<{
    initialMode: "blank" | "duplicate";
    initialSource?: { kind: "version" | "draft"; id: number } | null;
    productSku: string;
    productName: string;
    versions: ActiveVersionInfo[];
    drafts: DraftSummaryInfo[];
    creating: boolean;
    onClose: () => void;
    onSubmit: (payload: CreateVersionPayload) => Promise<void>;
}> = ({
    initialMode,
    initialSource,
    productSku,
    productName,
    versions,
    drafts,
    creating,
    onClose,
    onSubmit
}) => {
    const duplicableSources: VersionSourceChoice[] = useMemo(() => {
        const list: VersionSourceChoice[] = [];
        for (const v of versions) {
            list.push({
                kind: "version",
                id: v.version_id,
                name: v.version_name,
                status: v.status,
                isPrimary: Boolean(v.is_primary),
                baseQty: v.base_quantity,
                expectedYield: v.expected_yield_percentage
            });
        }
        for (const d of drafts) {
            if (d.status === "Draft" || d.status === "Rejected" || d.status === "Pending Approval") {
                list.push({
                    kind: "draft",
                    id: d.draft_id,
                    name: d.version_name,
                    status: d.status,
                    baseQty: d.base_quantity,
                    expectedYield: d.expected_yield_percentage
                });
            }
        }
        return list;
    }, [versions, drafts]);

    const allExistingNames = useMemo(() => {
        const names: string[] = [];
        versions.forEach(v => { if (v.version_name) names.push(v.version_name); });
        drafts.forEach(d => { if (d.version_name) names.push(d.version_name); });
        return names;
    }, [versions, drafts]);

    const existingActiveNames = useMemo(() => {
        const set = new Set<string>();
        versions.forEach(v => {
            if (v.version_name) set.add(v.version_name.trim().toLowerCase());
        });
        drafts.forEach(d => {
            if ((d.status === "Draft" || d.status === "Pending Approval") && d.version_name) {
                set.add(d.version_name.trim().toLowerCase());
            }
        });
        return set;
    }, [versions, drafts]);

    const defaultSourceKey = useMemo(() => {
        if (initialSource) {
            const match = duplicableSources.find(s => s.kind === initialSource.kind && s.id === initialSource.id);
            if (match) return `${match.kind}:${match.id}`;
        }
        if (duplicableSources.length > 0) {
            return `${duplicableSources[0].kind}:${duplicableSources[0].id}`;
        }
        return "";
    }, [initialSource, duplicableSources]);

    const [mode, setMode] = useState<"blank" | "duplicate">(
        initialMode === "duplicate" && duplicableSources.length > 0 ? "duplicate" : "blank"
    );
    const [selectedSourceKey, setSelectedSourceKey] = useState<string>(defaultSourceKey);
    const [sourcePopoverOpen, setSourcePopoverOpen] = useState(false);
    const [versionName, setVersionName] = useState<string>("");
    const [error, setError] = useState<string | null>(null);

    const selectedSource = useMemo(
        () => duplicableSources.find(s => `${s.kind}:${s.id}` === selectedSourceKey) || null,
        [duplicableSources, selectedSourceKey]
    );

    const suggestedName = useMemo(
        () => computeSemanticSuggestion(mode, productSku, allExistingNames, selectedSource?.name),
        [mode, productSku, allExistingNames, selectedSource?.name]
    );

    const handleUseSuggested = () => {
        setVersionName(suggestedName);
        setError(null);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        const trimmedName = versionName.trim();
        if (!trimmedName) {
            setError("Version name is required. You can type a name or click 'Use Suggested'.");
            return;
        }
        if (existingActiveNames.has(trimmedName.toLowerCase())) {
            setError(`A version or active draft named "${trimmedName}" already exists for this product.`);
            return;
        }

        if (mode === "duplicate") {
            if (!selectedSource) {
                setError("Select a version or draft to duplicate.");
                return;
            }
            setError(null);
            await onSubmit({
                mode: "duplicate",
                versionName: trimmedName,
                sourceVersionId: selectedSource.kind === "version" ? selectedSource.id : null,
                sourceDraftId: selectedSource.kind === "draft" ? selectedSource.id : null
            });
            return;
        }

        setError(null);
        await onSubmit({
            mode: "blank",
            versionName: trimmedName
        });
    };

    return (
        <form onSubmit={handleSubmit} className="space-y-4">
            <div className="flex items-start justify-between gap-3 border-b pb-3">
                <div className="space-y-0.5 min-w-0">
                    <h3 className="text-sm font-bold flex items-center gap-2">
                        <GitFork className="h-4 w-4 text-primary shrink-0" />
                        {mode === "duplicate" ? "Duplicate Specification (Minor Version)" : "Create New Blank Version (Major Version)"}
                    </h3>
                    <p className="text-xs text-muted-foreground truncate">
                        {productSku} — {productName}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={onClose}
                    className="rounded-md p-1 text-muted-foreground hover:bg-muted cursor-pointer"
                    aria-label="Close modal"
                >
                    <X className="h-4 w-4" />
                </button>
            </div>

            {/* Mode Switcher */}
            <div className="grid grid-cols-2 gap-2 p-1 rounded-lg bg-muted/50 border">
                <button
                    type="button"
                    disabled={duplicableSources.length === 0}
                    onClick={() => {
                        setMode("duplicate");
                        setError(null);
                    }}
                    className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        mode === "duplicate"
                            ? "bg-primary text-primary-foreground shadow-2xs"
                            : "text-muted-foreground hover:text-foreground"
                    }`}
                >
                    <Copy className="h-3.5 w-3.5" />
                    Duplicate (v1.1, v1.2...)
                </button>
                <button
                    type="button"
                    onClick={() => {
                        setMode("blank");
                        setError(null);
                    }}
                    className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition cursor-pointer ${
                        mode === "blank"
                            ? "bg-primary text-primary-foreground shadow-2xs"
                            : "text-muted-foreground hover:text-foreground"
                    }`}
                >
                    <FilePlus2 className="h-3.5 w-3.5" />
                    New Blank (v2.0, v3.0...)
                </button>
            </div>

            {/* Duplicate Source Selector */}
            {mode === "duplicate" && (
                <div className="space-y-1.5">
                    <label className="text-xs font-semibold">Copy From (Active, Rejected, or Draft) *</label>
                    <Popover open={sourcePopoverOpen} onOpenChange={setSourcePopoverOpen}>
                        <PopoverTrigger asChild>
                            <button
                                type="button"
                                className="w-full inline-flex items-center justify-between gap-2 rounded-lg border bg-background px-3 py-2 text-xs font-medium hover:bg-muted/50 cursor-pointer"
                            >
                                <span className="truncate flex items-center gap-1.5">
                                    {selectedSource ? (
                                        <>
                                            {selectedSource.isPrimary && <Star className="h-3 w-3 text-emerald-500 fill-emerald-500 shrink-0" />}
                                            <span className="font-semibold">{selectedSource.name}</span>
                                            <span className="text-muted-foreground">({selectedSource.status})</span>
                                        </>
                                    ) : (
                                        "Select a version to copy..."
                                    )}
                                </span>
                                <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                            </button>
                        </PopoverTrigger>
                        <PopoverContent className="w-[420px] p-0" align="start">
                            <Command>
                                <CommandInput placeholder="Search version name or status..." />
                                <CommandList className="max-h-60 overflow-y-auto">
                                    <CommandEmpty>No versions found.</CommandEmpty>
                                    {duplicableSources.map((src) => {
                                        const key = `${src.kind}:${src.id}`;
                                        const isSel = key === selectedSourceKey;
                                        return (
                                            <CommandItem
                                                key={key}
                                                value={`${src.name} ${src.status}`}
                                                onSelect={() => {
                                                    setSelectedSourceKey(key);
                                                    setSourcePopoverOpen(false);
                                                    setError(null);
                                                }}
                                                className="flex items-center justify-between gap-2 text-xs cursor-pointer"
                                            >
                                                <div className="min-w-0 flex items-center gap-1.5">
                                                    {src.isPrimary && <Star className="h-3 w-3 text-emerald-500 fill-emerald-500 shrink-0" />}
                                                    <span className="font-semibold truncate">{src.name}</span>
                                                    <span className="text-[11px] text-muted-foreground shrink-0">• {src.status}</span>
                                                </div>
                                                {isSel && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
                                            </CommandItem>
                                        );
                                    })}
                                </CommandList>
                            </Command>
                        </PopoverContent>
                    </Popover>
                    <p className="text-[11px] text-muted-foreground">
                        Clones BOM, Direct Labor, and Manufacturing Overhead into a new editable draft. Approved duplicates start with all 3 sections <strong>Inherited</strong> so you can update only what changed.
                    </p>
                </div>
            )}

            {/* Version Name + Semantic Suggestion */}
            <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-semibold">New Version Name *</label>
                    <button
                        type="button"
                        onClick={handleUseSuggested}
                        className="inline-flex items-center gap-1 rounded-md border border-primary/25 bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary hover:bg-primary/15 transition cursor-pointer"
                    >
                        <Sparkles className="h-3 w-3" /> Use Suggested: {suggestedName}
                    </button>
                </div>
                <input
                    type="text"
                    value={versionName}
                    onChange={(e) => {
                        setVersionName(e.target.value);
                        if (error) setError(null);
                    }}
                    placeholder={`e.g. ${suggestedName} or ${suggestedName} (Alt Supplier)`}
                    className="w-full rounded-lg border bg-background px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
                <p className="text-[11px] text-muted-foreground">
                    {mode === "duplicate" && selectedSource
                        ? `Minor increment keeps the same major family as "${selectedSource.name}" (you can also add a short tag in parentheses).`
                        : "Major increment starts a fresh specification family (v1.0, v2.0, v3.0...). Configure batch sizing and yield inside the BOM page."}
                </p>
            </div>

            {error && <p className="text-xs font-medium text-destructive">{error}</p>}

            <div className="flex items-center justify-end gap-2 pt-3 border-t">
                <button
                    type="button"
                    disabled={creating}
                    onClick={onClose}
                    className="rounded-lg border px-3.5 py-1.5 text-xs font-medium hover:bg-muted cursor-pointer"
                >
                    Cancel
                </button>
                <button
                    type="submit"
                    disabled={creating}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                    {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : mode === "duplicate" ? <Copy className="h-3.5 w-3.5" /> : <FilePlus2 className="h-3.5 w-3.5" />}
                    {mode === "duplicate" ? "Duplicate & Open Draft" : "Create Blank Draft"}
                </button>
            </div>
        </form>
    );
};

export const CreateVersionModal: React.FC<CreateVersionModalProps> = ({
    isOpen,
    initialMode,
    initialSource,
    productSku,
    productName,
    versions,
    drafts,
    creating = false,
    onClose,
    onSubmit
}) => {
    return (
        <AnimatePresence>
            {isOpen && (
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
                >
                    <motion.div
                        initial={{ opacity: 0, scale: 0.96, y: 8 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.96, y: 8 }}
                        className="w-full max-w-lg rounded-xl border bg-card p-5 shadow-2xl"
                    >
                        <CreateVersionModalBody
                            key={`${initialMode}-${initialSource?.kind || "none"}-${initialSource?.id || "0"}`}
                            initialMode={initialMode}
                            initialSource={initialSource}
                            productSku={productSku}
                            productName={productName}
                            versions={versions}
                            drafts={drafts}
                            creating={creating}
                            onClose={onClose}
                            onSubmit={onSubmit}
                        />
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
};
