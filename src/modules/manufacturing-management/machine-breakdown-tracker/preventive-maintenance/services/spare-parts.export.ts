"use client";

import ExcelJS from "exceljs";
import jsPDF from "jspdf";
import {
    adjustmentSignedAmount,
    daysBetweenYmd,
    formatDateShortYmd,
    formatMoney,
    prTotals,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/services/spare-parts.helpers";
import type { PurchaseRequest } from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/spare-parts.types";

function csvCell(v: unknown): string {
    const s = String(v ?? "");
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function downloadCsv(filename: string, rows: Array<Array<unknown>>): void {
    const csv = "\uFEFF" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    triggerDownload(blob, filename);
}

function triggerDownload(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeFilename(pr: PurchaseRequest, ext: "xlsx" | "pdf"): string {
    const base = `${pr.requestNo}-${pr.supplierName}`.replace(/[^\w.-]+/g, "-");
    return `${base}.${ext}`;
}

/**
 * Exports the Purchase Order Request Form as an A4 Portrait Excel workbook (.xlsx)
 * matching the company sheet layout: navy title bar, green subtitle, section bars,
 * light-blue labels, gridlines off, print area fitted to 1 page wide.
 */
export async function exportPurchaseRequestExcel(pr: PurchaseRequest): Promise<void> {
    const wb = new ExcelJS.Workbook();
    const sheetName = pr.requestNo.slice(0, 31) || "PO Request";
    const ws = wb.addWorksheet(sheetName, {
        views: [{ showGridLines: false }],
        pageSetup: {
            paperSize: 9, // A4
            orientation: "portrait",
            fitToPage: true,
            fitToWidth: 1,
            fitToHeight: 0,
            horizontalCentered: true,
            margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 },
        },
    });

    ws.columns = [
        { width: 27 },
        { width: 14 },
        { width: 10 },
        { width: 19 },
        { width: 15 },
        { width: 18 },
    ];

    const thinBorder: Partial<ExcelJS.Borders> = {
        top: { style: "thin", color: { argb: "FFA6A6A6" } },
        bottom: { style: "thin", color: { argb: "FFA6A6A6" } },
        left: { style: "thin", color: { argb: "FFA6A6A6" } },
        right: { style: "thin", color: { argb: "FFA6A6A6" } },
    };

    const styleRange = (
        rowIdx: number,
        c1: number,
        c2: number,
        opts: {
            fill?: string;
            color?: string;
            bold?: boolean;
            italic?: boolean;
            size?: number;
            align?: "left" | "center" | "right";
            valign?: "top" | "middle" | "bottom";
            wrap?: boolean;
            numFmt?: string;
            border?: boolean;
        }
    ) => {
        for (let c = c1; c <= c2; c++) {
            const cell = ws.getRow(rowIdx).getCell(c);
            cell.font = {
                name: "Arial",
                size: opts.size ?? 9,
                bold: Boolean(opts.bold),
                italic: Boolean(opts.italic),
                color: { argb: `FF${opts.color ?? "000000"}` },
            };
            if (opts.fill) {
                cell.fill = {
                    type: "pattern",
                    pattern: "solid",
                    fgColor: { argb: `FF${opts.fill}` },
                };
            }
            if (opts.border !== false) cell.border = thinBorder;
            cell.alignment = {
                horizontal: opts.align ?? "left",
                vertical: opts.valign ?? "middle",
                wrapText: Boolean(opts.wrap),
            };
            if (opts.numFmt) cell.numFmt = opts.numFmt;
        }
    };

    let r = 1;
    // Title
    ws.mergeCells(r, 1, r, 6);
    ws.getRow(r).height = 26;
    ws.getCell(r, 1).value = "PURCHASE ORDER REQUEST FORM";
    styleRange(r, 1, 6, { fill: "1F3864", color: "FFFFFF", bold: true, size: 15, align: "center" });
    r++;

    // Subtitle
    ws.mergeCells(r, 1, r, 6);
    ws.getRow(r).height = 18;
    ws.getCell(r, 1).value = (pr.subtitle || "MAINTENANCE SPARE PARTS").toUpperCase();
    styleRange(r, 1, 6, { fill: "92D050", color: "1F3864", bold: true, size: 11, align: "center" });
    r++;

    ws.getRow(r).height = 8;
    r++;

    const addBar = (title: string) => {
        ws.mergeCells(r, 1, r, 6);
        ws.getRow(r).height = 16;
        ws.getCell(r, 1).value = title;
        styleRange(r, 1, 6, { fill: "1F4E79", color: "FFFFFF", bold: true, size: 9.5, align: "center" });
        r++;
    };

    const addPair = (l1: string, v1: string | number, l2: string, v2: string | number, right = false) => {
        ws.getRow(r).height = 16;
        ws.getCell(r, 1).value = l1;
        ws.mergeCells(r, 2, r, 3);
        ws.getCell(r, 2).value = v1;
        ws.getCell(r, 4).value = l2;
        ws.mergeCells(r, 5, r, 6);
        ws.getCell(r, 5).value = v2;
        styleRange(r, 1, 1, { fill: "DDEBF7", bold: true });
        styleRange(r, 2, 3, { align: right ? "right" : "left" });
        styleRange(r, 4, 4, { fill: "DDEBF7", bold: true });
        styleRange(r, 5, 6, { align: right ? "right" : "left" });
        r++;
    };

    addBar("REQUEST INFORMATION");
    addPair("Request No.", pr.requestNo, "Request Date", formatDateShortYmd(pr.requestDate));
    addPair("Requesting Department", pr.requestingDept, "Supplier", pr.supplierName);
    addPair("Source", pr.sourceType, "PO / Reference No.", pr.poRefNo || pr.requestNo);

    addBar("PURCHASE DETAILS");
    ws.getRow(r).height = 16;
    ws.mergeCells(r, 1, r, 2);
    ws.getCell(r, 1).value = "Particular / Spare Part";
    ws.getCell(r, 3).value = "Quantity";
    ws.getCell(r, 4).value = "Unit";
    ws.getCell(r, 5).value = "Unit Cost";
    ws.getCell(r, 6).value = "Total Amount";
    styleRange(r, 1, 6, { fill: "DDEBF7", bold: true, align: "center" });
    r++;

    for (const line of pr.lines) {
        ws.getRow(r).height = 16;
        ws.mergeCells(r, 1, r, 2);
        ws.getCell(r, 1).value = line.particular;
        ws.getCell(r, 3).value = line.qty;
        ws.getCell(r, 4).value = line.unit === "pc" ? "pcs" : line.unit;
        ws.getCell(r, 5).value = line.unitCost;
        ws.getCell(r, 6).value = line.qty * line.unitCost;
        styleRange(r, 1, 2, {});
        styleRange(r, 3, 3, { align: "right", numFmt: "#,##0" });
        styleRange(r, 4, 4, { align: "right" });
        styleRange(r, 5, 6, { align: "right", numFmt: "#,##0.00" });
        r++;
    }

    for (const adj of pr.adjustments) {
        ws.getRow(r).height = 16;
        ws.mergeCells(r, 1, r, 5);
        ws.getCell(r, 1).value = adj.label;
        ws.getCell(r, 6).value = adjustmentSignedAmount(adj);
        styleRange(r, 1, 5, { italic: true });
        styleRange(r, 6, 6, { align: "right", numFmt: "#,##0.00" });
        r++;
    }

    const minRows = Math.max(0, 6 - (pr.lines.length + pr.adjustments.length));
    for (let i = 0; i < minRows; i++) {
        ws.getRow(r).height = 15;
        ws.mergeCells(r, 1, r, 2);
        styleRange(r, 1, 6, {});
        r++;
    }

    const totals = prTotals(pr.lines, pr.adjustments);
    ws.getRow(r).height = 18;
    ws.mergeCells(r, 1, r, 3);
    ws.mergeCells(r, 4, r, 5);
    ws.getCell(r, 4).value = "TOTAL REQUEST";
    ws.getCell(r, 6).value = totals.total;
    styleRange(r, 1, 3, {});
    styleRange(r, 4, 5, { fill: "DDEBF7", bold: true, align: "center" });
    styleRange(r, 6, 6, { fill: "DDEBF7", bold: true, align: "right", numFmt: "#,##0.00" });
    r++;

    ws.getRow(r).height = 10;
    r++;

    addBar("DELIVERY & URGENCY MONITORING");
    const buffer = daysBetweenYmd(pr.plannedPurchaseDate, pr.neededByDate);
    addPair(
        "Planned Purchase Date",
        formatDateShortYmd(pr.plannedPurchaseDate),
        "Target Delivery Date",
        formatDateShortYmd(pr.targetDeliveryDate),
        true
    );
    addPair(
        "Required / Need Date",
        formatDateShortYmd(pr.neededByDate),
        "Days Buffer",
        buffer ?? "",
        true
    );
    addPair("Urgency Status", pr.urgency.toUpperCase(), "Payment Terms", pr.paymentTerms, true);

    addBar("JUSTIFICATION / REMARKS");
    ws.mergeCells(r, 1, r, 6);
    const estLines = Math.max(3, Math.ceil((pr.justification || "").length / 95));
    ws.getRow(r).height = estLines * 14 + 8;
    ws.getCell(r, 1).value = pr.justification;
    styleRange(r, 1, 6, { valign: "top", wrap: true });
    r++;

    ws.getRow(r).height = 10;
    r++;

    addBar("APPROVAL / TREASURY ACTION");
    ws.getRow(r).height = 16;
    ws.mergeCells(r, 1, r, 2);
    ws.mergeCells(r, 3, r, 4);
    ws.mergeCells(r, 5, r, 6);
    ws.getCell(r, 1).value = "Requested by";
    ws.getCell(r, 3).value = "Verified by";
    ws.getCell(r, 5).value = "Noted by";
    styleRange(r, 1, 6, { fill: "DDEBF7", bold: true, align: "center" });
    r++;

    ws.getRow(r).height = 38;
    ws.mergeCells(r, 1, r, 2);
    ws.mergeCells(r, 3, r, 4);
    ws.mergeCells(r, 5, r, 6);
    ws.getCell(r, 1).value = pr.signatories.req.name || pr.requestedByName;
    ws.getCell(r, 3).value = pr.signatories.ver.name || "";
    ws.getCell(r, 5).value = pr.signatories.note.name || "";
    styleRange(r, 1, 6, { bold: true, size: 10, align: "center", valign: "bottom" });
    r++;

    ws.getRow(r).height = 15;
    ws.mergeCells(r, 1, r, 2);
    ws.mergeCells(r, 3, r, 4);
    ws.mergeCells(r, 5, r, 6);
    ws.getCell(r, 1).value = pr.signatories.req.pos || "";
    ws.getCell(r, 3).value = pr.signatories.ver.pos || "";
    ws.getCell(r, 5).value = pr.signatories.note.pos || "";
    styleRange(r, 1, 6, { italic: true, size: 8, align: "center", valign: "top" });

    ws.pageSetup.printArea = `A1:F${r}`;

    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    triggerDownload(blob, safeFilename(pr, "xlsx"));
}

/**
 * Exports the Purchase Order Request Form as an A4 Portrait PDF using jsPDF
 * with the same navy/green/light-blue visual structure as the Excel export.
 */
export function exportPurchaseRequestPdf(pr: PurchaseRequest): void {
    const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
    const pageW = doc.internal.pageSize.getWidth();
    const margin = 32;
    const contentW = pageW - margin * 2;
    const colWeights = [27, 14, 10, 19, 15, 18];
    const totalW = colWeights.reduce((a, b) => a + b, 0);
    const colW = colWeights.map((w) => (w / totalW) * contentW);
    const colX = colW.map((_, i) => margin + colW.slice(0, i).reduce((a, b) => a + b, 0));

    let y = margin;

    const hexToRgb = (hex: string): [number, number, number] => [
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16),
    ];

    const drawCell = (
        c1: number,
        span: number,
        h: number,
        text: string,
        opts: {
            fill?: string;
            color?: string;
            bold?: boolean;
            italic?: boolean;
            size?: number;
            align?: "left" | "center" | "right";
            valign?: "top" | "middle" | "bottom";
            wrap?: boolean;
        } = {}
    ) => {
        const x = colX[c1];
        const w = colW.slice(c1, c1 + span).reduce((a, b) => a + b, 0);
        if (opts.fill) {
            const [r, g, b] = hexToRgb(opts.fill);
            doc.setFillColor(r, g, b);
            doc.rect(x, y, w, h, "F");
        }
        doc.setDrawColor(166, 166, 166);
        doc.setLineWidth(0.5);
        doc.rect(x, y, w, h, "S");

        if (!text) return;
        const [tr, tg, tb] = hexToRgb(opts.color ?? "000000");
        doc.setTextColor(tr, tg, tb);
        const style = opts.bold && opts.italic ? "bolditalic" : opts.bold ? "bold" : opts.italic ? "italic" : "normal";
        doc.setFont("helvetica", style);
        const fontSize = opts.size ?? 8.5;
        doc.setFontSize(fontSize);

        const pad = 4;
        if (opts.wrap) {
            const lines = doc.splitTextToSize(text, w - pad * 2) as string[];
            doc.text(lines, x + pad, y + pad + fontSize * 0.9);
            return;
        }

        const align = opts.align ?? "left";
        const tx =
            align === "center" ? x + w / 2 : align === "right" ? x + w - pad : x + pad;
        const ty =
            opts.valign === "bottom"
                ? y + h - 5
                : opts.valign === "top"
                  ? y + fontSize + 2
                  : y + h / 2 + fontSize * 0.32;
        doc.text(text, tx, ty, { align, maxWidth: w - pad * 2 });
    };

    const drawBar = (title: string) => {
        drawCell(0, 6, 16, title, {
            fill: "1F4E79",
            color: "FFFFFF",
            bold: true,
            size: 9,
            align: "center",
        });
        y += 16;
    };

    const drawPair = (l1: string, v1: string, l2: string, v2: string, right = false) => {
        drawCell(0, 1, 16, l1, { fill: "DDEBF7", bold: true });
        drawCell(1, 2, 16, v1, { align: right ? "right" : "left" });
        drawCell(3, 1, 16, l2, { fill: "DDEBF7", bold: true });
        drawCell(4, 2, 16, v2, { align: right ? "right" : "left" });
        y += 16;
    };

    // Title & Subtitle
    drawCell(0, 6, 26, "PURCHASE ORDER REQUEST FORM", {
        fill: "1F3864",
        color: "FFFFFF",
        bold: true,
        size: 13.5,
        align: "center",
    });
    y += 26;
    drawCell(0, 6, 18, (pr.subtitle || "MAINTENANCE SPARE PARTS").toUpperCase(), {
        fill: "92D050",
        color: "1F3864",
        bold: true,
        size: 10,
        align: "center",
    });
    y += 26;

    // Request Info
    drawBar("REQUEST INFORMATION");
    drawPair("Request No.", pr.requestNo, "Request Date", formatDateShortYmd(pr.requestDate));
    drawPair("Requesting Department", pr.requestingDept, "Supplier", pr.supplierName);
    drawPair("Source", pr.sourceType, "PO / Reference No.", pr.poRefNo || pr.requestNo);

    // Purchase Details
    drawBar("PURCHASE DETAILS");
    drawCell(0, 2, 16, "Particular / Spare Part", { fill: "DDEBF7", bold: true, align: "center" });
    drawCell(2, 1, 16, "Quantity", { fill: "DDEBF7", bold: true, align: "center" });
    drawCell(3, 1, 16, "Unit", { fill: "DDEBF7", bold: true, align: "center" });
    drawCell(4, 1, 16, "Unit Cost", { fill: "DDEBF7", bold: true, align: "center" });
    drawCell(5, 1, 16, "Total Amount", { fill: "DDEBF7", bold: true, align: "center" });
    y += 16;

    for (const line of pr.lines) {
        drawCell(0, 2, 16, line.particular);
        drawCell(2, 1, 16, String(line.qty), { align: "right" });
        drawCell(3, 1, 16, line.unit === "pc" ? "pcs" : line.unit, { align: "right" });
        drawCell(4, 1, 16, formatMoney(line.unitCost), { align: "right" });
        drawCell(5, 1, 16, formatMoney(line.qty * line.unitCost), { align: "right" });
        y += 16;
    }

    for (const adj of pr.adjustments) {
        drawCell(0, 5, 16, adj.label, { italic: true });
        drawCell(5, 1, 16, formatMoney(adjustmentSignedAmount(adj)), { align: "right" });
        y += 16;
    }

    const totals = prTotals(pr.lines, pr.adjustments);
    drawCell(0, 3, 18, "");
    drawCell(3, 2, 18, "TOTAL REQUEST", { fill: "DDEBF7", bold: true, align: "center" });
    drawCell(5, 1, 18, `PHP ${formatMoney(totals.total)}`, {
        fill: "DDEBF7",
        bold: true,
        align: "right",
    });
    y += 28;

    // Delivery & urgency
    drawBar("DELIVERY & URGENCY MONITORING");
    const buffer = daysBetweenYmd(pr.plannedPurchaseDate, pr.neededByDate);
    drawPair(
        "Planned Purchase Date",
        formatDateShortYmd(pr.plannedPurchaseDate),
        "Target Delivery Date",
        formatDateShortYmd(pr.targetDeliveryDate),
        true
    );
    drawPair(
        "Required / Need Date",
        formatDateShortYmd(pr.neededByDate),
        "Days Buffer",
        buffer !== null ? String(buffer) : "",
        true
    );
    drawPair("Urgency Status", pr.urgency.toUpperCase(), "Payment Terms", pr.paymentTerms, true);

    // Justification
    drawBar("JUSTIFICATION / REMARKS");
    const jLines = doc.splitTextToSize(pr.justification || "", contentW - 8) as string[];
    const jH = Math.max(42, jLines.length * 11 + 12);
    drawCell(0, 6, jH, pr.justification || "", { wrap: true, valign: "top" });
    y += jH + 10;

    // Approval
    drawBar("APPROVAL / TREASURY ACTION");
    drawCell(0, 2, 16, "Requested by", { fill: "DDEBF7", bold: true, align: "center" });
    drawCell(2, 2, 16, "Verified by", { fill: "DDEBF7", bold: true, align: "center" });
    drawCell(4, 2, 16, "Noted by", { fill: "DDEBF7", bold: true, align: "center" });
    y += 16;

    drawCell(0, 2, 38, pr.signatories.req.name || pr.requestedByName, {
        bold: true,
        size: 10,
        align: "center",
        valign: "bottom",
    });
    drawCell(2, 2, 38, pr.signatories.ver.name || "", {
        bold: true,
        size: 10,
        align: "center",
        valign: "bottom",
    });
    drawCell(4, 2, 38, pr.signatories.note.name || "", {
        bold: true,
        size: 10,
        align: "center",
        valign: "bottom",
    });
    y += 38;

    drawCell(0, 2, 15, pr.signatories.req.pos || "", {
        italic: true,
        size: 8,
        align: "center",
        valign: "top",
    });
    drawCell(2, 2, 15, pr.signatories.ver.pos || "", {
        italic: true,
        size: 8,
        align: "center",
        valign: "top",
    });
    drawCell(4, 2, 15, pr.signatories.note.pos || "", {
        italic: true,
        size: 8,
        align: "center",
        valign: "top",
    });

    doc.save(safeFilename(pr, "pdf"));
}
