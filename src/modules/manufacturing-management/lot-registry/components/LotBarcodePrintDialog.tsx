"use client";

import React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useReactToPrint } from "react-to-print";
import { toast } from "sonner";
import { ArrowLeft, Printer, SlidersHorizontal, Loader2, ChevronLeft, ChevronRight } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Lot, BarcodePaperSize } from "../types";
import { useBarcodePrintSettings } from "../hooks/useBarcodePrintSettings";
import { getLotBarcodeValue, isBarcodeEncodable } from "../lib/barcode";
import LotBarcodeCard from "./LotBarcodeCard";

interface LotBarcodePrintDialogProps {
    /** Lots to print. null = dialog closed. */
    lots: Lot[] | null;
    onClose: () => void;
}

const PAPER_MM: Record<Exclude<BarcodePaperSize, "Custom">, { w: number; h: number }> = {
    A4: { w: 210, h: 297 },
    A5: { w: 148, h: 210 },
    Letter: { w: 215.9, h: 279.4 }
};
const PAGE_MARGIN_MM = 8;

const paperOptions = ["A4", "A5", "Letter", "Custom"].map((v) => ({ value: v, label: v === "Custom" ? "Custom label" : v }));
const layoutOptions = [
    { value: "portrait", label: "Portrait" },
    { value: "landscape", label: "Landscape" }
];
const colOptions = [1, 2, 3, 4, 5, 6].map((n) => ({ value: String(n), label: `${n} Col` }));


function clampMm(v: string): number {
    const n = Number(v);
    if (!Number.isFinite(n)) return 1;
    return Math.min(500, Math.max(10, n));
}

export default function LotBarcodePrintDialog({ lots, onClose }: LotBarcodePrintDialogProps) {
    const isOpen = lots !== null;
    const { settings, update } = useBarcodePrintSettings();
    const [showOptions, setShowOptions] = React.useState(true);
    const [ready, setReady] = React.useState(false);
    const [page, setPage] = React.useState(1);
    const printRef = React.useRef<HTMLDivElement>(null);
    const [gapText, setGapText] = React.useState(() => String(settings.gapMm));

    const list = React.useMemo(() => lots ?? [], [lots]);
    const isCustom = settings.paper === "Custom";

    // Wait for load, then show the content
    React.useEffect(() => {
        if (!isOpen) return;
        const t = setTimeout(() => setReady(true), 200);
        return () => {
            clearTimeout(t);
            setReady(false);
            setPage(1);
        };
    }, [isOpen]);

    // Tell the user which lots can't become a barcode
    React.useEffect(() => {
        if (!isOpen) return;
        const bad = list.filter((l) => !isBarcodeEncodable(getLotBarcodeValue(l.lotName)));
        if (bad.length > 0) {
            toast.error(
                `${bad.length} lot${bad.length > 1 ? "s have" : " has"} a name that can't be printed as a barcode: ${bad
                    .slice(0, 5)
                    .map((l) => l.lotName || "(no name)")
                    .join(", ")}${bad.length > 5 ? "..." : ""}. Rename ${bad.length > 1 ? "them" : "it"} to print.`
            );
        }
    }, [isOpen, list]);

    const page_mm = React.useMemo(() => {
        if (isCustom) return { w: settings.customWidthMm, h: settings.customHeightMm };
        const base = PAPER_MM[settings.paper as Exclude<BarcodePaperSize, "Custom">];
        return settings.layout === "landscape" ? { w: base.h, h: base.w } : base;
    }, [isCustom, settings.paper, settings.layout, settings.customWidthMm, settings.customHeightMm]);

    const columns = isCustom ? 1 : settings.columns;
    const margin = isCustom ? 0 : PAGE_MARGIN_MM;
    const cardSize = isCustom ? { width: settings.customWidthMm, height: settings.customHeightMm } : undefined;

    const pageStyle = isCustom
        ? `@page { size: ${page_mm.w}mm ${page_mm.h}mm; margin: 0; } body { margin: 0; }`
        : `@page { size: ${settings.paper} ${settings.layout}; margin: ${PAGE_MARGIN_MM}mm; } body { margin: 0; }`;

    const handlePrint = useReactToPrint({
        contentRef: printRef,
        documentTitle: "Rack Barcodes",
        pageStyle
    });

    // Split lots into real pages by measuring how many rows fit on the paper
    const [pages, setPages] = React.useState<number[][]>([]);
    React.useEffect(() => {
        if (!isOpen || !ready || isCustom) return;
        const grid = printRef.current?.firstElementChild?.firstElementChild;
        if (!grid) return;
        const MM = 96 / 25.4;
        const pageH = (page_mm.h - margin * 2) * MM;
        const gap = settings.gapMm * MM;

        const rows: { idx: number[]; h: number }[] = [];
        let lastTop: number | null = null;
        Array.from(grid.children).forEach((el, i) => {
            const r = el.getBoundingClientRect();
            if (lastTop === null || Math.abs(r.top - lastTop) > 2) {
                rows.push({ idx: [i], h: r.height });
                lastTop = r.top;
            } else {
                const row = rows[rows.length - 1];
                row.idx.push(i);
                row.h = Math.max(row.h, r.height);
            }
        });

        const result: number[][] = [];
        let current: number[] = [];
        let used = 0;
        rows.forEach((row) => {
            const need = current.length === 0 ? row.h : used + gap + row.h;
            if (current.length > 0 && need > pageH) {
                result.push(current);
                current = [...row.idx];
                used = row.h;
            } else {
                current.push(...row.idx);
                used = need;
            }
        });
        if (current.length > 0) result.push(current);
        queueMicrotask(() => setPages(result));
    }, [isOpen, ready, isCustom, list, settings, page_mm, margin]);

    const totalPages = isCustom ? list.length : Math.max(1, pages.length);
    const currentPage = Math.min(page, Math.max(1, totalPages));
    const previewLots = isCustom
        ? list.slice(currentPage - 1, currentPage)
        : (pages[currentPage - 1] ?? []).map((i) => list[i]).filter(Boolean);
    const previewTotal = totalPages;

    const gridContent = (items: Lot[], forPrint: boolean) => {
        // Cards keep a fixed column width so a partial row stays centered
        const itemWidth = { width: `calc((100% - ${(columns - 1) * settings.gapMm}mm) / ${columns})` };
        return (
        <div
            style={{
                display: isCustom ? "grid" : "flex",
                ...(isCustom
                    ? { gridTemplateColumns: "minmax(0, 1fr)" }
                    : { flexWrap: "wrap", justifyContent: "center" }),
                gap: isCustom ? 0 : `${settings.gapMm}mm`,
                alignContent: "start"
            }}
        >
            {items.map((lot, i) =>
                forPrint ? (
                    <div key={lot.lotId} style={isCustom ? { pageBreakAfter: "always" } : { height: "auto", ...itemWidth }}>
                        <LotBarcodeCard lot={lot} settings={settings} sizeMm={cardSize} />
                    </div>
                ) : (
                    <motion.div
                        key={lot.lotId}
                        style={isCustom ? { height: "100%" } : itemWidth}
                        initial={{ opacity: 0, y: -8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: Math.min(i, 12) * 0.03, duration: 0.2 }}
                    >
                        <LotBarcodeCard lot={lot} settings={settings} sizeMm={cardSize} />
                    </motion.div>
                )
            )}
        </div>
        );
    };

    const title = list.length === 1 ? list[0].lotName : "Rack Barcodes";
    const subtitle = `${list.length} lot${list.length === 1 ? "" : "s"} · Barcode Report`;

    return (
        <Dialog open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
            <DialogContent
                showCloseButton={false}
                className="flex h-[90vh] w-[95vw] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl"
            >
                <DialogTitle className="sr-only">{title}</DialogTitle>
                <DialogDescription className="sr-only">Print rack barcodes for lots</DialogDescription>

                {/* Header */}
                <div className="flex shrink-0 items-center justify-between gap-3 border-b px-5 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                        <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={onClose}>
                            <ArrowLeft className="h-4 w-4" />
                        </Button>
                        <div className="min-w-0">
                            <div className="truncate text-base font-bold">{title}</div>
                            <div className="text-xs text-muted-foreground">{subtitle}</div>
                        </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setShowOptions((s) => !s)}
                            className={showOptions ? "bg-muted" : ""}
                        >
                            <SlidersHorizontal className="mr-1.5 h-4 w-4" />
                            Options
                        </Button>
                        <Button size="sm" onClick={() => handlePrint()} disabled={!ready || list.length === 0}>
                            <Printer className="mr-1.5 h-4 w-4" />
                            Print
                        </Button>
                        <Button variant="outline" size="sm" onClick={onClose}>Close</Button>
                    </div>
                </div>

                {/* Options */}
                <AnimatePresence initial={false}>
                    {showOptions && (
                        <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: "auto", opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{ duration: 0.2 }}
                            className="shrink-0 overflow-hidden border-b bg-muted/30"
                        >
                            <div className="space-y-3 px-5 py-4">
                                <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                                    <div className="space-y-1">
                                        <Label className="text-[10px] font-semibold uppercase text-muted-foreground">Layout</Label>
                                        <SearchableSelect
                                            options={layoutOptions}
                                            value={settings.layout}
                                            onValueChange={(v) => update({ layout: v as "portrait" | "landscape" })}
                                            disabled={isCustom}
                                        />
                                    </div>
                                    <div className="space-y-1">
                                        <Label className="text-[10px] font-semibold uppercase text-muted-foreground">Size</Label>
                                        <SearchableSelect
                                            options={paperOptions}
                                            value={settings.paper}
                                            onValueChange={(v) => update({ paper: v as BarcodePaperSize })}
                                        />
                                    </div>
                                    <div className="space-y-1">
                                        <Label className="text-[10px] font-semibold uppercase text-muted-foreground">Cols</Label>
                                        <SearchableSelect
                                            options={colOptions}
                                            value={String(settings.columns)}
                                            onValueChange={(v) => update({ columns: Number(v) })}
                                            disabled={isCustom}
                                        />
                                    </div>
                                    <div className="space-y-1">
                                        <Label className="text-[10px] font-semibold uppercase text-muted-foreground">Gap Between (mm)</Label>
                                        <Input
                                            type="number"
                                            min={0}
                                            max={30}
                                            step={1}
                                            className="h-9"
                                            value={gapText}
                                            disabled={isCustom}
                                            onFocus={(e) => e.target.select()}
                                            onClick={(e) => e.currentTarget.select()}
                                            onChange={(e) => {
                                                setGapText(e.target.value);
                                                const n = Number(e.target.value);
                                                if (e.target.value !== "" && Number.isFinite(n)) {
                                                    update({ gapMm: Math.min(30, Math.max(0, n)) });
                                                }
                                            }}
                                            onBlur={() => setGapText(String(settings.gapMm))}
                                        />
                                    </div>
                                    <div className="space-y-1">
                                        <Label className="text-[10px] font-semibold uppercase text-muted-foreground">Preview Zoom: {settings.zoom}%</Label>
                                        <div className="flex h-9 items-center">
                                            <Slider
                                                min={50}
                                                max={150}
                                                step={5}
                                                value={[settings.zoom]}
                                                onValueChange={(v) => update({ zoom: v[0] })}
                                            />
                                        </div>
                                    </div>
                                </div>

                                {isCustom && (
                                    <div className="flex flex-wrap items-end gap-3">
                                        <div className="space-y-1">
                                            <Label className="text-[10px] font-semibold uppercase text-muted-foreground">Label width (mm)</Label>
                                            <Input
                                                type="number"
                                                min={10}
                                                max={500}
                                                className="h-9 w-28"
                                                value={settings.customWidthMm}
                                                onFocus={(e) => e.target.select()}
                                                onClick={(e) => e.currentTarget.select()}
                                                onChange={(e) => update({ customWidthMm: e.target.value === "" ? 0 : Number(e.target.value) })}
                                                onBlur={(e) => update({ customWidthMm: clampMm(e.target.value) })}
                                            />
                                        </div>
                                        <div className="space-y-1">
                                            <Label className="text-[10px] font-semibold uppercase text-muted-foreground">Label height (mm)</Label>
                                            <Input
                                                type="number"
                                                min={10}
                                                max={500}
                                                className="h-9 w-28"
                                                value={settings.customHeightMm}
                                                onFocus={(e) => e.target.select()}
                                                onClick={(e) => e.currentTarget.select()}
                                                onChange={(e) => update({ customHeightMm: e.target.value === "" ? 0 : Number(e.target.value) })}
                                                onBlur={(e) => update({ customHeightMm: clampMm(e.target.value) })}
                                            />
                                        </div>
                                        <p className="pb-2 text-xs text-muted-foreground">One label per page, for sticker or tag printers.</p>
                                    </div>
                                )}

                                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t pt-3">
                                    <span className="text-[10px] font-semibold uppercase text-muted-foreground">Card shows</span>
                                    {([
                                        ["showBarcodeNumber", "Barcode Number"],
                                        ["showLotName", "Lot Name"],
                                        ["showBranch", "Branch"],
                                        ["showCapacity", "Capacity"],
                                        ["showBorder", "Border"]
                                    ] as const).map(([key, label]) => (
                                        <label key={key} className="flex cursor-pointer items-center gap-2 text-sm">
                                            <Checkbox
                                                checked={settings[key]}
                                                onCheckedChange={(c) => update({ [key]: c === true })}
                                            />
                                            {label}
                                        </label>
                                    ))}
                                </div>
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>

                {/* Preview */}
                <div className="min-h-0 flex-1 overflow-auto bg-muted/50 p-5">
                    {!ready ? (
                        <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
                            <Loader2 className="h-5 w-5 animate-spin text-primary" />
                            Preparing barcodes...
                        </div>
                    ) : list.length === 0 ? (
                        <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                            No lots to print.
                        </div>
                    ) : (
                        <motion.div
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.25 }}
                            className="flex min-h-full flex-col items-center justify-center gap-3"
                        >
                            <div style={{ zoom: settings.zoom / 100 }}>
                                <div
                                    style={{
                                        width: `${page_mm.w}mm`,
                                        ...(isCustom ? {} : { height: `${page_mm.h}mm`, overflow: "hidden" }),
                                        padding: `${margin}mm`,
                                        boxSizing: "border-box",
                                        background: "#fff",
                                        boxShadow: "0 2px 12px rgba(0,0,0,0.15)"
                                    }}
                                >
                                    {gridContent(previewLots, false)}
                                </div>
                            </div>
                            {previewTotal > 1 && (
                                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                    <Button variant="outline" size="icon" className="h-7 w-7" disabled={currentPage === 1} onClick={() => setPage(Math.max(1, currentPage - 1))}>
                                        <ChevronLeft className="h-4 w-4" />
                                    </Button>
                                    <span>{isCustom ? "Label" : "Preview page"} {currentPage} of {previewTotal}</span>
                                    <Button variant="outline" size="icon" className="h-7 w-7" disabled={currentPage === previewTotal} onClick={() => setPage(Math.min(previewTotal, currentPage + 1))}>
                                        <ChevronRight className="h-4 w-4" />
                                    </Button>
                                </div>
                            )}
                        </motion.div>
                    )}
                </div>

                {/* Off-screen copy with every lot, used for printing */}
                {isOpen && ready && (
                    <div style={{ position: "absolute", left: -99999, top: 0, width: `${page_mm.w - margin * 2}mm` }} aria-hidden>
                        <div ref={printRef}>
                            <div style={{ width: `${page_mm.w - margin * 2}mm`, boxSizing: "border-box", background: "#fff" }}>
                                {gridContent(list, true)}
                            </div>
                        </div>
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
}
