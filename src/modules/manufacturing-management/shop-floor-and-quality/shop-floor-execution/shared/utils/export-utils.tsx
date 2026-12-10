"use client";

import React from "react";
import { Download, FileSpreadsheet, Loader2, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatInZone } from "@/lib/datetime";

export interface ExportColumnDef {
    header: string;
    key: string;
    width: number;
    align?: "left" | "center" | "right";
}

export function escHtml(value: unknown): string {
    return String(value ?? "").replace(/[&<>"']/g, (ch) => {
        if (ch === "&") return "&amp;";
        if (ch === "<") return "&lt;";
        if (ch === ">") return "&gt;";
        if (ch === '"') return "&quot;";
        return "&#39;";
    });
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Fluid print stylesheet with ZERO hardcoded @page size, orientation, or margin rules
 * so operators can freely configure Landscape/Portrait, paper size, scale, and margins
 * directly inside the browser Print Dialog.
 */
export const FLUID_PRINT_CSS = `
* { box-sizing: border-box; }
body { margin: 20px; background: #fff; color: #111827; font: 12px/1.45 "Segoe UI", Arial, sans-serif; }
.doc-header { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 12px; border-bottom: 2px solid #18181b; padding-bottom: 10px; margin-bottom: 14px; }
.doc-title { font-size: 18px; font-weight: 800; margin: 0; color: #111827; }
.doc-sub { font-size: 12px; color: #4b5563; margin: 3px 0 0; }
.doc-meta { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 8px; padding: 10px; border: 1px solid #d4d4d8; border-radius: 6px; background: #fafafa; margin-bottom: 14px; }
.doc-meta-item span { display: block; font-size: 10px; text-transform: uppercase; color: #6b7280; font-weight: 700; }
.doc-meta-item strong { font-size: 12px; color: #111827; }
h2 { font-size: 13px; font-weight: 800; text-transform: uppercase; margin: 16px 0 6px; padding-bottom: 4px; border-bottom: 1px solid #d4d4d8; break-after: avoid; }
table { width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: 11px; table-layout: auto; }
thead { display: table-header-group; }
tr { break-inside: avoid; }
th, td { border: 1px solid #d4d4d8; padding: 6px 8px; vertical-align: top; text-align: left; }
th { background: #f4f4f5; font-weight: 700; font-size: 10px; text-transform: uppercase; color: #27272a; }
.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.center { text-align: center; }
.empty { text-align: center; color: #6b7280; font-style: italic; padding: 12px; }
.sig-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; margin-top: 28px; break-inside: avoid; }
.sig-box { padding-top: 28px; border-bottom: 1px solid #52525b; text-align: center; font-size: 10px; font-weight: 700; color: #52525b; text-transform: uppercase; }
.doc-footer { margin-top: 14px; font-size: 10px; color: #6b7280; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; }
@media print {
    body { margin: 0; }
    .no-print { display: none !important; }
    * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
}
`;

export function buildDocumentHtml(options: {
    title: string;
    subtitle?: string;
    meta?: Array<{ label: string; value: string }>;
    sectionsHtml: string;
    timeZone?: string | null;
    showSignatures?: boolean;
}): string {
    const printedAt = formatInZone(new Date().toISOString(), options.timeZone);
    const metaHtml =
        options.meta && options.meta.length > 0
            ? `<div class="doc-meta">${options.meta
                .map(
                    (item) =>
                        `<div class="doc-meta-item"><span>${escHtml(item.label)}</span><strong>${escHtml(item.value || "-")}</strong></div>`
                )
                .join("")}</div>`
            : "";
    const sigHtml = options.showSignatures
        ? `<div class="sig-grid"><div class="sig-box">Production Supervisor</div><div class="sig-box">Quality Inspector</div><div class="sig-box">Warehouse Custodian</div></div>`
        : "";

    return `
        <div class="doc-header">
            <div>
                <h1 class="doc-title">${escHtml(options.title)}</h1>
                ${options.subtitle ? `<p class="doc-sub">${escHtml(options.subtitle)}</p>` : ""}
            </div>
            <div style="text-align:right;font-size:11px;color:#4b5563;">
                <div><strong>Mama Pina's Manufacturing</strong></div>
                <div>Generated: ${escHtml(printedAt)}${options.timeZone ? ` (${escHtml(options.timeZone)})` : ""}</div>
            </div>
        </div>
        ${metaHtml}
        ${options.sectionsHtml}
        ${sigHtml}
        <div class="doc-footer">
            <span>Shop Floor Execution Terminal</span>
            <span>Printed copy — verify live system status before action.</span>
        </div>
    `;
}

export function openConfigurablePrintWindow(options: {
    title: string;
    subtitle?: string;
    meta?: Array<{ label: string; value: string }>;
    sectionsHtml: string;
    timeZone?: string | null;
    showSignatures?: boolean;
}): void {
    const printWin = window.open("", "_blank", "width=1080,height=780");
    if (!printWin) {
        toast.error("Pop-up blocked. Allow pop-ups in your browser to print or save as PDF.");
        return;
    }
    const body = buildDocumentHtml(options);
    printWin.document.open();
    printWin.document.write(
        `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${escHtml(options.title)}</title><style>${FLUID_PRINT_CSS}</style></head><body>${body}</body></html>`
    );
    printWin.document.close();
    printWin.focus();
    setTimeout(() => printWin.print(), 250);
}

export function downloadWordDocument(options: {
    filename: string;
    title: string;
    subtitle?: string;
    meta?: Array<{ label: string; value: string }>;
    sectionsHtml: string;
    timeZone?: string | null;
    showSignatures?: boolean;
}): void {
    try {
        const body = buildDocumentHtml(options);
        const wordHtml = [
            "<!DOCTYPE html>",
            '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">',
            `<head><meta charset="utf-8"><title>${escHtml(options.title)}</title><style>${FLUID_PRINT_CSS}</style></head>`,
            `<body>${body}</body></html>`,
        ].join("");
        const blob = new Blob(["\uFEFF", wordHtml], { type: "application/msword;charset=utf-8" });
        const safeName = options.filename.endsWith(".doc") ? options.filename : `${options.filename}.doc`;
        triggerBlobDownload(blob, safeName);
        toast.success(`Exported ${safeName}`);
    } catch {
        toast.error("Unable to export Word document.");
    }
}

export async function downloadExcelWorkbook(options: {
    filename: string;
    sheets: Array<{
        sheetName: string;
        title: string;
        subtitle?: string;
        columns: ExportColumnDef[];
        rows: Array<Record<string, string | number>>;
    }>;
    timeZone?: string | null;
}): Promise<void> {
    try {
        const ExcelJS = (await import("exceljs")).default;
        const wb = new ExcelJS.Workbook();
        wb.creator = "Mama Pina's Manufacturing";
        wb.created = new Date();

        const thinBorder = {
            top: { style: "thin" as const, color: { argb: "FFD4D4D8" } },
            left: { style: "thin" as const, color: { argb: "FFD4D4D8" } },
            bottom: { style: "thin" as const, color: { argb: "FFD4D4D8" } },
            right: { style: "thin" as const, color: { argb: "FFD4D4D8" } },
        };
        const bannerFill = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FF18181B" } };
        const subFill = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFF4F4F5" } };

        const exportedAt = formatInZone(new Date().toISOString(), options.timeZone);

        for (const sheet of options.sheets) {
            const safeSheetName = sheet.sheetName.replace(/[\\/*?:[\]]/g, "").slice(0, 31) || "Sheet";
            const ws = wb.addWorksheet(safeSheetName, {
                views: [{ state: "frozen", ySplit: 3 }],
            });

            // Explicitly pass column widths to ExcelJS on every column
            ws.columns = sheet.columns.map((c) => ({
                key: c.key,
                width: Math.max(10, c.width),
            }));

            const colCount = Math.max(1, sheet.columns.length);
            ws.mergeCells(1, 1, 1, colCount);
            const titleCell = ws.getCell(1, 1);
            titleCell.value = sheet.title;
            titleCell.font = { bold: true, size: 13, color: { argb: "FFFFFFFF" } };
            titleCell.fill = bannerFill;
            titleCell.alignment = { vertical: "middle", indent: 1 };
            ws.getRow(1).height = 28;

            ws.mergeCells(2, 1, 2, colCount);
            const metaCell = ws.getCell(2, 1);
            metaCell.value = `${sheet.subtitle ? `${sheet.subtitle}  |  ` : ""}Exported: ${exportedAt}${options.timeZone ? ` (${options.timeZone})` : ""}`;
            metaCell.font = { italic: true, size: 10, color: { argb: "FF52525B" } };
            metaCell.fill = subFill;
            metaCell.alignment = { vertical: "middle", indent: 1 };
            ws.getRow(2).height = 20;

            const headerRow = ws.addRow(sheet.columns.map((c) => c.header));
            headerRow.height = 24;
            headerRow.eachCell((cell, colNum) => {
                const colDef = sheet.columns[colNum - 1];
                cell.fill = subFill;
                cell.font = { bold: true, size: 10, color: { argb: "FF18181B" } };
                cell.border = thinBorder;
                cell.alignment = {
                    vertical: "middle",
                    horizontal: colDef?.align || "left",
                    wrapText: true,
                };
            });

            for (const rowObj of sheet.rows) {
                const rowValues = sheet.columns.map((c) => {
                    const val = rowObj[c.key];
                    return val === undefined || val === null || val === "" ? "-" : val;
                });
                const addedRow = ws.addRow(rowValues);
                addedRow.height = 21;
                addedRow.eachCell((cell, colNum) => {
                    const colDef = sheet.columns[colNum - 1];
                    cell.border = thinBorder;
                    cell.font = { size: 10 };
                    cell.alignment = {
                        vertical: "middle",
                        horizontal: colDef?.align || "left",
                        wrapText: true,
                    };
                });
            }
        }

        const buffer = await wb.xlsx.writeBuffer();
        const blob = new Blob([buffer], {
            type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        });
        const safeName = options.filename.endsWith(".xlsx") ? options.filename : `${options.filename}.xlsx`;
        triggerBlobDownload(blob, safeName);
        toast.success(`Exported ${safeName}`);
    } catch (err) {
        toast.error(err instanceof Error ? err.message : "Unable to export Excel workbook.");
    }
}

export function ExportToolbar({
    onPrint,
    onExportWord,
    onExportExcel,
    exportingExcel = false,
    disabled = false,
}: {
    onPrint: () => void;
    onExportWord: () => void;
    onExportExcel: () => void;
    exportingExcel?: boolean;
    disabled?: boolean;
}) {
    return (
        <div className="flex flex-wrap items-center gap-2">
            <Button
                type="button"
                variant="outline"
                disabled={disabled}
                onClick={onPrint}
                className="min-h-11 gap-1.5 px-3.5 text-xs font-semibold"
            >
                <Printer className="h-4 w-4" aria-hidden="true" />
                Print / Save PDF
            </Button>
            <Button
                type="button"
                variant="outline"
                disabled={disabled}
                onClick={onExportWord}
                className="min-h-11 gap-1.5 px-3.5 text-xs font-semibold"
            >
                <Download className="h-4 w-4" aria-hidden="true" />
                Export Word
            </Button>
            <Button
                type="button"
                variant="outline"
                disabled={disabled || exportingExcel}
                onClick={onExportExcel}
                className="min-h-11 gap-1.5 px-3.5 text-xs font-semibold"
            >
                {exportingExcel ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                    <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                )}
                Export Excel
            </Button>
        </div>
    );
}
